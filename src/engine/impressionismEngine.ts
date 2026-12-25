import type { PaintingSettings, RenderStats } from '../types/studio';
import {
  applyBrokenColor,
  buildGradedImage,
  mulberry32,
  resolvePaletteStops,
  rgbString,
  shadeColor,
  type RGB,
} from './colorUtils';

interface FieldData {
  width: number;
  height: number;
  graded: Uint8ClampedArray;
  edgeMag: Float32Array;
  flowCos: Float32Array;
  flowSin: Float32Array;
  luminance: Float32Array;
}

interface StrokeSpec {
  x: number;
  y: number;
  size: number;
  length: number;
  passIndex: number;
  totalPasses: number;
}

let cachedLinenCanvas: HTMLCanvasElement | null = null;

/**
 * Generates a realistic seamless woven linen canvas grain tile once.
 */
function getLinenPatternCanvas(): HTMLCanvasElement {
  if (cachedLinenCanvas) return cachedLinenCanvas;
  const size = 192;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rand = mulberry32(84217);

  for (let y = 0; y < size; y++) {
    const weftWave = Math.sin((y / 4) * Math.PI * 2);
    for (let x = 0; x < size; x++) {
      const warpWave = Math.sin((x / 4) * Math.PI * 2);
      const weave =
        Math.sin(x * 1.57) * 0.5 + Math.cos(y * 1.57) * 0.5 > 0
          ? weftWave * 14
          : warpWave * 14;
      const crossNoise = (rand() - 0.5) * 18;
      const threadVar = Math.sin((x + y) * 0.45) * 4;
      const v = Math.max(0, Math.min(255, Math.round(128 + weave + crossNoise + threadVar)));
      const i = (y * size + x) * 4;
      d[i] = v;
      d[i + 1] = Math.max(0, v - 2);
      d[i + 2] = Math.max(0, v - 6);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedLinenCanvas = c;
  return c;
}

/**
 * Builds a smoothed luminance buffer, Sobel edge magnitude, and coherent
 * doubled-angle structure tensor flow field so strokes hug edges smoothly.
 */
function computeFieldData(
  srcData: Uint8ClampedArray,
  width: number,
  height: number,
  settings: PaintingSettings
): FieldData {
  const graded = buildGradedImage(srcData, width, height, settings);
  const count = width * height;
  const lum = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const idx = i * 4;
    lum[i] = (0.299 * graded[idx] + 0.587 * graded[idx + 1] + 0.114 * graded[idx + 2]) / 255;
  }

  // Fast 2-pass separable box blur for clean gradient tangents
  const tmp = new Float32Array(count);
  const smooth = new Float32Array(count);
  const rad = 2;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let k = -rad; k <= rad; k++) {
        const xx = x + k;
        if (xx >= 0 && xx < width) {
          sum += lum[rowOff + xx];
          n++;
        }
      }
      tmp[rowOff + x] = sum / n;
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let k = -rad; k <= rad; k++) {
        const yy = y + k;
        if (yy >= 0 && yy < height) {
          sum += tmp[yy * width + x];
          n++;
        }
      }
      smooth[y * width + x] = sum / n;
    }
  }

  // Sobel gradients & structure tensor orientation (2 * angle so opposite tangents don't cancel!)
  const edgeMag = new Float32Array(count);
  const jxx = new Float32Array(count);
  const jyy = new Float32Array(count);
  const jxy = new Float32Array(count);

  let maxMag = 0.0001;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const tl = smooth[i - width - 1];
      const t = smooth[i - width];
      const tr = smooth[i - width + 1];
      const l = smooth[i - 1];
      const r = smooth[i + 1];
      const bl = smooth[i + width - 1];
      const b = smooth[i + width];
      const br = smooth[i + width + 1];

      const gx = -tl + tr - 2 * l + 2 * r - bl + br;
      const gy = -tl - 2 * t - tr + bl + 2 * b + br;
      const mag = Math.hypot(gx, gy);
      edgeMag[i] = mag;
      if (mag > maxMag) maxMag = mag;

      // Tangent vector is (-gy, gx)
      const tx = -gy;
      const ty = gx;
      jxx[i] = tx * tx;
      jyy[i] = ty * ty;
      jxy[i] = tx * ty;
    }
  }

  // Normalize edge magnitude smoothly
  for (let i = 0; i < count; i++) {
    edgeMag[i] = Math.min(1, edgeMag[i] / (maxMag * 0.42));
  }

  // Smooth structure tensor using a downsampled-stride neighborhood for speed & sweeping strokes
  const flowCos = new Float32Array(count);
  const flowSin = new Float32Array(count);
  const tRad = Math.max(4, Math.round(Math.min(width, height) * 0.014));
  const step = Math.max(2, Math.floor(tRad / 2));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      const y0 = Math.max(1, y - tRad);
      const y1 = Math.min(height - 2, y + tRad);
      const x0 = Math.max(1, x - tRad);
      const x1 = Math.min(width - 2, x + tRad);
      for (let yy = y0; yy <= y1; yy += step) {
        const ro = yy * width;
        for (let xx = x0; xx <= x1; xx += step) {
          const k = ro + xx;
          sxx += jxx[k];
          syy += jyy[k];
          sxy += jxy[k];
        }
      }
      const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      const idx = y * width + x;
      flowCos[idx] = Math.cos(angle);
      flowSin[idx] = Math.sin(angle);
    }
  }

  return { width, height, graded, edgeMag, flowCos, flowSin, luminance: lum };
}

