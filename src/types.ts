export type TransitionKind =
  | 'cut'
  | 'exposure_flash'
  | 'flash'
  | 'impact_bw'
  | 'invert_hit'
  | 'zoom_punch'
  | 'spin_whip'
  | 'whip_left'
  | 'whip_right'
  | 'smooth_left'
  | 'smooth_right'
  | 'zoom_in'
  | 'slice_h'
  | 'slice_v'
  | 'diag_wipe'
  | 'circle_open'
  | 'pixel_pop'
  | 'glitch'
  | 'black_dip'
  | 'fade';

export type StylePresetId = 'big_three' | 'like_him' | 'edgerunners';

export type TextStyle =
  | 'echo_serif'
  | 'hero_title'
  | 'floating_lyric'
  | 'stacked_dialogue'
  | 'quote_title'
  | 'power_3d'
  | 'chrome_impact'
  | 'outro_card';

export type TextAnim = 'pop' | 'slide_up' | 'drift_down' | 'fade';

export type TextTone = 'white' | 'crimson' | 'cyan' | 'gold';

export type KeyframeCurve = 'ease_out_exp' | 'ease_in_out' | 'snap_linear' | 'bounce';

export type CutoutMode = 'none' | 'focus_depth' | 'split_duo';

export type EffectNodeKind =
  | 'shake_rot'
  | 'zoom_kick'
  | 'exposure_bloom'
  | 'directional_blur'
  | 'rgb_split'
  | 'bw_impact'
  | 'invert_flash'
  | 'glow_bloom';

export interface EffectNode {
  id: string;
  kind: EffectNodeKind;
  enabled: boolean;
  strength: number; // 0.1 .. 1.0
}

export interface ClipKeyframes {
  scaleStart: number; // 0.95 .. 1.55
  scaleEnd: number;   // 0.95 .. 1.55
  curve: KeyframeCurve;
}

export interface MediaAsset {
  id: string;
  name: string;
  displayName: string;
  type: 'video' | 'audio' | 'image';
  url: string;
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  thumbnailUrl?: string;
}

export interface ClipItem {
  id: string;
  mediaId: string;
  label: string;
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  transitionIn: TransitionKind;
  transitionDuration: number;
  shake: number; // 0..1
  cutInZoom?: number; // 1.0..1.65 macro eye/action punch-in
  cutoutMode?: CutoutMode;
  keyframes?: ClipKeyframes;
  nodes?: EffectNode[];
  brightnessLift: number; // 0..0.25 per-clip lift for dark scenes
  blackCard?: boolean;
  muted?: boolean;
  volume?: number;
}

export interface TextOverlay {
  id: string;
  clipIndex: number; // anchored relative to this clip
  text: string;
  subtext?: string;
  accentWord?: string;
  style: TextStyle;
  anim?: TextAnim;
  tone: TextTone;
  avatarUrl?: string;
  positionY: number; // 0.15..0.88
  delayIn: number; // seconds after clip start
  tailPad: number; // seconds trimmed before clip end
}

export interface AudioTrack {
  mediaId: string | null;
  startOffset: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
}

export interface ColorGrade {
  brightness: number; // -0.2..0.3
  contrast: number;   // 0.85..1.35
  saturation: number; // 0..1.8
  gamma: number;      // 0.85..1.35
  sharpness: number;  // 0..1
  vignette: number;   // 0..0.5
}

export interface AutoEditSummary {
  videosAnalyzed: number;
  shotsDetected: number;
  clipsPicked: number;
  bpm: number;
  dropOffset: number;
  dropAtSec: number;
  beatCount: number;
  avgBrightness: number;
}

export interface ProjectData {
  name: string;
  clips: ClipItem[];
  texts: TextOverlay[];
  audio: AudioTrack;
  grade: ColorGrade;
  creatorName: string;
  socialHandles: string;
  avatarUrl: string;
  analysis?: AutoEditSummary;
}

