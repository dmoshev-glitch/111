import { PALETTE_PRESETS } from '../data/presets';
import type { PaintingSettings } from '../types/studio';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function clampByte(v: number): number {
  if (v < 0) return 0;
  if (v > 255) return 255;
  return v;
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) {
    return { r: 128, g: 128, b: 128 };
  }
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return [h, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

export function hslToRgb(h: number, s: number, l: number): RGB {
  let r: number;
  let g: number;
  let b: number;

  if (s <= 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  return {
    r: clampByte(r * 255),
    g: clampByte(g * 255),
    b: clampByte(b * 255),
  };
}

export function resolvePaletteStops(settings: PaintingSettings): RGB[] {
  if (settings.paletteId === 'custom') {
    const shadow = hexToRgb(settings.customShadowColor);
    const highlight = hexToRgb(settings.customHighlightColor);
    const mid: RGB = {
      r: (shadow.r + highlight.r) * 0.5,
      g: (shadow.g + highlight.g) * 0.5,
      b: (shadow.b + highlight.b) * 0.5,
    };
    return [shadow, mid, highlight];
  }
  const preset =
    PALETTE_PRESETS.find((p) => p.id === settings.paletteId) ?? PALETTE_PRESETS[0];
  return preset.stops.map(hexToRgb);
}

export function samplePaletteGradient(stops: RGB[], t: number): RGB {
  if (stops.length === 0) return { r: 128, g: 128, b: 128 };
  if (stops.length === 1) return stops[0];
  const clamped = Math.max(0, Math.min(1, t));
  const pos = clamped * (stops.length - 1);
  const idx = Math.floor(pos);
  const nextIdx = Math.min(stops.length - 1, idx + 1);
  const frac = pos - idx;
  const a = stops[idx];
  const b = stops[nextIdx];
  return {
    r: a.r + (b.r - a.r) * frac,
    g: a.g + (b.g - a.g) * frac,
    b: a.b + (b.b - a.b) * frac,
  };
}

/**
 * Applies impressionist color grading, shadow tinting, highlight glow,
 * and pigment palette harmonization directly to a source RGBA buffer.
 */
export function buildGradedImage(
  srcData: Uint8ClampedArray,
  width: number,
  height: number,
  settings: PaintingSettings
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(srcData.length);
  const stops = resolvePaletteStops(settings);
  const usePalette = settings.paletteId !== 'original' && settings.paletteStrength > 0;
  const palMix = usePalette ? settings.paletteStrength / 100 : 0;

  const exposureMul = Math.pow(2, settings.exposure / 45);
  const contrastFactor =
    settings.contrast >= 0
      ? 1 + (settings.contrast / 100) * 1.15
      : 1 + (settings.contrast / 100) * 0.72;
  const temp = settings.temperature / 100;
  const hueOffset = settings.hueShift / 360;
  const satScale = 1 + settings.saturation / 100;
  const shadowMix = settings.shadowTint / 100;
  const glowMix = settings.highlightGlow / 100;

  // Impressionist violet-cobalt shadow pigment and warm sunlit highlight pigment
  const shadowPigment = { r: 44, g: 52, b: 108 };
  const highlightPigment = { r: 255, g: 242, b: 208 };

  const totalPixels = width * height;
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    let r = srcData[idx] * exposureMul;
    let g = srcData[idx + 1] * exposureMul;
    let b = srcData[idx + 2] * exposureMul;

    // Contrast centered around mid-tone
    r = (r - 128) * contrastFactor + 128;
    g = (g - 128) * contrastFactor + 128;
    b = (b - 128) * contrastFactor + 128;

    // Light warmth / coolness temperature
    r += temp * 26;
    g += temp * 5;
    b -= temp * 24;

    r = clampByte(r);
    g = clampByte(g);
    b = clampByte(b);

    // Hue & Saturation shift
    if (hueOffset !== 0 || satScale !== 1) {
      let [h, s, l] = rgbToHsl(r, g, b);
      h = (h + hueOffset + 1) % 1;
      s = Math.max(0, Math.min(1, s * satScale));
      const shifted = hslToRgb(h, s, l);
      r = shifted.r;
      g = shifted.g;
      b = shifted.b;
    }

    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

    // Classic impressionist colored shadows (avoid muddy black)
    if (shadowMix > 0) {
      const weight = Math.pow(Math.max(0, 1 - lum * 1.45), 1.8) * shadowMix * 0.56;
      r = r * (1 - weight) + shadowPigment.r * weight;
      g = g * (1 - weight) + shadowPigment.g * weight;
      b = b * (1 - weight) + shadowPigment.b * weight;
    }

    // Warm sunlit highlight bloom
    if (glowMix > 0) {
      const weight = Math.pow(Math.max(0, (lum - 0.52) / 0.48), 1.6) * glowMix * 0.42;
      r = r * (1 - weight) + highlightPigment.r * weight;
      g = g * (1 - weight) + highlightPigment.g * weight;
      b = b * (1 - weight) + highlightPigment.b * weight;
    }

    // Palette harmonization (luminance-guided oil pigment blending while preserving hue vitality)
    if (palMix > 0) {
      const pCol = samplePaletteGradient(stops, lum);
      // Softly pull chrominance toward artist pigment while preserving perceptual depth
      const blend = palMix * 0.78;
      const origR = r;
      const origG = g;
      const origB = b;
      r = origR * (1 - blend) + pCol.r * blend;
      g = origG * (1 - blend) + pCol.g * blend;
      b = origB * (1 - blend) + pCol.b * blend;
    }

    out[idx] = clampByte(r);
    out[idx + 1] = clampByte(g);
    out[idx + 2] = clampByte(b);
    out[idx + 3] = 255;
  }

  return out;
}

/**
 * Generates optical broken-color variations around a sampled stroke color,
 * mirroring how impressionists juxtaposed pure warm/cool dabs.
 */
export function applyBrokenColor(
  base: RGB,
  brokenStrength: number,
  rand: () => number,
  paletteStops?: RGB[]
): RGB {
  if (brokenStrength <= 0) return base;
  const k = brokenStrength / 100;
  let [h, s, l] = rgbToHsl(base.r, base.g, base.b);

  // Subtle hue jitter (~±28 deg at 100%)
  const hueJit = (rand() - 0.5) * 0.16 * k;
  h = (h + hueJit + 1) % 1;

  // Lift chroma slightly so neighboring dabs vibrate rather than graying out
  s = Math.max(0, Math.min(1, s + (rand() - 0.36) * 0.28 * k));
  l = Math.max(0.03, Math.min(0.97, l + (rand() - 0.5) * 0.16 * k));

  let res = hslToRgb(h, s, l);

  // Occasionally pull a dab subtly toward a nearby pigment from the artist's palette
  if (paletteStops && paletteStops.length >= 2 && rand() < 0.25 * k) {
    const pCol = samplePaletteGradient(
      paletteStops,
      Math.max(0, Math.min(1, l + (rand() - 0.5) * 0.22))
    );
    const mix = 0.28 * k;
    res = {
      r: clampByte(res.r * (1 - mix) + pCol.r * mix),
      g: clampByte(res.g * (1 - mix) + pCol.g * mix),
      b: clampByte(res.b * (1 - mix) + pCol.b * mix),
    };
  }

  return res;
}

export function shadeColor(rgb: RGB, delta: number): string {
  const r = clampByte(Math.round(rgb.r + delta));
  const g = clampByte(Math.round(rgb.g + delta));
  const b = clampByte(Math.round(rgb.b + delta));
  return `rgb(${r},${g},${b})`;
}

export function rgbString(rgb: RGB, alpha = 1): string {
  if (alpha >= 0.999) {
    return `rgb(${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)})`;
  }
  return `rgba(${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)},${alpha.toFixed(3)})`;
}
