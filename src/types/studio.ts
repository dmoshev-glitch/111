export type BrushShape = 'oil' | 'impasto' | 'point' | 'hatch' | 'fan';

export type FlowMode = 'contour' | 'swirl' | 'diagonal' | 'horizontal' | 'free';

export type ViewMode = 'painted' | 'compare' | 'original';

export type InspectorTab = 'masters' | 'brush' | 'color';

export interface PaintingSettings {
  // Brush & Stroke Parameters
  brushShape: BrushShape;
  brushSize: number; // 4 - 32
  strokeLength: number; // 0.4 - 3.2 multiplier
  density: number; // 30 - 100 %
  flowMode: FlowMode;
  angleOffset: number; // -90 to 90 deg
  angleJitter: number; // 0 - 100 %
  layers: number; // 1 - 4 passes
  impasto: number; // 0 - 100 %
  detailPreservation: number; // 0 - 100 %
  canvasTexture: number; // 0 - 100 %
  curvature: number; // 0 - 100 %

  // Color & Harmony Parameters
  paletteId: string;
  paletteStrength: number; // 0 - 100 %
  customShadowColor: string; // hex
  customHighlightColor: string; // hex
  brokenColor: number; // 0 - 100 % optical color jitter
  temperature: number; // -100 to 100
  hueShift: number; // -180 to 180
  saturation: number; // -50 to 100
  exposure: number; // -40 to 40
  contrast: number; // -40 to 60
  shadowTint: number; // 0 - 100 % violet/blue shadow shift
  highlightGlow: number; // 0 - 100 % warm sunlit highlight bloom

  // Seed for deterministic brushstroke placement
  seed: number;
}

export interface PalettePreset {
  id: string;
  name: string;
  subtitle: string;
  /** Color stops ordered from deepest shadow (0) to brightest highlight (1) */
  stops: string[];
  /** Hex swatches displayed in UI */
  swatches: string[];
}

export interface MasterPreset {
  id: string;
  name: string;
  artistShort: string;
  years: string;
  period: string;
  description: string;
  swatches: string[];
  settings: Omit<PaintingSettings, 'seed'>;
  isCustom?: boolean;
}

export interface SamplePhoto {
  id: string;
  title: string;
  location: string;
  src: string;
  recommendedMasterId: string;
}

export interface RenderStats {
  width: number;
  height: number;
  strokeCount: number;
  renderTimeMs: number;
  progress: number; // 0..1
  isRendering: boolean;
}
