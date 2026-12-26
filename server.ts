import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import { createServer as createViteServer } from 'vite';
import { generateAutoEditProject } from './src/server/autoEditor';

const execFileAsync = promisify(execFile);

const ROOT = process.cwd();
const ASSETS_DIR = path.join(ROOT, 'public', 'assets', 'aistudio');
const UPLOADS_DIR = path.join(ROOT, 'uploads', 'user');
const RENDERS_DIR = path.join(ROOT, 'uploads', 'renders');
const THUMBS_DIR = path.join(ROOT, 'uploads', 'thumbs');

for (const d of [UPLOADS_DIR, RENDERS_DIR, THUMBS_DIR]) {
  fs.mkdirSync(d, { recursive: true });
}

const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.mov', '.webm', '.mkv']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

interface MediaRecord {
  id: string;
  name: string;
  displayName: string;
  type: 'video' | 'audio' | 'image';
  url: string;
  filePath: string;
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  thumbnailUrl?: string;
}

const mediaCache = new Map<string, MediaRecord>();

function friendlyName(raw: string): string {
  return raw
    .replace(/\.[^.]+$/, '')
    .replace(/_[0-9a-f]{8}$/i, '')
    .replace(/__+/g, ' ')
    .replace(/[_-]+/g, ' ')
    .trim();
}

function makeMediaId(source: 'asset' | 'upload', filename: string): string {
  const hash = crypto.createHash('sha1').update(`${source}:${filename}`).digest('hex').slice(0, 10);
  return `${source}_${hash}`;
}

async function generateThumbnail(srcPath: string, outPath: string, duration: number): Promise<boolean> {
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 500) return true;
  const seek = Math.max(0.2, Math.min(duration * 0.25, 2.0));
  try {
    await execFileAsync('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-ss', seek.toFixed(2),
      '-i', srcPath,
      '-frames:v', '1',
      '-vf', 'scale=320:-2',
      '-q:v', '5',
      outPath,
    ], { timeout: 10000 });
    return fs.existsSync(outPath);
  } catch {
    return false;
  }
}

async function probeMediaFile(source: 'asset' | 'upload', filePath: string, filename: string): Promise<MediaRecord | null> {
  const ext = path.extname(filename).toLowerCase();
  const isVideo = VIDEO_EXTS.has(ext);
  const isAudio = AUDIO_EXTS.has(ext);
  const isImage = IMAGE_EXTS.has(ext);
  if (!isVideo && !isAudio && !isImage) return null;

  const id = makeMediaId(source, filename);
  const url = source === 'asset'
    ? `/assets/aistudio/${encodeURIComponent(filename)}`
    : `/api/files/uploads/${encodeURIComponent(filename)}`;

  if (isImage) {
    const rec: MediaRecord = {
      id,
      name: filename,
      displayName: friendlyName(filename),
      type: 'image',
      url,
      filePath,
      duration: 0,
      thumbnailUrl: url,
    };
    mediaCache.set(id, rec);
    return rec;
  }

  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath,
    ], { timeout: 10000 });
    const info = JSON.parse(stdout || '{}');
    const duration = Number(info.format?.duration || 0) || 0;
    const vStream = (info.streams || []).find((s: { codec_type?: string }) => s.codec_type === 'video');
    let fps: number | undefined;
    if (vStream?.r_frame_rate) {
      const [num, den] = String(vStream.r_frame_rate).split('/').map(Number);
      if (num && den) fps = Math.round((num / den) * 100) / 100;
    }

    let thumbnailUrl: string | undefined;
    if (isVideo) {
      const thumbFile = `${id}.jpg`;
      const thumbPath = path.join(THUMBS_DIR, thumbFile);
      const ok = await generateThumbnail(filePath, thumbPath, duration);
      if (ok) thumbnailUrl = `/api/files/thumbs/${thumbFile}`;
    }

    const rec: MediaRecord = {
      id,
      name: filename,
      displayName: friendlyName(filename),
      type: isVideo ? 'video' : 'audio',
      url,
      filePath,
      duration: Math.round(duration * 100) / 100,
      width: vStream?.width ? Number(vStream.width) : undefined,
      height: vStream?.height ? Number(vStream.height) : undefined,
      fps,
      thumbnailUrl,
    };
    mediaCache.set(id, rec);
    return rec;
  } catch {
    return null;
  }
}

async function scanAllMedia(): Promise<MediaRecord[]> {
  const results: MediaRecord[] = [];
  const sources: Array<['asset' | 'upload', string]> = [
    ['asset', ASSETS_DIR],
    ['upload', UPLOADS_DIR],
  ];
  for (const [kind, dir] of sources) {
    if (!fs.existsSync(dir)) continue;
    const entries = fs.readdirSync(dir).sort();
    for (const file of entries) {
      // Skip reference screenshots pasted into assets
      if (file.startsWith('image_') && file.endsWith('.png')) continue;
      const fullPath = path.join(dir, file);
      if (!fs.statSync(fullPath).isFile()) continue;
      const cached = mediaCache.get(makeMediaId(kind, file));
      if (cached) {
        results.push(cached);
        continue;
      }
      const probed = await probeMediaFile(kind, fullPath, file);
      if (probed) results.push(probed);
    }
  }
  return results;
}