function sampleRGB(field: FieldData, x: number, y: number): RGB {
  const ix = Math.max(0, Math.min(field.width - 1, Math.round(x)));
  const iy = Math.max(0, Math.min(field.height - 1, Math.round(y)));
  const idx = (iy * field.width + ix) * 4;
  return {
    r: field.graded[idx],
    g: field.graded[idx + 1],
    b: field.graded[idx + 2],
  };
}

/**
 * Computes stroke direction angle in radians combining structure tensor contours,
 * swirl harmonics (Van Gogh), horizontal water drift (Monet), or diagonal hatching (Cézanne).
 */
function sampleFlowAngle(
  field: FieldData,
  x: number,
  y: number,
  settings: PaintingSettings
): number {
  const ix = Math.max(0, Math.min(field.width - 1, Math.round(x)));
  const iy = Math.max(0, Math.min(field.height - 1, Math.round(y)));
  const i = iy * field.width + ix;
  const edge = field.edgeMag[i];
  const contourAngle = Math.atan2(field.flowSin[i], field.flowCos[i]);
  const offsetRad = (settings.angleOffset * Math.PI) / 180;

  const nx = x / field.width;
  const ny = y / field.height;

  switch (settings.flowMode) {
    case 'swirl': {
      // Rhythmic vortex curl inspired by Van Gogh's skies and rolling fields
      const swirl =
        Math.sin(nx * 6.5 + Math.cos(ny * 5.2) * 1.6) * 0.9 +
        Math.cos(ny * 7.4 - Math.sin(nx * 4.8) * 1.4) * 0.75 +
        Math.atan2(ny - 0.34, nx - 0.52) * 0.35;
      const blend = Math.min(0.82, edge * 1.15);
      return blendVectorAngles(swirl, contourAngle, blend) + offsetRad;
    }
    case 'horizontal': {
      // Serene horizontal shimmer with subtle wave undulation
      const wave = Math.sin(nx * 8.0 + ny * 11.0) * 0.16;
      const blend = Math.min(0.75, edge * 0.85);
      return blendVectorAngles(wave, contourAngle, blend) + offsetRad;
    }
    case 'diagonal': {
      // Constructive diagonal hatching
      const base = offsetRad;
      const blend = Math.min(0.32, edge * 0.42);
      return blendVectorAngles(base, contourAngle, blend);
    }
    case 'free': {
      // Organic gentle drift
      const drift = Math.sin(nx * 4.0 + ny * 3.0) * 0.45 + offsetRad;
      return blendVectorAngles(drift, contourAngle, Math.min(0.28, edge * 0.35));
    }
    case 'contour':
    default: {
      // Strong contour alignment near edges, graceful sweeping angle in calm areas
      const calm = Math.sin(nx * 3.8 + ny * 2.5) * 0.25 + offsetRad;
      const blend = Math.min(1, 0.22 + edge * 1.2);
      return blendVectorAngles(calm, contourAngle, blend);
    }
  }
}

function blendVectorAngles(a: number, b: number, t: number): number {
  // Use doubled angle so 0 and PI represent the same brushstroke axis
  const ax = Math.cos(a * 2);
  const ay = Math.sin(a * 2);
  const bx = Math.cos(b * 2);
  const by = Math.sin(b * 2);
  const rx = ax * (1 - t) + bx * t;
  const ry = ay * (1 - t) + by * t;
  return 0.5 * Math.atan2(ry, rx);
}

/**
 * Generates ordered multi-layer stroke positions (coarse underpainting -> midtones -> crisp edge detail -> highlight accents).
 */
