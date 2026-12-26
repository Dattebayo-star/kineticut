import type { TextOverlay, TextTone } from '../types';

const imgCache = new Map<string, HTMLImageElement>();

function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const existing = imgCache.get(url);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    const img = existing || new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    if (!existing) {
      img.src = url;
      imgCache.set(url, img);
    }
  });
}

function setTracking(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px.toFixed(1)}px`;
  }
}

function getToneColors(tone: TextTone) {
  switch (tone) {
    case 'crimson':
      return {
        spec: '#FFF1F2',
        top: '#FDA4AF',
        mid: '#F43F5E',
        bottom: '#881337',
        glow: 'rgba(244, 63, 94, 0.72)',
        halo: 'rgba(225, 29, 72, 0.34)',
        accent: '#FB7185',
      };
    case 'cyan':
      return {
        spec: '#F0F9FF',
        top: '#BAE6FD',
        mid: '#38BDF8',
        bottom: '#0C4A6E',
        glow: 'rgba(56, 189, 248, 0.78)',
        halo: 'rgba(14, 165, 233, 0.34)',
        accent: '#7DD3FC',
      };
    case 'gold':
      return {
        spec: '#FEFCE8',
        top: '#FDE68A',
        mid: '#F59E0B',
        bottom: '#78350F',
        glow: 'rgba(251, 191, 36, 0.72)',
        halo: 'rgba(245, 158, 11, 0.32)',
        accent: '#FDE047',
      };
    case 'white':
    default:
      return {
        spec: '#FFFFFF',
        top: '#F8FAFC',
        mid: '#CBD5E1',
        bottom: '#475569',
        glow: 'rgba(255, 255, 255, 0.65)',
        halo: 'rgba(226, 232, 240, 0.25)',
        accent: '#FDE047',
      };
  }
}

/** Soft feathered radial atmospheric glow behind text (zero boxy shapes/bars!) */
function drawSoftBackdropHaze(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color = 'rgba(0,0,0,0.44)'
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, Math.max(0.2, ry / Math.max(1, rx)));
  const g = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
  g.addColorStop(0, color);
  g.addColorStop(0.55, color.replace(/[\d.]+\)$/, '0.18)'));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawAccentedLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  accentWord: string | undefined,
  accentColor: string,
  accentGlow: string,
  fill: string | CanvasGradient
) {
  const accent = (accentWord || '').trim().toUpperCase();
  if (!accent || !line.toUpperCase().includes(accent)) {
    ctx.fillStyle = fill;
    ctx.fillText(line, 0, 0);
    return;
  }

  const idx = line.toUpperCase().indexOf(accent);
  const before = line.slice(0, idx);
  const match = line.slice(idx, idx + accent.length);
  const after = line.slice(idx + accent.length);

  const wB = before ? ctx.measureText(before).width : 0;
  const wM = ctx.measureText(match).width;
  const wA = after ? ctx.measureText(after).width : 0;
  let x = -(wB + wM + wA) / 2;

  ctx.textAlign = 'left';
  const drawSeg = (seg: string, color: string | CanvasGradient, isAccent: boolean) => {
    if (!seg) return;
    ctx.save();
    if (isAccent) {
      ctx.shadowColor = accentGlow;
      ctx.shadowBlur = 24;
      ctx.fillStyle = color;
      ctx.fillText(seg, x, 0);
      // Crisp bright second pass
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = 0.28;
      ctx.fillText(seg, x, 0);
    } else {
      ctx.fillStyle = color;
      ctx.fillText(seg, x, 0);
    }
    ctx.restore();
    x += ctx.measureText(seg).width;
  };

  drawSeg(before, fill, false);
  drawSeg(match, accentColor, true);
  drawSeg(after, fill, false);
  ctx.textAlign = 'center';
}

/**
 * High-end anime edit typography renderer.
 * Designed after Molob, Wizzy, Boltzys, Edit with GK & Kami:
 * - Zero ugly chunky black outlines
 * - Zero clipped serif overhangs (strict safe-margin measuring)
 * - Multi-pass specular gradients, soft optical bloom, feathered legibility haze
 */
export async function renderTextOverlayPng(
  overlay: TextOverlay,
  width = 1280,
  height = 720,
  fallbackAvatar?: string
): Promise<string> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.ready;
    } catch {
      // fallback safely
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);

  const s = width / 1280;
  const palette = getToneColors(overlay.tone);
  const raw = (overlay.text || '').trim();

  // 1. OUTRO CREDITS CARD (Clean Molob/XADER signature credits)
  if (overlay.style === 'outro_card') {
    const cx = width / 2;
    const cy = height / 2;
    const avX = cx - 154 * s;
    const avY = cy + 6 * s;
    const avR = 76 * s;

    drawSoftBackdropHaze(ctx, cx, cy, 460 * s, 260 * s, 'rgba(30, 64, 175, 0.22)');

    ctx.save();
    ctx.font = `700 ${Math.round(52 * s)}px "Oswald", "Anton", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setTracking(ctx, 14 * s);
    ctx.shadowColor = 'rgba(255,255,255,0.45)';
    ctx.shadowBlur = 22 * s;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('EDITED BY', cx, avY - avR - 58 * s);
    ctx.restore();

    const avUrl = overlay.avatarUrl || fallbackAvatar || '';
    const avImg = avUrl ? await loadImage(avUrl) : null;
    ctx.save();
    ctx.shadowColor = 'rgba(56,189,248,0.65)';
    ctx.shadowBlur = 28 * s;
    ctx.fillStyle = '#09090D';
    ctx.beginPath();
    ctx.arc(avX, avY, avR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    if (avImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(avX, avY, avR - 2 * s, 0, Math.PI * 2);
      ctx.clip();
      const sc = Math.max((avR * 2) / avImg.naturalWidth, (avR * 2) / avImg.naturalHeight);
      const dw = avImg.naturalWidth * sc;
      const dh = avImg.naturalHeight * sc;
      ctx.drawImage(avImg, avX - dw / 2, avY - dh / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.font = `700 ${Math.round(44 * s)}px "Cinzel", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText((raw || 'XD').slice(0, 2).toUpperCase(), avX, avY);
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = Math.max(2.5, 3.5 * s);
    ctx.shadowColor = 'rgba(56,189,248,0.7)';
    ctx.shadowBlur = 16 * s;
    ctx.beginPath();
    ctx.arc(avX, avY, avR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = `800 ${Math.round(30 * s)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setTracking(ctx, 5 * s);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText((raw || 'XADER').toUpperCase(), avX, avY + avR + 36 * s);
    ctx.restore();

    const handles = (overlay.subtext || '@tiktok · @instagram · @youtube')
      .split(/[·|,\n]+/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 3);
    const dotColors = ['#25F4EE', '#E1306C', '#FF3B30'];
    const rx = cx + 20 * s;
    const step = 46 * s;
    const startY = avY - ((handles.length - 1) * step) / 2;

    ctx.save();
    ctx.font = `600 ${Math.round(28 * s)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    handles.forEach((h, i) => {
      const ly = startY + i * step;
      const dot = dotColors[i % dotColors.length];
      ctx.save();
      ctx.shadowColor = dot;
      ctx.shadowBlur = 14 * s;
      ctx.fillStyle = dot;
      ctx.beginPath();
      ctx.arc(rx - 18 * s, ly, 6.5 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(248,250,252,0.92)';
      ctx.fillText(h, rx, ly);
    });
    ctx.restore();

    ctx.save();
    ctx.font = `700 ${Math.round(22 * s)}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setTracking(ctx, 6 * s);
    ctx.shadowColor = 'rgba(250,204,21,0.5)';
    ctx.shadowBlur = 14 * s;
    ctx.fillStyle = '#FDE047';
    ctx.fillText('FOLLOW FOR MORE EDITS', cx, height * 0.87);
    ctx.restore();

    return canvas.toDataURL('image/png');
  }

  if (!raw) return canvas.toDataURL('image/png');

  // 2. ECHO SERIF (Refined Molob "Like Him" dual-scale: airy translucent serif + razor-sharp white center word, strict 80% safe width!)
  if (overlay.style === 'echo_serif') {
    const word = raw.toUpperCase();
    const maxW = width * 0.78; // generous margin so serif overhangs NEVER clip!
    const maxH = height * 0.56;
    let echoPx = Math.round(maxH);
    ctx.font = `700 ${echoPx}px "Playfair Display", "Cinzel", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setTracking(ctx, Math.round(echoPx * 0.02));
    const mw = ctx.measureText(word).width;
    if (mw > maxW && mw > 0) {
      echoPx = Math.max(Math.round(height * 0.14), Math.floor(echoPx * (maxW / mw)));
      setTracking(ctx, Math.round(echoPx * 0.02));
      ctx.font = `700 ${echoPx}px "Playfair Display", "Cinzel", serif`;
    }

    // Subtle colored atmospheric halo behind word
    drawSoftBackdropHaze(ctx, width / 2, height * 0.5, width * 0.36, height * 0.24, palette.halo);

    // Translucent layered gradient serif (lets anime eyes/action shine cleanly through!)
    ctx.save();
    ctx.translate(width / 2, height * 0.5);
    const g = ctx.createLinearGradient(0, -echoPx * 0.44, 0, echoPx * 0.44);
    g.addColorStop(0, `${palette.top}99`);
    g.addColorStop(0.5, `${palette.mid}5C`);
    g.addColorStop(1, `${palette.bottom}32`);
    ctx.fillStyle = g;
    ctx.fillText(word, 0, 0);

    // Hairline luminous rim stroke around large translucent serif for editorial polish
    ctx.lineWidth = Math.max(1.2, 1.8 * s);
    ctx.strokeStyle = `${palette.spec}55`;
    ctx.strokeText(word, 0, 0);
    ctx.restore();

    // Dead-center glowing miniature pure-white core word
    ctx.save();
    ctx.translate(width / 2, height * 0.5);
    const smallPx = Math.max(Math.round(height * 0.044), Math.round(height * 0.068));
    ctx.font = `700 ${smallPx}px "Cinzel", "Playfair Display", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setTracking(ctx, Math.round(14 * s));
    // Soft dark micro-glow for legibility over bright skies
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 12 * s;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(word, 0, 0);
    // Clean white optical bloom pass
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = 20 * s;
    ctx.fillText(word, 0, 0);
    ctx.restore();

    return canvas.toDataURL('image/png');
  }

  const posY = Math.max(0.15, Math.min(0.86, overlay.positionY || 0.5));
  const cx = width / 2;
  const cy = height * posY;
  const text =
    overlay.style === 'quote_title'
      ? `“${raw.replace(/^[“”"]+|[“”"]+$/g, '').toUpperCase()}”`
      : raw.toUpperCase();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // 3. CHROME IMPACT & POWER 3D (Sleek Molob/Boltzys brushed metallic sheen — zero clunky cartoon outline!)
  if (overlay.style === 'power_3d' || overlay.style === 'chrome_impact') {
    const isChrome = overlay.style === 'chrome_impact';
    let px = Math.round((isChrome ? 86 : 94) * s);
    const tracking = Math.round((isChrome ? 14 : 11) * s);
    const fontFamily = isChrome ? '"Oswald", "Barlow Condensed", sans-serif' : '"Anton", "Oswald", sans-serif';
    const weight = isChrome ? 700 : 400;

    ctx.font = `${weight} ${px}px ${fontFamily}`;
    setTracking(ctx, tracking);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 1);
    const scaleClamp = widest > width * 0.8 ? (width * 0.8) / widest : 1;

    drawSoftBackdropHaze(ctx, cx, cy, Math.min(width * 0.44, widest * scaleClamp * 0.65), 110 * s, 'rgba(0,0,0,0.46)');

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scaleClamp, scaleClamp);
    ctx.font = `${weight} ${px}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setTracking(ctx, tracking);

    const lineStep = px * 1.1;
    const firstY = -((lines.length - 1) * lineStep) / 2;

    // Pass 1: Wide colored optical bloom behind letters
    ctx.save();
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = 42 * s;
    ctx.fillStyle = palette.mid;
    ctx.globalAlpha = 0.72;
    lines.forEach((line, i) => ctx.fillText(line, 0, firstY + i * lineStep));
    ctx.restore();

    // Pass 2: Subtle soft beveled depth shadow (NOT blocky stepped stacks!)
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 12 * s;
    lines.forEach((line, i) => ctx.fillText(line, 3.5 * s, firstY + i * lineStep + 4.5 * s));
    ctx.restore();

    // Pass 3: Brushed metallic specular gradient fill
    const g = ctx.createLinearGradient(0, -px * 0.48, 0, px * 0.48);
    if (isChrome) {
      g.addColorStop(0, '#FFFFFF');
      g.addColorStop(0.42, palette.spec);
      g.addColorStop(0.5, palette.mid);
      g.addColorStop(0.58, palette.top);
      g.addColorStop(1, '#FFFFFF');
    } else {
      g.addColorStop(0, '#FFFFFF');
      g.addColorStop(0.52, palette.top);
      g.addColorStop(0.76, palette.mid);
      g.addColorStop(1, palette.bottom);
    }

    ctx.save();
    ctx.fillStyle = g;
    lines.forEach((line, i) => ctx.fillText(line, 0, firstY + i * lineStep));
    // Hairline specular rim highlight
    ctx.lineWidth = Math.max(0.8, 1.2 * s);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    lines.forEach((line, i) => ctx.strokeText(line, 0, firstY + i * lineStep));
    ctx.restore();

    if (overlay.subtext) {
      ctx.save();
      ctx.font = `600 ${Math.round(18 * s)}px "Plus Jakarta Sans", sans-serif`;
      setTracking(ctx, 10 * s);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 10 * s;
      ctx.fillText(overlay.subtext.toUpperCase(), 0, firstY + lines.length * lineStep - 12 * s);
      ctx.restore();
    }

    ctx.restore();
    return canvas.toDataURL('image/png');
  }

  // 4. Clean refined layouts for hero_title, floating_lyric, stacked_dialogue, quote_title
  let fontFamily = '"Oswald", sans-serif';
  let fontStyle = '';
  let weight = 700;
  let px = 78 * s;
  let tracking = 16 * s;

  if (overlay.style === 'hero_title') {
    fontFamily = '"Barlow Condensed", "Oswald", sans-serif';
    weight = 800;
    px = 92 * s;
    tracking = 20 * s;
  } else if (overlay.style === 'floating_lyric') {
    fontFamily = '"Playfair Display", "Plus Jakarta Sans", serif';
    fontStyle = 'italic';
    weight = 700;
    px = 58 * s;
    tracking = 7 * s;
  } else if (overlay.style === 'stacked_dialogue') {
    fontFamily = '"Plus Jakarta Sans", sans-serif';
    weight = 700;
    px = 42 * s;
    tracking = 6 * s;
  } else if (overlay.style === 'quote_title') {
    fontFamily = '"Playfair Display", "Cinzel", serif';
    fontStyle = 'italic';
    weight = 700;
    px = 48 * s;
    tracking = 5 * s;
  }

  const fontDecl = `${fontStyle ? fontStyle + ' ' : ''}${weight} ${Math.round(px)}px ${fontFamily}`;
  ctx.font = fontDecl;
  setTracking(ctx, tracking);
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 1);
  const ratio = widest > width * 0.82 ? (width * 0.82) / widest : 1;

  // Soft optical legibility haze over footage (zero rectangles/bars!)
  if (overlay.style !== 'quote_title') {
    drawSoftBackdropHaze(
      ctx,
      cx,
      cy,
      Math.min(width * 0.42, widest * ratio * 0.65 + 70 * s),
      (lines.length * px * 0.72 + 40 * s) * ratio,
      overlay.style === 'floating_lyric' ? palette.halo : 'rgba(0,0,0,0.42)'
    );
  } else {
    drawSoftBackdropHaze(ctx, cx, cy, width * 0.36, 95 * s, 'rgba(255,255,255,0.08)');
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ratio, ratio);
  ctx.font = fontDecl;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setTracking(ctx, tracking);

  const lineStep = px * (overlay.style === 'stacked_dialogue' ? 1.24 : 1.14);
  const firstY = -((lines.length - 1) * lineStep) / 2;

  let fill: string | CanvasGradient = '#FFFFFF';
  if (overlay.style === 'hero_title' && overlay.tone !== 'white') {
    const g = ctx.createLinearGradient(0, -px * 0.48, 0, px * 0.48);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.62, palette.spec);
    g.addColorStop(1, palette.top);
    fill = g;
  }

  // Pass 1: subtle dark depth halo for razor crisp readability
  ctx.save();
  ctx.shadowColor = overlay.style === 'quote_title' ? 'rgba(255,255,255,0.32)' : 'rgba(0,0,0,0.88)';
  ctx.shadowBlur = (overlay.style === 'quote_title' ? 24 : 18) * s;
  ctx.shadowOffsetY = overlay.style === 'floating_lyric' ? 0 : 2.5 * s;

  lines.forEach((line, i) => {
    ctx.save();
    ctx.translate(0, firstY + i * lineStep);
    if (overlay.style === 'stacked_dialogue' && i === 0 && lines.length > 1) {
      // Subtle muted hierarchy on first line
      ctx.globalAlpha = 0.82;
      ctx.font = `600 ${Math.round(px * 0.78)}px "Plus Jakarta Sans", sans-serif`;
      setTracking(ctx, 10 * s);
    }
    drawAccentedLine(ctx, line, overlay.accentWord, palette.accent, palette.glow, fill);
    ctx.restore();
  });
  ctx.restore();

  // Pass 2: soft colored/white optical bloom on floating lyrics & hero titles
  if (overlay.style === 'floating_lyric' || overlay.style === 'hero_title') {
    ctx.save();
    ctx.shadowColor = overlay.tone === 'white' ? 'rgba(255,255,255,0.7)' : palette.glow;
    ctx.shadowBlur = (overlay.style === 'floating_lyric' ? 26 : 30) * s;
    ctx.globalAlpha = 0.52;
    lines.forEach((line, i) => {
      ctx.fillStyle = overlay.tone === 'white' ? '#FFFFFF' : palette.top;
      ctx.fillText(line, 0, firstY + i * lineStep);
    });
    ctx.restore();
  }

  // Optional crisp tracked subtext under hero_title or quote_title
  if (overlay.subtext) {
    ctx.save();
    ctx.font = `600 ${Math.round(18 * s)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setTracking(ctx, 10 * s);
    ctx.fillStyle = overlay.tone === 'white' ? 'rgba(255,255,255,0.72)' : palette.top;
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 10 * s;
    ctx.fillText(overlay.subtext.toUpperCase(), 0, firstY + lines.length * lineStep + 6 * s);
    ctx.restore();
  }

  ctx.restore();
  return canvas.toDataURL('image/png');
}