function serializeMedia(m: MediaRecord) {
  const { filePath: _omit, ...rest } = m;
  return rest;
}

// ============================================================
// Render Jobs — Real FFmpeg Timeline Engine
// ============================================================

type TransitionKind =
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

type KeyframeCurve = 'ease_out_exp' | 'ease_in_out' | 'snap_linear' | 'bounce';
type CutoutMode = 'none' | 'focus_depth' | 'split_duo';
type EffectNodeKind =
  | 'shake_rot'
  | 'zoom_kick'
  | 'exposure_bloom'
  | 'directional_blur'
  | 'rgb_split'
  | 'bw_impact'
  | 'invert_flash'
  | 'glow_bloom';

interface RenderEffectNode {
  id: string;
  kind: EffectNodeKind;
  enabled: boolean;
  strength: number;
}

interface RenderClipKeyframes {
  scaleStart: number;
  scaleEnd: number;
  curve: KeyframeCurve;
}

interface RenderClipInput {
  id: string;
  mediaId: string;
  label: string;
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  transitionIn: TransitionKind;
  transitionDuration: number;
  shake: number; // 0..1
  cutInZoom?: number; // 1.0..1.65
  cutoutMode?: CutoutMode;
  keyframes?: RenderClipKeyframes;
  nodes?: RenderEffectNode[];
  brightnessLift?: number; // extra per-clip lift 0..0.25
  blackCard?: boolean;
  muted?: boolean;
  volume?: number;
}

interface RenderOverlayInput {
  id: string;
  pngDataUrl: string;
  startTime: number;
  endTime: number;
  anim?: 'pop' | 'slide_up' | 'drift_down' | 'fade';
  fadeIn?: number;
  fadeOut?: number;
}

interface RenderGradeInput {
  brightness: number; // -0.2 .. 0.3
  contrast: number;   // 0.8 .. 1.4
  saturation: number; // 0.0 .. 1.8
  gamma: number;      // 0.85 .. 1.35
  sharpness: number;  // 0 .. 1
  vignette: number;   // 0 .. 0.6
}

interface RenderAudioInput {
  mediaId: string | null;
  startOffset: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
}

interface RenderJob {
  id: string;
  status: 'running' | 'done' | 'error';
  progress: number;
  stage: string;
  outputPath?: string;
  outputName: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  sizeBytes?: number;
  error?: string;
  createdAt: number;
}

const renderJobs = new Map<string, RenderJob>();