function generateStrokePlan(field: FieldData, settings: PaintingSettings): StrokeSpec[] {
  const { width, height } = field;
  const rand = mulberry32(settings.seed * 7919 + 131);
  const passes = Math.max(1, Math.min(4, Math.round(settings.layers)));
  const densityNorm = settings.density / 100;
  const detailNorm = settings.detailPreservation / 100;
  const scaleRef = Math.min(width, height) / 760;
  const baseSize = Math.max(2.6, settings.brushSize * Math.max(0.55, scaleRef));
  const strokes: StrokeSpec[] = [];

  // Higher stroke budget when maximum detail preservation is requested
  const area = width * height;
  const baseCap = area > 2_000_000 ? 34000 : area > 1_000_000 ? 26000 : 19500;
  const maxTotalStrokes =
    detailNorm > 0.72
      ? Math.round(baseCap * (1.25 + (detailNorm - 0.72) * 3.4))
      : baseCap;

  for (let p = 0; p < passes; p++) {
    const isUnder = p === 0;
    const isTopHighlight = p === passes - 1 && passes >= 4;
    const sizeMul =
      passes === 1
        ? 1.0
        : isUnder
          ? 1.55
          : p === 1
            ? 0.92
            : p === 2
              ? 0.52 - detailNorm * 0.14
              : 0.34 - detailNorm * 0.13;

    const strokeSize = Math.max(1.5, baseSize * Math.max(0.18, sizeMul));
    const strokeLen = Math.max(
      strokeSize * 1.05,
      strokeSize * (1.1 + settings.strokeLength * (isTopHighlight && detailNorm > 0.7 ? 0.95 : 1.35))
    );

    const gridStep = isUnder
      ? Math.max(5, strokeSize * (1.18 - densityNorm * 0.42))
      : isTopHighlight
        ? Math.max(2.4, strokeSize * (1.42 - detailNorm * 0.36))
        : Math.max(3.2, strokeSize * (1.22 - densityNorm * 0.44));

    const passStrokes: StrokeSpec[] = [];

    for (let y = gridStep * 0.5; y < height; y += gridStep) {
      for (let x = gridStep * 0.5; x < width; x += gridStep) {
        const jx = x + (rand() - 0.5) * gridStep * 0.92;
        const jy = y + (rand() - 0.5) * gridStep * 0.92;
        if (jx < 0 || jy < 0 || jx >= width || jy >= height) continue;

        const idx = Math.floor(jy) * width + Math.floor(jx);
        const edge = field.edgeMag[idx];
        const lum = field.luminance[idx];

        if (isUnder) {
          // Broad coverage
          if (rand() > 0.25 + densityNorm * 0.78) continue;
        } else if (isTopHighlight) {
          // Crisp focal edges & luminous highlights; at high detail keep all medium/strong contours
          const keep =
            detailNorm > 0.78
              ? edge > 0.18 || lum > 0.72
              : lum > 0.68 || edge > 0.42;
          const keepProb = detailNorm > 0.78 ? (0.38 + edge * 0.95) * densityNorm : 0.48 * densityNorm;
          if (!keep || rand() > Math.min(1, keepProb)) continue;
        } else {
          // Edge-weighted detail preservation keeps eyes, glasses, lips, hair strands crisp
          const baseProb = p === 1 ? 0.62 * densityNorm : 0.22 * densityNorm;
          const edgeBoost = edge * (0.55 + detailNorm * 1.15);
          if (rand() > Math.min(1, baseProb + edgeBoost)) continue;
        }

        const sizeVar = 0.8 + rand() * 0.36;
        passStrokes.push({
          x: jx,
          y: jy,
          size: strokeSize * sizeVar,
          length: strokeLen * (0.76 + rand() * 0.44),
          passIndex: p,
          totalPasses: passes,
        });
      }
    }

    // Shuffle within pass for organic overlapping brushwork
    for (let i = passStrokes.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = passStrokes[i];
      passStrokes[i] = passStrokes[j];
      passStrokes[j] = tmp;
    }

    // Respect performance cap proportionally
    const budgetRemaining = Math.max(0, maxTotalStrokes - strokes.length);
    if (passStrokes.length > budgetRemaining) {
      strokes.push(...passStrokes.slice(0, budgetRemaining));
      break;
    }
    strokes.push(...passStrokes);
  }

  // Adaptive portrait micro-detail pass for razor-crisp features (eyes, rim, lips, hair, knit texture)
  if (detailNorm >= 0.78 && strokes.length < maxTotalStrokes) {
    const microBudget = maxTotalStrokes - strokes.length;
    const microSize = Math.max(1.15, Math.min(2.6, baseSize * (0.28 - (detailNorm - 0.78) * 0.45)));
    const microStep = Math.max(2.1, microSize * 1.75);
    const microStrokes: StrokeSpec[] = [];

    for (let y = microStep * 0.5; y < height; y += microStep) {
      for (let x = microStep * 0.5; x < width; x += microStep) {
        const jx = x + (rand() - 0.5) * microStep * 0.72;
        const jy = y + (rand() - 0.5) * microStep * 0.72;
        if (jx < 0 || jy < 0 || jx >= width || jy >= height) continue;
        const idx = Math.floor(jy) * width + Math.floor(jx);
        const edge = field.edgeMag[idx];
        // Strictly target crisp features & textured regions while letting smooth bokeh stay painterly
        if (edge < 0.24) continue;
        const prob = (edge - 0.16) * (0.65 + (detailNorm - 0.78) * 2.2);
        if (rand() > Math.min(1, prob)) continue;
        microStrokes.push({
          x: jx,
          y: jy,
          size: microSize * (0.85 + rand() * 0.3),
          length: microSize * (1.8 + settings.strokeLength * 0.9),
          passIndex: passes, // marks micro-detail pass
          totalPasses: passes,
        });
      }
    }

    for (let i = microStrokes.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = microStrokes[i];
      microStrokes[i] = microStrokes[j];
      microStrokes[j] = tmp;
    }

    strokes.push(...microStrokes.slice(0, microBudget));
  }

  return strokes;
}