export interface RenderStatus {
  id: string;
  status: 'running' | 'done' | 'error';
  progress: number;
  stage: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  sizeBytes?: number;
  outputName?: string;
  videoUrl?: string;
  downloadUrl?: string;
  error?: string;
}

export interface ClipTiming {
  index: number;
  clip: ClipItem;
  start: number;
  end: number;
  duration: number;
  overlap: number;
}

export const TRANSITION_LABELS: Record<TransitionKind, string> = {
  cut: 'Hard Cut',
  exposure_flash: 'Exposure Bloom',
  flash: 'White Flash',
  impact_bw: 'B&W Impact Frame',
  invert_hit: 'Invert Impact',
  zoom_punch: 'Zoom Punch',
  spin_whip: 'Spin Whip',
  whip_left: 'Whip Left (Blur)',
  whip_right: 'Whip Right (Blur)',
  smooth_left: 'Smooth Whip L',
  smooth_right: 'Smooth Whip R',
  zoom_in: 'Blur Rush',
  slice_h: 'H-Slice Cut',
  slice_v: 'V-Slice Cut',
  diag_wipe: 'Diagonal Wipe',
  circle_open: 'Iris Open',
  pixel_pop: 'Pixel Pop',
  glitch: 'RGB Split Glitch',
  black_dip: 'Black Dip',
  fade: 'Soft Fade',
};

export const TEXT_STYLE_LABELS: Record<TextStyle, string> = {
  echo_serif: 'Echo Serif (Dual-Scale)',
  hero_title: 'Clean Hero Display',
  floating_lyric: 'Atmospheric Lyric',
  stacked_dialogue: 'Cinema Dialogue + Accent',
  quote_title: 'Editorial Quote Card',
  power_3d: 'Chrome Glow Impact',
  chrome_impact: 'Brushed Metallic Title',
  outro_card: 'EDITED BY Outro',
};

export const NODE_LABELS: Record<EffectNodeKind, string> = {
  shake_rot: 'Shake + Rotation',
  zoom_kick: 'Zoom Recoil Kick',
  exposure_bloom: 'Exposure Bloom',
  directional_blur: 'Directional Blur',
  rgb_split: 'RGB Split Glitch',
  bw_impact: 'B&W Manga Impact',
  invert_flash: 'Invert Impact Flash',
  glow_bloom: 'Soft Highlight Glow',
};

export const CURVE_LABELS: Record<KeyframeCurve, string> = {
  ease_out_exp: 'Exp Ease-Out',
  ease_in_out: 'Smooth S-Curve',
  snap_linear: 'Linear Ramp',
  bounce: 'Elastic Bounce',
};

const XFADE_KINDS = new Set<TransitionKind>([
  'whip_left',
  'whip_right',
  'smooth_left',
  'smooth_right',
  'zoom_in',
  'slice_h',
  'slice_v',
  'diag_wipe',
  'circle_open',
  'pixel_pop',
  'fade',
  'black_dip',
]);

export function computeTimelineTimings(clips: ClipItem[]): { items: ClipTiming[]; totalDuration: number } {
  const items: ClipTiming[] = [];
  let cursor = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const srcSpan = Math.max(0.25, c.sourceEnd - c.sourceStart);
    const dur = Math.max(0.2, srcSpan / Math.max(0.3, Math.min(3.5, c.speed || 1)));
    let overlap = 0;
    if (i > 0 && XFADE_KINDS.has(c.transitionIn)) {
      const prevDur = items[i - 1].duration;
      const maxOverlap = Math.min(prevDur * 0.36, dur * 0.36, 0.42);
      overlap = Math.max(0.06, Math.min(maxOverlap, c.transitionDuration || 0.14));
    }
    const start = Math.max(0, cursor - overlap);
    const end = start + dur;
    items.push({ index: i, clip: c, start, end, duration: dur, overlap });
    cursor = end;
  }
  return { items, totalDuration: cursor };
}