function cleanupOldRenders() {
  const entries = Array.from(renderJobs.values()).sort((a, b) => b.createdAt - a.createdAt);
  for (let i = 10; i < entries.length; i++) {
    const old = entries[i];
    renderJobs.delete(old.id);
    const dir = path.join(RENDERS_DIR, old.id);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}

function getResolution(preset: string): { width: number; height: number } {
  if (preset === '4k') return { width: 3840, height: 2160 };
  if (preset === '1080p') return { width: 1920, height: 1080 };
  return { width: 1280, height: 720 };
}

function mapXfadeName(t: TransitionKind): string | null {
  switch (t) {
    case 'whip_left': return 'slideleft';
    case 'whip_right': return 'slideright';
    case 'smooth_left': return 'smoothleft';
    case 'smooth_right': return 'smoothright';
    case 'zoom_in': return 'hblur';
    case 'slice_h': return 'hlslice';
    case 'slice_v': return 'vuslice';
    case 'diag_wipe': return 'diagtl';
    case 'circle_open': return 'circleopen';
    case 'pixel_pop': return 'pixelize';
    case 'fade': return 'fade';
    case 'black_dip': return 'fadeblack';
    default: return null;
  }
}

function parseDataUrlPng(dataUrl: string): Buffer | null {
  const m = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  return Buffer.from(m[1], 'base64');
}

function getNode(clip: RenderClipInput, kind: EffectNodeKind): RenderEffectNode | null {
  if (!clip.nodes || clip.nodes.length === 0) return null;
  return clip.nodes.find((n) => n.kind === kind) || null;
}

function buildKeyframeZoomExpr(kf: RenderClipKeyframes, dur: number): string {
  const s0 = Math.max(1.0, Math.min(1.55, Number(kf.scaleStart) || 1.0));
  const s1 = Math.max(1.0, Math.min(1.55, Number(kf.scaleEnd) || 1.0));
  const delta = s1 - s0;
  const safeD = Math.max(0.25, dur).toFixed(3);
  if (kf.curve === 'snap_linear') {
    return `${s0.toFixed(3)}+(${delta.toFixed(3)})*min(1\\,in_time/${safeD})`;
  }
  if (kf.curve === 'ease_in_out') {
    return `${s0.toFixed(3)}+(${delta.toFixed(3)})*(0.5-0.5*cos(PI*min(1\\,in_time/${safeD})))`;
  }
  if (kf.curve === 'bounce') {
    return `${s1.toFixed(3)}-(${delta.toFixed(3)})*exp(-8*in_time)*cos(22*in_time)`;
  }
  // ease_out_exp (Graph-Editor signature!)
  return `${s1.toFixed(3)}-(${delta.toFixed(3)})*exp(-9.5*in_time)`;
}

function buildClipFilterChain(
  clip: RenderClipInput,
  dur: number,
  width: number,
  height: number,
  fps: number,
  grade: RenderGradeInput
): string {
  const spd = Math.max(0.3, Math.min(3.5, Number(clip.speed) || 1));
  const ptsFactor = (1 / spd).toFixed(4);
  const chain: string[] = [`setpts=${ptsFactor}*(PTS-STARTPTS)`];

  if (clip.blackCard) {
    chain.push(`scale=${width}:${height}:flags=fast_bilinear`);
    chain.push(`drawbox=x=0:y=0:w=iw:h=ih:color=black@1:t=fill`);
    chain.push(`fps=${fps}`, `settb=AVTB`, `setsar=1`, `format=yuv420p`);
    return chain.join(',');
  }

  // Respect Effect Nodes explicitly when present; otherwise fall back to clip flags
  const hasNodes = Array.isArray(clip.nodes) && clip.nodes.length > 0;
  const shakeNode = getNode(clip, 'shake_rot');
  const zoomNode = getNode(clip, 'zoom_kick');
  const expNode = getNode(clip, 'exposure_bloom');
  const blurNode = getNode(clip, 'directional_blur');
  const rgbNode = getNode(clip, 'rgb_split');
  const bwNode = getNode(clip, 'bw_impact');
  const invNode = getNode(clip, 'invert_flash');
  const glowNode = getNode(clip, 'glow_bloom');

  const shakeAmt =
    shakeNode !== null
      ? shakeNode.enabled
        ? Math.max(0, Math.min(1, shakeNode.strength))
        : 0
      : Math.max(0, Math.min(1, Number(clip.shake) || 0));

  const cutInZoom = Math.max(1.0, Math.min(1.65, Number(clip.cutInZoom) || 1.0));
  const isZoomPunch = clip.transitionIn === 'zoom_punch';
  const isSpinWhip = clip.transitionIn === 'spin_whip';
  const needsRot = isSpinWhip || shakeAmt >= 0.42;
  const needsMotionPad = shakeAmt > 0.08 || needsRot || isZoomPunch || cutInZoom > 1.01;

  if (needsMotionPad) {
    const rotMargin = isSpinWhip ? 0.14 : needsRot ? 0.08 : 0;
    const shakeMargin = shakeAmt > 0.08 ? 0.08 + shakeAmt * 0.08 : 0;
    const padPct = 1.0 + Math.max(rotMargin, shakeMargin);
    const sw = Math.ceil((width * padPct) / 2) * 2;
    const sh = Math.ceil((height * padPct) / 2) * 2;

    if (cutInZoom > 1.01) {
      const cw = Math.ceil((width * cutInZoom * padPct) / 2) * 2;
      const ch = Math.ceil((height * cutInZoom * padPct) / 2) * 2;
      chain.push(`scale=${cw}:${ch}:force_original_aspect_ratio=increase:flags=fast_bilinear`);
      chain.push(`crop=${sw}:${sh}:x='(iw-${sw})/2':y='(ih-${sh})/2'`);
    } else {
      chain.push(`scale=${sw}:${sh}:force_original_aspect_ratio=increase:flags=fast_bilinear`);
    }
    chain.push(`fps=${fps}`);

    if (isSpinWhip) {
      chain.push(`rotate=angle='0.115*exp(-9.5*t)*sin(24*t+0.4)':fillcolor=black@1:bilinear=1:enable='lt(t\\,0.34)'`);
    } else if (needsRot) {
      const degRad = (0.018 + shakeAmt * 0.032).toFixed(4);
      chain.push(`rotate=angle='${degRad}*exp(-11*t)*sin(36*t)':fillcolor=black@1:bilinear=1:enable='lt(t\\,0.32)'`);
    }

    const maxOx = Math.max(0, sw - width);
    const maxOy = Math.max(0, sh - height);
    const ampX = shakeAmt > 0.08 ? Math.round(Math.min(maxOx * 0.46, width * (0.014 + shakeAmt * 0.034))) : 0;
    const ampY = shakeAmt > 0.08 ? Math.round(Math.min(maxOy * 0.44, height * (0.014 + shakeAmt * 0.032))) : 0;
    if (ampX > 0 || ampY > 0) {
      const xExpr = `(iw-${width})/2 + if(lt(t\\,0.34)\\,${ampX}*exp(-10.5*t)*sin(42*t)\\,0)`;
      const yExpr = `(ih-${height})/2 + if(lt(t\\,0.34)\\,${ampY}*exp(-10.5*t)*cos(34*t)\\,0)`;
      chain.push(`crop=${width}:${height}:x='${xExpr}':y='${yExpr}'`);
    } else {
      chain.push(`crop=${width}:${height}`);
    }
  } else {
    chain.push(`scale=${width}:${height}:force_original_aspect_ratio=increase:flags=fast_bilinear`);
    chain.push(`crop=${width}:${height}`);
    chain.push(`fps=${fps}`);
  }

  // Real Keyframe Scale Graph OR Zoom Recoil Kick Node!
  const kf = clip.keyframes;
  const hasKeyframeMotion = kf && Math.abs((kf.scaleEnd || 1) - (kf.scaleStart || 1)) >= 0.03;
  const zoomNodeActive = zoomNode ? zoomNode.enabled : isZoomPunch || shakeAmt >= 0.68;

  if (hasKeyframeMotion && (!hasNodes || zoomNodeActive || kf.curve !== 'ease_out_exp')) {
    const zExpr = buildKeyframeZoomExpr(kf, dur);
    chain.push(
      `zoompan=z='${zExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=${fps}`
    );
  } else if (zoomNodeActive) {
    const strength = zoomNode ? zoomNode.strength : isZoomPunch ? 0.95 : 0.68;
    const zAmp = 0.08 + strength * 0.2;
    const zDecay = isZoomPunch ? 9.5 : 12.0;
    chain.push(
      `zoompan=z='1+${zAmp.toFixed(3)}*exp(-${zDecay}*in_time)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=${fps}`
    );
  }

  chain.push(`settb=AVTB`, `setsar=1`);

  // Bright balanced base color grade (+ optional glow bloom node lift!)
  const clipLift = Math.max(0, Math.min(0.28, Number(clip.brightnessLift) || 0));
  const glowBoost = glowNode && glowNode.enabled ? glowNode.strength : 0;
  const bright = Math.max(-0.25, Math.min(0.35, (grade.brightness ?? 0.05) + clipLift + glowBoost * 0.07));
  const contrast = Math.max(0.85, Math.min(1.42, (grade.contrast ?? 1.09) + glowBoost * 0.1));
  const sat = Math.max(0, Math.min(1.85, (grade.saturation ?? 1.24) + glowBoost * 0.14));
  const gamma = Math.max(0.85, Math.min(1.4, (grade.gamma ?? 1.09) + clipLift * 0.45));
  chain.push(`eq=brightness=${bright.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${sat.toFixed(3)}:gamma=${gamma.toFixed(3)}`);

  // Effect Node / Boundary Impact stack
  const td = Math.max(0.06, Math.min(0.35, Number(clip.transitionDuration) || 0.12));

  const applyExp = expNode ? expNode.enabled : clip.transitionIn === 'exposure_flash' || clip.transitionIn === 'flash';
  const applyBw = bwNode ? bwNode.enabled : clip.transitionIn === 'impact_bw';
  const applyInv = invNode ? invNode.enabled : clip.transitionIn === 'invert_hit';
  const applyRgb = rgbNode ? rgbNode.enabled : clip.transitionIn === 'glitch';
  const applyBlur = blurNode
    ? blurNode.enabled
    : clip.transitionIn === 'whip_left' ||
      clip.transitionIn === 'whip_right' ||
      clip.transitionIn === 'smooth_left' ||
      clip.transitionIn === 'smooth_right' ||
      clip.transitionIn === 'slice_h' ||
      clip.transitionIn === 'slice_v' ||
      clip.transitionIn === 'zoom_punch' ||
      clip.transitionIn === 'spin_whip';

  if (clip.transitionIn === 'flash') {
    chain.push(`fade=t=in:st=0:d=${Math.min(0.075, td).toFixed(3)}:color=white`);
  }
  if (applyExp) {
    const ev = (0.65 + (expNode?.strength ?? 0.85) * 0.95).toFixed(2);
    chain.push(`exposure=exposure=${ev}:enable='lt(t\\,0.067)'`);
    chain.push(`eq=brightness=0.10:contrast=1.20:enable='between(t\\,0.067\\,0.135)'`);
  }
  if (applyBw) {
    chain.push(`hue=s=0:enable='lt(t\\,0.072)'`);
    chain.push(`eq=contrast=2.35:brightness=0.10:enable='lt(t\\,0.072)'`);
  }
  if (applyInv) {
    chain.push(`negate=enable='lt(t\\,0.068)'`);
  }
  if (applyRgb) {
    const shift = Math.round(10 + (rgbNode?.strength ?? 0.85) * 16);
    const shift2 = Math.round(shift * 0.55);
    chain.push(`rgbashift=rh=${shift}:bh=-${shift}:enable='lt(t\\,0.068)'`);
    chain.push(`rgbashift=rh=-${shift2}:bh=${shift2}:enable='between(t\\,0.068\\,0.135)'`);
    chain.push(`eq=contrast=1.26:brightness=0.05:enable='lt(t\\,0.10)'`);
  }
  if (applyBlur) {
    const amt = Math.round(14 + (blurNode?.strength ?? 0.8) * 18);
    if (clip.transitionIn === 'slice_v') {
      chain.push(`avgblur=sizeX=1:sizeY=${amt}:enable='lt(t\\,${Math.min(0.10, td).toFixed(3)})'`);
    } else if (clip.transitionIn === 'zoom_punch' || clip.transitionIn === 'spin_whip') {
      chain.push(`avgblur=sizeX=${Math.round(amt * 0.7)}:sizeY=${Math.round(amt * 0.45)}:enable='lt(t\\,0.085)'`);
    } else {
      chain.push(`avgblur=sizeX=${amt}:sizeY=1:enable='lt(t\\,${Math.min(0.10, td).toFixed(3)})'`);
    }
  }

  chain.push(`format=yuv420p`);
  return chain.join(',');
}

// ============================================================
// Express App
// ============================================================

const app = express();
app.use(express.json({ limit: '40mb' }));

// CORS headers for preview iframe safety
app.use((_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  next();
});

// Range-enabled streaming for uploaded files and generated thumbnails
app.get('/api/files/:bucket/:filename', (req, res) => {
  const { bucket, filename } = req.params;
  const dirMap: Record<string, string> = {
    uploads: UPLOADS_DIR,
    thumbs: THUMBS_DIR,
  };
  const baseDir = dirMap[bucket];
  if (!baseDir) {
    res.status(400).json({ error: 'Invalid bucket.' });
    return;
  }
  const safeName = path.basename(decodeURIComponent(filename));
  const fullPath = path.join(baseDir, safeName);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  res.sendFile(path.resolve(fullPath));
});

app.get('/api/media', async (_req, res) => {
  try {
    const list = await scanAllMedia();
    res.json({ media: list.map(serializeMedia) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to scan media.' });
  }
});

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 50) || 'media';
    cb(null, `${base}_${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 250 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (VIDEO_EXTS.has(ext) || AUDIO_EXTS.has(ext) || IMAGE_EXTS.has(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file format.'));
    }
  },
});

app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }
    const rec = await probeMediaFile('upload', req.file.path, req.file.filename);
    if (!rec) {
      fs.unlinkSync(req.file.path);
      res.status(400).json({ error: 'Could not read media file.' });
      return;
    }
    res.json({ media: serializeMedia(rec) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
  }
});

// Real video/audio analyzer & automatic beat-matched edit generator!
app.post('/api/auto-edit', async (req, res) => {
  try {
    const allMedia = await scanAllMedia();
    const {
      videoIds = [],
      audioId = null,
      style = 'big_three',
      targetDuration = 12.5,
      customLyrics = '',
      creatorName = 'XADER',
      socialHandles = '@tiktok · @instagram · @youtube',
      avatarUrl = '/assets/aistudio/BingAIGC_87f6cdb9.jpg',
    } = (req.body || {}) as {
      videoIds?: string[];
      audioId?: string | null;
      style?: 'big_three' | 'like_him' | 'edgerunners';
      targetDuration?: number;
      customLyrics?: string;
      creatorName?: string;
      socialHandles?: string;
      avatarUrl?: string;
    };

    const usableVideos = allMedia.filter(
      (m) => m.type === 'video' && !m.name.startsWith('20261226-')
    );
    const selectedVideos =
      Array.isArray(videoIds) && videoIds.length > 0
        ? usableVideos.filter((v) => videoIds.includes(v.id))
        : usableVideos;

    if (selectedVideos.length === 0) {
      res.status(400).json({ error: 'Upload or select at least one video to analyze.' });
      return;
    }

    const audioRec =
      (audioId ? allMedia.find((m) => m.id === audioId && m.type === 'audio') : null) ||
      allMedia.find((m) => m.type === 'audio') ||
      null;

    const result = await generateAutoEditProject({
      videos: selectedVideos,
      audio: audioRec,
      style,
      targetDuration,
      customLyrics,
      creatorName,
      socialHandles,
      avatarUrl,
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Auto-edit analysis failed.' });
  }
});

// Start a real FFmpeg render job (preview OR export)
app.post('/api/render', async (req, res) => {
  try {
    await scanAllMedia();
    const {
      clips = [],
      overlays = [],
      audio = null,
      grade = { brightness: 0.05, contrast: 1.08, saturation: 1.24, gamma: 1.08, sharpness: 0.35, vignette: 0.14 },
      resolution = '720p',
      fps = 30,
      projectName = 'kineticut-edit',
    } = req.body as {
      clips: RenderClipInput[];
      overlays: RenderOverlayInput[];
      audio: RenderAudioInput | null;
      grade: RenderGradeInput;
      resolution: string;
      fps: number;
      projectName: string;
    };

    if (!Array.isArray(clips) || clips.length === 0) {
      res.status(400).json({ error: 'Add at least one clip to render.' });
      return;
    }

    const { width, height } = getResolution(resolution);
    const safeFps = fps === 60 ? 60 : 30;
    const jobId = `r_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const jobDir = path.join(RENDERS_DIR, jobId);
    fs.mkdirSync(jobDir, { recursive: true });

    const safeSlug = String(projectName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kineticut-edit';
    const outputName = `${safeSlug}-${resolution}-${safeFps}fps.mp4`;
    const outputPath = path.join(jobDir, outputName);

    // Resolve clips and exact timeline durations
    const resolvedClips: Array<{ clip: RenderClipInput; rec: MediaRecord; dur: number; srcSpan: number }> = [];
    for (const clip of clips) {
      const rec = mediaCache.get(clip.mediaId);
      if (!rec) continue;
      const srcStart = Math.max(0, Number(clip.sourceStart) || 0);
      const srcEnd = Math.min(rec.duration || 10, Math.max(srcStart + 0.25, Number(clip.sourceEnd) || srcStart + 1));
      const srcSpan = srcEnd - srcStart;
      const spd = Math.max(0.3, Math.min(3.5, Number(clip.speed) || 1));
      const dur = Math.max(0.2, srcSpan / spd);
      resolvedClips.push({ clip: { ...clip, sourceStart: srcStart, sourceEnd: srcEnd }, rec, dur, srcSpan });
    }

    if (resolvedClips.length === 0) {
      res.status(400).json({ error: 'No valid media clips found.' });
      return;
    }

    // Estimate exact total duration accounting for xfade overlaps
    let totalDur = resolvedClips[0].dur;
    const clipStartTimes: number[] = [0];
    const xfadeDurs: number[] = [0];
    for (let i = 1; i < resolvedClips.length; i++) {
      const xName = mapXfadeName(resolvedClips[i].clip.transitionIn);
      const maxOverlap = Math.min(resolvedClips[i - 1].dur * 0.4, resolvedClips[i].dur * 0.4, 0.45);
      const td = xName ? Math.max(0.08, Math.min(maxOverlap, Number(resolvedClips[i].clip.transitionDuration) || 0.18)) : 0;
      xfadeDurs.push(td);
      clipStartTimes.push(Math.max(0, totalDur - td));
      totalDur += resolvedClips[i].dur - td;
    }

    const job: RenderJob = {
      id: jobId,
      status: 'running',
      progress: 4,
      stage: 'Preparing timeline...',
      outputPath,
      outputName,
      width,
      height,
      fps: safeFps,
      duration: Math.round(totalDur * 100) / 100,
      createdAt: Date.now(),
    };
    renderJobs.set(jobId, job);
    cleanupOldRenders();

    res.json({
      jobId,
      status: job.status,
      duration: job.duration,
      clipStartTimes: clipStartTimes.map((t) => Math.round(t * 100) / 100),
    });

    // Run FFmpeg asynchronously
    (async () => {
      try {
        const ffArgs: string[] = ['-y', '-threads', '0', '-filter_complex_threads', '0', '-progress', 'pipe:1', '-nostats'];

        // 1. Add video clip inputs (trimmed precisely on input side for fast seek!)
        for (const item of resolvedClips) {
          ffArgs.push(
            '-ss', item.clip.sourceStart.toFixed(3),
            '-t', item.srcSpan.toFixed(3),
            '-i', item.rec.filePath
          );
        }

        // 2. Add master audio input (if selected & not muted)
        let audioInputIdx = -1;
        if (audio && !audio.muted && audio.mediaId) {
          const aRec = mediaCache.get(audio.mediaId);
          if (aRec) {
            audioInputIdx = resolvedClips.length;
            ffArgs.push(
              '-ss', Math.max(0, Number(audio.startOffset) || 0).toFixed(3),
              '-t', totalDur.toFixed(3),
              '-i', aRec.filePath
            );
          }
        }

        // 3. Save transparent text overlay PNGs and attach as bounded loop inputs for smooth fade/motion
        const savedOverlays: Array<{
          inputIdx: number;
          start: number;
          end: number;
          ovDur: number;
          anim: 'pop' | 'slide_up' | 'drift_down' | 'fade';
          fadeIn: number;
          fadeOut: number;
        }> = [];
        let nextIdx = resolvedClips.length + (audioInputIdx >= 0 ? 1 : 0);
        for (let i = 0; i < overlays.length; i++) {
          const ov = overlays[i];
          const buf = parseDataUrlPng(ov.pngDataUrl || '');
          if (!buf) continue;
          const pngPath = path.join(jobDir, `ov_${i}.png`);
          fs.writeFileSync(pngPath, buf);
          const start = Math.max(0, Math.min(totalDur - 0.08, Number(ov.startTime) || 0));
          const end = Math.max(start + 0.22, Math.min(totalDur, Number(ov.endTime) || totalDur));
          const ovDur = Math.max(0.22, end - start);
          // Decode PNG ONCE (avoids FFmpeg 4.4.2 -loop 1 PNG deadlock and is 10x faster!)
          ffArgs.push('-i', pngPath);
          savedOverlays.push({
            inputIdx: nextIdx++,
            start,
            end,
            ovDur,
            anim: ov.anim || 'slide_up',
            fadeIn: Math.max(0.05, Math.min(0.22, Number(ov.fadeIn) || 0.11)),
            fadeOut: Math.max(0.06, Math.min(0.24, Number(ov.fadeOut) || 0.14)),
          });
        }

        // 4. Build filter_complex graph
        const filters: string[] = [];

        for (let i = 0; i < resolvedClips.length; i++) {
          const item = resolvedClips[i];
          const chain = buildClipFilterChain(item.clip, item.dur, width, height, safeFps, grade);
          const cutout = !item.clip.blackCard ? item.clip.cutoutMode || 'none' : 'none';

          if (cutout === 'focus_depth') {
            // Real AMV multi-layer depth cut-out: soft dark blurred ambient backdrop + crisp floating hero panel!
            const fw = Math.round((width * 0.86) / 2) * 2;
            const fh = Math.round((height * 0.86) / 2) * 2;
            const ox = Math.round((width - fw) / 2);
            const oy = Math.round((height - fh) / 2);
            filters.push(`[${i}:v]${chain},split=2[cb${i}][cf${i}]`);
            filters.push(`[cb${i}]scale=${width}:${height},gblur=sigma=18,eq=brightness=-0.16:saturation=0.85[cbb${i}]`);
            filters.push(`[cf${i}]scale=${fw}:${fh}:flags=lanczos[cff${i}]`);
            filters.push(`[cbb${i}][cff${i}]overlay=${ox}:${oy},settb=AVTB,format=yuv420p[v${i}]`);
          } else if (cutout === 'split_duo') {
            // Real symmetrical cinema double-panel split cut-out!
            const hw = Math.round(width / 2 / 2) * 2;
            filters.push(`[${i}:v]${chain},split=2[sl${i}][sr${i}]`);
            filters.push(`[sl${i}]crop=${hw}:${height}:x='(iw-${hw})/2':y=0[sll${i}]`);
            filters.push(`[sr${i}]crop=${hw}:${height}:x='(iw-${hw})/2':y=0,hflip,eq=brightness=-0.04:contrast=1.12[srr${i}]`);
            filters.push(`[sll${i}][srr${i}]hstack=inputs=2,scale=${width}:${height},settb=AVTB,format=yuv420p[v${i}]`);
          } else {
            filters.push(`[${i}:v]${chain}[v${i}]`);
          }
        }

        // Chain clips with real xfade OR zero-overhead concat
        let curLabel = 'v0';
        let curLen = resolvedClips[0].dur;
        for (let i = 1; i < resolvedClips.length; i++) {
          const xName = mapXfadeName(resolvedClips[i].clip.transitionIn);
          const td = xfadeDurs[i];
          const outLabel = `vx${i}`;
          if (xName && td >= 0.05) {
            const offset = Math.max(0, curLen - td);
            filters.push(`[${curLabel}][v${i}]xfade=transition=${xName}:duration=${td.toFixed(3)}:offset=${offset.toFixed(3)},settb=AVTB[${outLabel}]`);
            curLen = offset + resolvedClips[i].dur;
          } else {
            filters.push(`[${curLabel}][v${i}]concat=n=2:v=1:a=0,settb=AVTB[${outLabel}]`);
            curLen += resolvedClips[i].dur;
          }
          curLabel = outLabel;
        }

        // Optional light global sharpening / soft vignette (skipped at 4K for speed)
        const postFx: string[] = [];
        const sharp = Math.max(0, Math.min(1, Number(grade.sharpness) || 0));
        if (sharp > 0.1 && width <= 1920) {
          postFx.push(`unsharp=3:3:${(sharp * 0.85).toFixed(2)}:3:3:0.0`);
        }
        const vig = Math.max(0, Math.min(0.6, Number(grade.vignette) || 0));
        if (vig > 0.06) {
          postFx.push(`vignette=angle=${(0.18 + vig * 0.45).toFixed(3)}:eval=init`);
        }
        if (postFx.length > 0) {
          filters.push(`[${curLabel}]${postFx.join(',')}[vpost]`);
          curLabel = 'vpost';
        }

        // Composite animated PNG text overlays (real alpha fade-in/out + ease-out motion settle!)
        for (let i = 0; i < savedOverlays.length; i++) {
          const ov = savedOverlays[i];
          const ovLabel = `ovp${i}`;
          const nextOut = `vo${i}`;
          const fadeOutStart = Math.max(ov.fadeIn + 0.04, ov.ovDur - ov.fadeOut);
          const ovFrames = Math.max(2, Math.ceil(ov.ovDur * safeFps));
          const sScale = width / 1280;
          const dyPx = Math.round((ov.anim === 'slide_up' ? 32 : ov.anim === 'drift_down' ? -24 : ov.anim === 'pop' ? 14 : 0) * sScale);
          const yExpr =
            dyPx !== 0
              ? `if(between(t\\,${ov.start.toFixed(3)}\\,${ov.end.toFixed(3)})\\,${dyPx}*exp(-12*(t-${ov.start.toFixed(3)}))\\,0)`
              : '0';
          filters.push(
            `[${ov.inputIdx}:v]scale=${width}:${height}:flags=fast_bilinear,format=rgba,` +
              `loop=loop=${ovFrames}:size=1:start=0,setpts=N/${safeFps}/TB,` +
              `fade=t=in:st=0:d=${ov.fadeIn.toFixed(3)}:alpha=1,` +
              `fade=t=out:st=${fadeOutStart.toFixed(3)}:d=${ov.fadeOut.toFixed(3)}:alpha=1,` +
              `setpts=PTS+${ov.start.toFixed(3)}/TB[${ovLabel}]`
          );
          filters.push(
            `[${curLabel}][${ovLabel}]overlay=x=0:y='${yExpr}':enable='between(t,${ov.start.toFixed(3)},${ov.end.toFixed(3)})':eof_action=pass[${nextOut}]`
          );
          curLabel = nextOut;
        }

        // Audio graph (master music + fade in/out + limiter)
        let finalAudioLabel: string | null = null;
        if (audioInputIdx >= 0 && audio) {
          const vol = Math.max(0, Math.min(1.5, Number(audio.volume) ?? 1));
          const afadeIn = Math.max(0, Math.min(2, Number(audio.fadeIn) || 0.08));
          const afadeOut = Math.max(0, Math.min(3, Number(audio.fadeOut) || 0.8));
          const outStart = Math.max(0, totalDur - afadeOut);
          const aChain = [
            `asetpts=PTS-STARTPTS`,
            `volume=${vol.toFixed(3)}`,
            afadeIn > 0.02 ? `afade=t=in:st=0:d=${afadeIn.toFixed(3)}` : '',
            afadeOut > 0.02 ? `afade=t=out:st=${outStart.toFixed(3)}:d=${afadeOut.toFixed(3)}` : '',
            `alimiter=limit=0.95:attack=5:release=50`,
          ].filter(Boolean).join(',');
          filters.push(`[${audioInputIdx}:a]${aChain}[aout]`);
          finalAudioLabel = 'aout';
        }

        ffArgs.push('-filter_complex', filters.join(';'));
        ffArgs.push('-map', `[${curLabel}]`);
        if (finalAudioLabel) {
          ffArgs.push('-map', `[${finalAudioLabel}]`, '-c:a', 'aac', '-b:a', '192k');
        } else {
          ffArgs.push('-an');
        }

        const crf = resolution === '720p' ? '23' : resolution === '1080p' ? '20' : '22';
        ffArgs.push(
          '-c:v', 'libx264',
          '-preset', 'ultrafast',
          '-crf', crf,
          '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart',
          '-t', totalDur.toFixed(3),
          outputPath
        );

        job.stage = `Rendering ${resolution} ${safeFps}fps...`;
        job.progress = 12;

        await new Promise<void>((resolve, reject) => {
          const proc = spawn('ffmpeg', ffArgs);
          let stderrTail = '';
          proc.stdout.on('data', (chunk: Buffer) => {
            const txt = chunk.toString();
            const m = txt.match(/out_time_us=(\d+)/);
            if (m) {
              const sec = Number(m[1]) / 1_000_000;
              job.progress = Math.min(97, Math.max(12, Math.round(12 + (sec / Math.max(0.5, totalDur)) * 84)));
            }
          });
          proc.stderr.on('data', (chunk: Buffer) => {
            stderrTail = (stderrTail + chunk.toString()).slice(-1800);
          });
          proc.on('error', reject);
          proc.on('close', (code) => {
            if (code === 0 && fs.existsSync(outputPath)) {
              resolve();
            } else {
              reject(new Error(`FFmpeg exited ${code}: ${stderrTail.trim().slice(-400)}`));
            }
          });
        });

        const stat = fs.statSync(outputPath);
        job.status = 'done';
        job.progress = 100;
        job.stage = 'Ready';
        job.sizeBytes = stat.size;
      } catch (err) {
        job.status = 'error';
        job.stage = 'Render failed';
        job.error = err instanceof Error ? err.message : 'Unknown FFmpeg error.';
      }
    })();
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start render.' });
  }
});

app.get('/api/render/:id', (req, res) => {
  const job = renderJobs.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Render job not found.' });
    return;
  }
  res.json({
    id: job.id,
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    duration: job.duration,
    width: job.width,
    height: job.height,
    fps: job.fps,
    sizeBytes: job.sizeBytes,
    outputName: job.outputName,
    videoUrl: job.status === 'done' ? `/api/render/${job.id}/video` : undefined,
    downloadUrl: job.status === 'done' ? `/api/render/${job.id}/download` : undefined,
    error: job.error,
  });
});

app.get('/api/render/:id/video', (req, res) => {
  const job = renderJobs.get(req.params.id);
  if (!job || job.status !== 'done' || !job.outputPath || !fs.existsSync(job.outputPath)) {
    res.status(404).json({ error: 'Rendered video not found.' });
    return;
  }
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${job.outputName}"`);
  res.sendFile(path.resolve(job.outputPath));
});

app.get('/api/render/:id/download', (req, res) => {
  const job = renderJobs.get(req.params.id);
  if (!job || job.status !== 'done' || !job.outputPath || !fs.existsSync(job.outputPath)) {
    res.status(404).json({ error: 'Rendered video not found.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(path.resolve(job.outputPath), job.outputName);
});

// Boot Vite middleware in dev or serve dist in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KinetiCut Studio running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot failed:', err);
  process.exit(1);
});