/**
 * Traces a short curved path along the local flow field so long oil strokes bend organically.
 */
function traceCurvePoints(
  field: FieldData,
  startX: number,
  startY: number,
  length: number,
  baseAngle: number,
  curvature: number,
  settings: PaintingSettings
): Array<{ x: number; y: number }> {
  const segs = curvature > 0.15 && length > 10 ? 4 : 2;
  const stepLen = length / segs;
  const half = segs * 0.5;
  const pts: Array<{ x: number; y: number }> = [{ x: startX, y: startY }];

  // Step backward slightly so stroke centers around (startX, startY)
  let bx = startX;
  let by = startY;
  let bAngle = baseAngle;
  const backSteps = Math.floor(half);
  const backPts: Array<{ x: number; y: number }> = [];

  for (let s = 0; s < backSteps; s++) {
    bx -= Math.cos(bAngle) * stepLen;
    by -= Math.sin(bAngle) * stepLen;
    backPts.push({ x: bx, y: by });
    if (curvature > 0.05) {
      const nextAngle = sampleFlowAngle(field, bx, by, settings);
      bAngle = alignAngleAxis(bAngle, nextAngle, curvature * 0.72);
    }
  }

  let fx = startX;
  let fy = startY;
  let fAngle = baseAngle;
  const fwdPts: Array<{ x: number; y: number }> = [];
  for (let s = 0; s < segs - backSteps; s++) {
    fx += Math.cos(fAngle) * stepLen;
    fy += Math.sin(fAngle) * stepLen;
    fwdPts.push({ x: fx, y: fy });
    if (curvature > 0.05) {
      const nextAngle = sampleFlowAngle(field, fx, fy, settings);
      fAngle = alignAngleAxis(fAngle, nextAngle, curvature * 0.72);
    }
  }

  return [...backPts.reverse(), ...pts, ...fwdPts];
}

function alignAngleAxis(ref: number, target: number, blend: number): number {
  let diff = target - ref;
  while (diff > Math.PI / 2) diff -= Math.PI;
  while (diff < -Math.PI / 2) diff += Math.PI;
  return ref + diff * blend;
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  nx = 0,
  ny = 0
): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x + nx, pts[0].y + ny);
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x + nx, pts[1].y + ny);
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5 + nx;
      const my = (pts[i].y + pts[i + 1].y) * 0.5 + ny;
      ctx.quadraticCurveTo(pts[i].x + nx, pts[i].y + ny, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x + nx, last.y + ny);
  }
  ctx.stroke();
}

/**
 * Draws a single textured impressionist brushstroke using the selected brush medium.
 */
function drawBrushStroke(
  ctx: CanvasRenderingContext2D,
  field: FieldData,
  stroke: StrokeSpec,
  settings: PaintingSettings,
  paletteStops: RGB[],
  rand: () => number
): void {
  const { x, y, size, length, passIndex, totalPasses } = stroke;
  const isMicro = passIndex >= totalPasses;
  const rawAngle = sampleFlowAngle(field, x, y, settings);
  const jitterScale = isMicro ? 0.16 : 1;
  const jitterRad =
    ((rand() - 0.5) * (settings.angleJitter / 100) * jitterScale * Math.PI) / 1.5;
  const angle = rawAngle + jitterRad;
  const baseColor = sampleRGB(field, x, y);
  const brokenScale = isMicro
    ? settings.brokenColor * 0.18
    : passIndex === 0
      ? settings.brokenColor * 0.45
      : settings.brokenColor * 1.05;
  const color = applyBrokenColor(baseColor, brokenScale, rand, paletteStops);
  const impastoNorm = isMicro ? (settings.impasto / 100) * 0.35 : settings.impasto / 100;
  const curvNorm = settings.curvature / 100;
  const alpha = isMicro
    ? 0.94
    : passIndex === 0
      ? 0.96
      : passIndex === totalPasses - 1
        ? 0.88
        : 0.92;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (settings.brushShape) {
    case 'point': {
      // Divisionist / Pointillist optical dab with complementary companion speck
      const rx = size * (0.58 + rand() * 0.25);
      const ry = rx * (0.68 + settings.strokeLength * 0.22);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);

      if (impastoNorm > 0.15) {
        ctx.fillStyle = shadeColor(color, -24 * impastoNorm);
        ctx.beginPath();
        ctx.ellipse(0.6, 0.9, rx * 1.02, ry * 1.02, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = rgbString(color, alpha);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      if (impastoNorm > 0.25) {
        ctx.fillStyle = shadeColor(color, 34 * impastoNorm);
        ctx.beginPath();
        ctx.ellipse(-rx * 0.22, -ry * 0.22, rx * 0.42, ry * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Tiny neighboring optical mixing dot (Seurat style)
      if (settings.brokenColor > 20 && rand() < 0.42) {
        const companion = applyBrokenColor(baseColor, settings.brokenColor * 1.45, rand, paletteStops);
        ctx.fillStyle = rgbString(companion, 0.84);
        ctx.beginPath();
        ctx.arc(
          (rand() - 0.5) * rx * 1.9,
          (rand() - 0.5) * ry * 1.9,
          rx * (0.34 + rand() * 0.18),
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'impasto': {
      // Thick sculptural ribbon with crisp shadow under-edge & bright specular paint ridge
      const pts = traceCurvePoints(field, x, y, length, angle, curvNorm, settings);
      const perpX = -Math.sin(angle);
      const perpY = Math.cos(angle);
      const shift = size * 0.24;

      if (impastoNorm > 0.08) {
        ctx.strokeStyle = shadeColor(color, -42 * impastoNorm);
        ctx.lineWidth = size * 1.04;
        ctx.globalAlpha = 0.42 + impastoNorm * 0.25;
        strokePolyline(ctx, pts, perpX * shift, perpY * shift + 0.8);
      }

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = rgbString(color, 1);
      ctx.lineWidth = size * 0.96;
      strokePolyline(ctx, pts);

      // Parallel loaded-brush streak
      const streak = applyBrokenColor(color, Math.max(18, settings.brokenColor * 0.65), rand);
      ctx.strokeStyle = rgbString(streak, 0.62);
      ctx.lineWidth = Math.max(1, size * 0.36);
      strokePolyline(ctx, pts, perpX * -shift * 0.65, perpY * -shift * 0.65);

      // Thick top highlight ridge catching gallery light
      if (impastoNorm > 0.1) {
        ctx.globalAlpha = 0.35 + impastoNorm * 0.45;
        ctx.strokeStyle = shadeColor(color, 44 * impastoNorm);
        ctx.lineWidth = Math.max(1, size * 0.22);
        strokePolyline(ctx, pts, perpX * -shift * 1.05, perpY * -shift * 1.05 - 0.5);
      }
      ctx.globalAlpha = 1;
      break;
    }

    case 'hatch': {
      // Chalky dry pastel cross-hatched stroke (Degas)
      const pts = traceCurvePoints(field, x, y, length * 1.08, angle, curvNorm * 0.4, settings);
      const perpX = -Math.sin(angle);
      const perpY = Math.cos(angle);
      ctx.lineCap = 'butt';
      const strands = 3;
      for (let s = 0; s < strands; s++) {
        const off = (s - 1) * (size * 0.26);
        const tint = shadeColor(color, (s - 1) * 14 + (rand() - 0.5) * 14);
        ctx.strokeStyle = tint;
        ctx.globalAlpha = 0.38 + rand() * 0.32;
        ctx.lineWidth = Math.max(1.1, size * (0.24 + rand() * 0.18));
        strokePolyline(ctx, pts, perpX * off, perpY * off);
      }
      // Subtle cross-hatch accent in shadow/mid tones
      if (passIndex > 0 && rand() < 0.26) {
        const cAngle = angle + Math.PI * 0.42;
        const cl = length * 0.45;
        ctx.strokeStyle = rgbString(applyBrokenColor(color, 35, rand), 0.28);
        ctx.lineWidth = Math.max(1, size * 0.18);
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(cAngle) * cl * 0.5, y - Math.sin(cAngle) * cl * 0.5);
        ctx.lineTo(x + Math.cos(cAngle) * cl * 0.5, y + Math.sin(cAngle) * cl * 0.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }

    case 'fan': {
      // Feathered curved fan bristles (Renoir soft foliage & luminous warmth)
      const pts = traceCurvePoints(field, x, y, length * 0.95, angle, Math.max(0.35, curvNorm), settings);
      const perpX = -Math.sin(angle);
      const perpY = Math.cos(angle);

      ctx.strokeStyle = rgbString(color, 0.72);
      ctx.lineWidth = size * 0.95;
      strokePolyline(ctx, pts);

      const bristles = 3;
      for (let b = 0; b < bristles; b++) {
        const off = (b - 1) * size * 0.32;
        const bCol = applyBrokenColor(baseColor, settings.brokenColor * 0.85, rand, paletteStops);
        ctx.strokeStyle = rgbString(bCol, 0.55);
        ctx.lineWidth = Math.max(1.1, size * 0.34);
        strokePolyline(ctx, pts, perpX * off, perpY * off);
      }

      if (impastoNorm > 0.2) {
        ctx.strokeStyle = shadeColor(color, 32 * impastoNorm);
        ctx.globalAlpha = impastoNorm * 0.36;
        ctx.lineWidth = Math.max(0.8, size * 0.2);
        strokePolyline(ctx, pts, perpX * -size * 0.25, perpY * -size * 0.25);
        ctx.globalAlpha = 1;
      }
      break;
    }

    case 'oil':
    default: {
      // Classic flat hog-bristle oil stroke (Monet / Cézanne / Pissarro)
      const pts = traceCurvePoints(field, x, y, length, angle, curvNorm, settings);
      const perpX = -Math.sin(angle);
      const perpY = Math.cos(angle);

      // Subtle painted shadow edge when impasto > 0
      if (impastoNorm > 0.14) {
        ctx.globalAlpha = impastoNorm * 0.32;
        ctx.strokeStyle = shadeColor(color, -34 * impastoNorm);
        ctx.lineWidth = size * 0.98;
        strokePolyline(ctx, pts, perpX * size * 0.18, perpY * size * 0.18 + 0.5);
      }

      // Main dab body
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = rgbString(color, 1);
      ctx.lineWidth = size * 0.88;
      strokePolyline(ctx, pts);

      // Dual-loaded bristle track for authentic hand-mixed pigment texture
      if (size > 4.2) {
        const subColor = shadeColor(color, (rand() > 0.5 ? 1 : -1) * (12 + impastoNorm * 18));
        ctx.globalAlpha = 0.42;
        ctx.strokeStyle = subColor;
        ctx.lineWidth = Math.max(1, size * 0.26);
        strokePolyline(ctx, pts, perpX * (rand() - 0.5) * size * 0.46, perpY * (rand() - 0.5) * size * 0.46);
      }

      if (impastoNorm > 0.22) {
        ctx.globalAlpha = impastoNorm * 0.38;
        ctx.strokeStyle = shadeColor(color, 36 * impastoNorm);
        ctx.lineWidth = Math.max(0.8, size * 0.16);
        strokePolyline(ctx, pts, perpX * -size * 0.26, perpY * -size * 0.26);
      }

      ctx.globalAlpha = 1;
      break;
    }
  }
}

function paintUnderpaintingWash(
  ctx: CanvasRenderingContext2D,
  field: FieldData,
  settings: PaintingSettings
): void {
  const { width, height, graded } = field;
  const tmp = document.createElement('canvas');
  tmp.width = width;
  tmp.height = height;
  const tctx = tmp.getContext('2d')!;
  const img = new ImageData(new Uint8ClampedArray(graded), width, height);
  tctx.putImageData(img, 0, 0);

  // Subtle toned linen imprimatura visible in airy gaps
  ctx.save();
  ctx.fillStyle = settings.temperature < -10 ? '#E8E9EC' : '#F0EAE0';
  ctx.fillRect(0, 0, width, height);
  ctx.filter = `blur(${Math.max(4, Math.round(settings.brushSize * 0.55))}px)`;
  ctx.globalAlpha = settings.density < 60 ? 0.65 + (settings.density / 100) * 0.3 : 0.92;
  ctx.drawImage(tmp, 0, 0);
  ctx.restore();
}

/**
 * Blends fine edge-locked photographic micro-detail cleanly onto painted strokes
 * when detailPreservation > 76%, preserving likeness, eyes, glasses rims, knit ribs,
 * and hair strands while keeping smooth bokeh backgrounds fully painterly.
 */
function applyDetailGlaze(
  ctx: CanvasRenderingContext2D,
  field: FieldData,
  detailPreservation: number
): void {
  if (detailPreservation <= 76) return;
  const strength = Math.min(1, (detailPreservation - 76) / 24);
  const { width, height, graded, edgeMag } = field;
  const current = ctx.getImageData(0, 0, width, height);
  const dst = current.data;
  const maxBlend = 0.48 * strength;
  const baseSharp = 0.14 * strength;
  const count = width * height;

  for (let i = 0; i < count; i++) {
    const e = edgeMag[i];
    // Keep very flat background regions loose and painterly
    const w = e < 0.08 ? baseSharp * 0.25 : Math.min(0.64, baseSharp + Math.pow(e, 0.72) * maxBlend);
    const inv = 1 - w;
    const idx = i * 4;
    dst[idx] = Math.round(dst[idx] * inv + graded[idx] * w);
    dst[idx + 1] = Math.round(dst[idx + 1] * inv + graded[idx + 1] * w);
    dst[idx + 2] = Math.round(dst[idx + 2] * inv + graded[idx + 2] * w);
  }
  ctx.putImageData(current, 0, 0);
}

function applyCanvasTexture(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strength: number
): void {
  if (strength <= 0) return;
  const tile = getLinenPatternCanvas();
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;

  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = (strength / 100) * 0.38;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // Gentle tactile tooth
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = (strength / 100) * 0.14;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/**
 * Progressive, cancellable renderer for the interactive studio canvas.
 */
export class ImpressionismRenderer {
  private token = 0;
  private rafId: number | null = null;
  private cachedFieldKey = '';
  private cachedField: FieldData | null = null;

  public cancel(): void {
    this.token++;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public renderAsync(
    canvas: HTMLCanvasElement,
    sourceImage: HTMLImageElement,
    sourceId: string,
    targetWidth: number,
    targetHeight: number,
    settings: PaintingSettings,
    onStats: (stats: RenderStats) => void
  ): void {
    this.cancel();
    const activeToken = this.token;
    const t0 = performance.now();

    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fieldKey = [
      sourceId,
      targetWidth,
      targetHeight,
      settings.paletteId,
      settings.paletteStrength,
      settings.customShadowColor,
      settings.customHighlightColor,
      settings.temperature,
      settings.hueShift,
      settings.saturation,
      settings.exposure,
      settings.contrast,
      settings.shadowTint,
      settings.highlightGlow,
    ].join('|');

    let field: FieldData;
    if (this.cachedField && this.cachedFieldKey === fieldKey) {
      field = this.cachedField;
    } else {
      const off = document.createElement('canvas');
      off.width = targetWidth;
      off.height = targetHeight;
      const offCtx = off.getContext('2d', { willReadFrequently: true })!;
      offCtx.drawImage(sourceImage, 0, 0, targetWidth, targetHeight);
      const srcData = offCtx.getImageData(0, 0, targetWidth, targetHeight).data;
      field = computeFieldData(srcData, targetWidth, targetHeight, settings);
      this.cachedField = field;
      this.cachedFieldKey = fieldKey;
    }

    const paletteStops = resolvePaletteStops(settings);
    const strokes = generateStrokePlan(field, settings);
    const rand = mulberry32(settings.seed * 3571 + 47);

    // Paint instant underpainting wash so canvas never flashes blank
    paintUnderpaintingWash(ctx, field, settings);

    let cursor = 0;
    const total = strokes.length;

    onStats({
      width: targetWidth,
      height: targetHeight,
      strokeCount: 0,
      renderTimeMs: 0,
      progress: 0.04,
      isRendering: true,
    });

    const step = () => {
      if (activeToken !== this.token) return;
      const frameStart = performance.now();
      // Paint strokes within a ~13ms frame budget for buttery UI response
      while (cursor < total && performance.now() - frameStart < 13) {
        drawBrushStroke(ctx, field, strokes[cursor], settings, paletteStops, rand);
        cursor++;
      }

      if (cursor < total) {
        onStats({
          width: targetWidth,
          height: targetHeight,
          strokeCount: cursor,
          renderTimeMs: Math.round(performance.now() - t0),
          progress: cursor / total,
          isRendering: true,
        });
        this.rafId = requestAnimationFrame(step);
      } else {
        applyDetailGlaze(ctx, field, settings.detailPreservation);
        applyCanvasTexture(ctx, targetWidth, targetHeight, settings.canvasTexture);
        this.rafId = null;
        onStats({
          width: targetWidth,
          height: targetHeight,
          strokeCount: total,
          renderTimeMs: Math.round(performance.now() - t0),
          progress: 1,
          isRendering: false,
        });
      }
    };

    this.rafId = requestAnimationFrame(step);
  }
}

/**
 * Renders a crisp high-resolution export canvas with optional museum mat border & caption.
 */
export function renderExportCanvas(
  sourceImage: HTMLImageElement,
  exportMaxDim: number,
  settings: PaintingSettings,
  options?: {
    withFrame?: boolean;
    captionTitle?: string;
    captionArtist?: string;
  }
): HTMLCanvasElement {
  const natW = sourceImage.naturalWidth || sourceImage.width;
  const natH = sourceImage.naturalHeight || sourceImage.height;
  const ratio = Math.min(1, exportMaxDim / Math.max(natW, natH));
  const w = Math.max(64, Math.round(natW * ratio));
  const h = Math.max(64, Math.round(natH * ratio));

  const artCanvas = document.createElement('canvas');
  artCanvas.width = w;
  artCanvas.height = h;
  const ctx = artCanvas.getContext('2d')!;

  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const offCtx = off.getContext('2d', { willReadFrequently: true })!;
  offCtx.drawImage(sourceImage, 0, 0, w, h);
  const srcData = offCtx.getImageData(0, 0, w, h).data;

  const field = computeFieldData(srcData, w, h, settings);
  const paletteStops = resolvePaletteStops(settings);
  const strokes = generateStrokePlan(field, settings);
  const rand = mulberry32(settings.seed * 3571 + 47);

  paintUnderpaintingWash(ctx, field, settings);
  for (let i = 0; i < strokes.length; i++) {
    drawBrushStroke(ctx, field, strokes[i], settings, paletteStops, rand);
  }
  applyDetailGlaze(ctx, field, settings.detailPreservation);
  applyCanvasTexture(ctx, w, h, settings.canvasTexture);

  if (!options?.withFrame) {
    return artCanvas;
  }

  // Optional archival museum mat framing
  const padSide = Math.round(Math.max(w, h) * 0.055);
  const padBottom = Math.round(Math.max(w, h) * 0.088);
  const framed = document.createElement('canvas');
  framed.width = w + padSide * 2;
  framed.height = h + padSide + padBottom;
  const fctx = framed.getContext('2d')!;

  fctx.fillStyle = '#F6F4EE';
  fctx.fillRect(0, 0, framed.width, framed.height);

  // Subtle recessed mat line
  fctx.strokeStyle = '#DDD8CE';
  fctx.lineWidth = Math.max(1, Math.round(padSide * 0.03));
  fctx.strokeRect(padSide - 2, padSide - 2, w + 4, h + 4);

  fctx.drawImage(artCanvas, padSide, padSide);

  if (options.captionTitle || options.captionArtist) {
    const titleSize = Math.max(18, Math.round(w * 0.024));
    fctx.fillStyle = '#1E1D1B';
    fctx.font = `600 ${titleSize}px "Cormorant Garamond", Georgia, serif`;
    fctx.textBaseline = 'middle';
    const textY = padSide + h + padBottom * 0.5;
    if (options.captionTitle) {
      fctx.textAlign = 'left';
      fctx.fillText(options.captionTitle, padSide, textY);
    }
    if (options.captionArtist) {
      fctx.fillStyle = '#6B665D';
      fctx.font = `400 ${Math.round(titleSize * 0.64)}px "Manrope", system-ui, sans-serif`;
      fctx.textAlign = 'right';
      fctx.fillText(options.captionArtist, padSide + w, textY);
    }
  }

  return framed;
}
