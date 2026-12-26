import type { ClipItem, MediaAsset, ProjectData, StylePresetId, TextOverlay } from '../types';

export const DEFAULT_AVATAR_URL = '/assets/aistudio/BingAIGC_87f6cdb9.jpg';

// Exact 112.0 BPM grid from Hot (feat. Gunna) MP3 (measured via FFmpeg RMS/flux!)
// startOffset: 18.85s -> Opening kick at 0.00s, silent breather at ~1.6-2.1s, HUGE 808 DROP at 2.68s (RMS 256 -> 10,135!)
const AUDIO_DROP_OFFSET = 18.85;
const BEAT = 60 / 112; // 0.5357s

export const DEFAULT_GRADE = {
  brightness: 0.04,
  contrast: 1.11,
  saturation: 1.24,
  gamma: 1.08,
  sharpness: 0.42,
  vignette: 0.12,
};

export const STYLE_PRESETS: Array<{ id: StylePresetId; label: string; summary: string }> = [
  {
    id: 'big_three',
    label: 'Big Three',
    summary: 'Beat-locked 112 BPM drop (18.85s), velocity speed ramps, macro eye cut-ins, B&W impact frame, zoom punch & chrome typography',
  },
  {
    id: 'like_him',
    label: 'Like Him',
    summary: 'Flowing syllable edit with smooth directional blur whips, dual-scale echo serif chain & italic atmospheric lyrics',
  },
  {
    id: 'edgerunners',
    label: 'Edgerunners',
    summary: 'Aggressive invert impact frames, RGB split glitches, spin whips, heavy rotation recoil shakes & neon chrome climax',
  },
];

export function buildProjectForStyle(media: MediaAsset[], style: StylePresetId = 'big_three'): ProjectData {
  const videos = media.filter((m) => m.type === 'video' && !m.name.startsWith('20261226-'));
  const audio = media.find((m) => m.type === 'audio') || null;

  const itachi = videos.find((v) => v.name.toLowerCase().includes('itachi')) || videos[0];
  const bee = videos.find((v) => v.name.toLowerCase().includes('95b3ff5f')) || videos[1] || videos[0];
  const rage = videos.find((v) => v.name.toLowerCase().includes('255372e6')) || videos[2] || videos[0];

  const makeClip = (
    m: MediaAsset | undefined,
    label: string,
    s: number,
    e: number,
    opts: Partial<ClipItem> = {}
  ): ClipItem | null => {
    if (!m) return null;
    const maxD = Math.max(1, m.duration || 10);
    const sourceStart = Math.max(0, Math.min(maxD - 0.35, s));
    const sourceEnd = Math.max(sourceStart + 0.25, Math.min(maxD, e));
    return {
      id: `clip_${style}_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Math.round(sourceStart * 10)}`,
      mediaId: m.id,
      label,
      sourceStart: Math.round(sourceStart * 100) / 100,
      sourceEnd: Math.round(sourceEnd * 100) / 100,
      speed: opts.speed ?? 1,
      transitionIn: opts.transitionIn ?? 'cut',
      transitionDuration: opts.transitionDuration ?? 0.12,
      shake: opts.shake ?? 0,
      cutInZoom: opts.cutInZoom ?? 1.0,
      brightnessLift: opts.brightnessLift ?? 0,
      blackCard: opts.blackCard ?? false,
      muted: true,
      volume: 0.9,
    };
  };

  if (style === 'like_him') {
    // Smooth flow & syllable echo-serif whip chain locked to 112 BPM drop (18.85s)
    const clips = [
      // 0..2.14s (4 beats) intro build -> slow-mo hook into macro eye cut-in
      makeClip(bee, 'Sharingan Slow', 39.2, 40.0, { speed: 0.75, transitionIn: 'cut', shake: 0.18 }), // 1.07s (2 beats)
      makeClip(itachi, 'Itachi Genjutsu', 29.8, 30.48, { speed: 0.85, transitionIn: 'smooth_left', transitionDuration: 0.14, shake: 0.28, brightnessLift: 0.11 }), // 0.80s
      // Breather right before 2.68s 808 drop!
      makeClip(itachi, 'Eye Cut-In', 38.6, 39.12, { speed: 1.0, transitionIn: 'cut', cutInZoom: 1.42, shake: 0.22, brightnessLift: 0.1 }), // 0.52s
      // 2.68s MASSIVE 808 DROP!
      makeClip(bee, 'Mangekyou Drop', 51.4, 52.35, { speed: 0.88, transitionIn: 'exposure_flash', transitionDuration: 0.1, shake: 0.88 }), // 1.08s
      // Back-to-back syllable echo serif whip chain (LOOK -> LIKE -> HIM)
      makeClip(bee, 'Red Chakra', 31.8, 32.5, { speed: 1.15, transitionIn: 'smooth_left', transitionDuration: 0.12, shake: 0.78, brightnessLift: 0.06 }),
      makeClip(itachi, 'Blade Glint', 6.1, 6.72, { speed: 1.0, transitionIn: 'smooth_right', transitionDuration: 0.12, shake: 0.72, cutInZoom: 1.24, brightnessLift: 0.09 }),
      makeClip(bee, 'Blood Mangekyou', 56.0, 56.9, { speed: 0.9, transitionIn: 'zoom_punch', transitionDuration: 0.1, shake: 0.86 }),
      // Hero climax sequence
      makeClip(rage, 'Rage Scream', 5.9, 6.62, { speed: 1.0, transitionIn: 'impact_bw', transitionDuration: 0.09, shake: 0.84, brightnessLift: 0.07 }),
      makeClip(bee, 'Wide Showdown', 20.1, 21.1, { speed: 0.93, transitionIn: 'smooth_left', transitionDuration: 0.14, shake: 0.45 }),
      makeClip(bee, 'Fire Sweep', 44.3, 45.22, { speed: 1.05, transitionIn: 'spin_whip', transitionDuration: 0.12, shake: 0.84 }),
      makeClip(rage, 'Cave Explosion', 17.6, 18.68, { speed: 1.0, transitionIn: 'exposure_flash', transitionDuration: 0.1, shake: 0.95 }),
      makeClip(bee, 'Amaterasu Sky', 67.8, 69.0, { speed: 0.92, transitionIn: 'circle_open', transitionDuration: 0.18, shake: 0.74 }),
      makeClip(itachi, 'Outro Credits', 29.8, 32.0, { speed: 1, transitionIn: 'fade', transitionDuration: 0.36, blackCard: true, shake: 0 }),
    ].filter((c): c is ClipItem => Boolean(c));

    const texts: TextOverlay[] = [
      { id: 'lh0', clipIndex: 0, text: 'Forgive me', subtext: 'sasuke', style: 'floating_lyric', anim: 'fade', tone: 'white', positionY: 0.78, delayIn: 0.08, tailPad: 0.08 },
      { id: 'lh1', clipIndex: 3, text: 'NO MERCY\nLEFT INSIDE', accentWord: 'MERCY', style: 'stacked_dialogue', anim: 'slide_up', tone: 'gold', positionY: 0.8, delayIn: 0.08, tailPad: 0.06 },
      { id: 'lh2', clipIndex: 4, text: 'LOOK', style: 'echo_serif', anim: 'pop', tone: 'cyan', positionY: 0.5, delayIn: 0.02, tailPad: 0.02 },
      { id: 'lh3', clipIndex: 5, text: 'LIKE', style: 'echo_serif', anim: 'pop', tone: 'gold', positionY: 0.5, delayIn: 0.02, tailPad: 0.02 },
      { id: 'lh4', clipIndex: 6, text: 'HIM', style: 'echo_serif', anim: 'pop', tone: 'crimson', positionY: 0.5, delayIn: 0.02, tailPad: 0.02 },
      { id: 'lh5', clipIndex: 8, text: 'All it took was one look', style: 'floating_lyric', anim: 'drift_down', tone: 'white', positionY: 0.82, delayIn: 0.08, tailPad: 0.06 },
      { id: 'lh6', clipIndex: 10, text: 'CHIDORI', subtext: 'FINAL STRIKE', style: 'chrome_impact', anim: 'pop', tone: 'cyan', positionY: 0.78, delayIn: 0.06, tailPad: 0.06 },
      { id: 'lh7', clipIndex: clips.length - 1, text: 'XADER', subtext: '@tiktok · @instagram · @youtube', style: 'outro_card', anim: 'fade', tone: 'white', avatarUrl: DEFAULT_AVATAR_URL, positionY: 0.5, delayIn: 0.06, tailPad: 0 },
    ];

    return {
      name: 'Uchiha — Like Him Flow',
      clips,
      texts,
      audio: { mediaId: audio?.id || null, startOffset: AUDIO_DROP_OFFSET, volume: 1, fadeIn: 0.06, fadeOut: 0.85, muted: false },
      grade: { brightness: 0.04, contrast: 1.09, saturation: 1.18, gamma: 1.08, sharpness: 0.36, vignette: 0.12 },
      creatorName: 'XADER',
      socialHandles: '@tiktok · @instagram · @youtube',
      avatarUrl: DEFAULT_AVATAR_URL,
    };
  }

  if (style === 'edgerunners') {
    // High-impact invert hits, RGB split glitches, spin whips & neon chrome typography
    const clips = [
      makeClip(itachi, 'Sharingan Slow', 38.6, 39.25, { speed: 0.65, transitionIn: 'cut', shake: 0.25, brightnessLift: 0.11 }), // 1.00s
      makeClip(bee, 'Eye Macro Snap', 39.8, 40.38, { speed: 1.08, transitionIn: 'glitch', transitionDuration: 0.12, cutInZoom: 1.48, shake: 0.78 }), // 0.54s
      makeClip(rage, 'Rage Cut-In', 5.9, 6.45, { speed: 1.0, transitionIn: 'invert_hit', transitionDuration: 0.08, cutInZoom: 1.32, shake: 0.85, brightnessLift: 0.07 }), // 0.55s
      makeClip(itachi, 'Quote Breather', 29.8, 30.39, { speed: 1.0, transitionIn: 'cut', blackCard: true, shake: 0 }), // 0.59s tension breather!
      // 2.68s 808 DROP!
      makeClip(bee, 'Mangekyou Slam', 51.4, 52.35, { speed: 0.88, transitionIn: 'zoom_punch', transitionDuration: 0.1, shake: 0.98 }),
      makeClip(itachi, 'Chidori Strike', 21.0, 21.65, { speed: 1.2, transitionIn: 'impact_bw', transitionDuration: 0.09, shake: 0.92, brightnessLift: 0.11 }),
      makeClip(bee, 'Fiery Impact', 47.9, 48.55, { speed: 1.2, transitionIn: 'glitch', transitionDuration: 0.12, shake: 0.95 }),
      makeClip(bee, 'Sword Sparks', 12.1, 12.75, { speed: 1.2, transitionIn: 'spin_whip', transitionDuration: 0.12, shake: 0.86 }),
      makeClip(bee, 'Blood Mangekyou', 56.0, 56.9, { speed: 0.9, transitionIn: 'invert_hit', transitionDuration: 0.08, shake: 0.92 }),
      makeClip(itachi, 'Blade Reflection', 6.1, 6.72, { speed: 1.15, transitionIn: 'whip_left', transitionDuration: 0.12, cutInZoom: 1.26, shake: 0.82, brightnessLift: 0.1 }),
      makeClip(bee, 'Red Chakra', 31.8, 32.45, { speed: 1.2, transitionIn: 'diag_wipe', transitionDuration: 0.12, shake: 0.88, brightnessLift: 0.06 }),
      makeClip(bee, 'Fire Sweep', 44.3, 45.2, { speed: 1.0, transitionIn: 'spin_whip', transitionDuration: 0.12, shake: 0.88 }),
      makeClip(rage, 'Cave Explosion', 17.6, 18.7, { speed: 1.0, transitionIn: 'exposure_flash', transitionDuration: 0.1, shake: 1.0 }),
      makeClip(bee, 'Amaterasu Sky', 67.8, 68.9, { speed: 0.95, transitionIn: 'zoom_punch', transitionDuration: 0.14, shake: 0.9 }),
      makeClip(itachi, 'Outro Credits', 29.8, 31.9, { speed: 1, transitionIn: 'fade', transitionDuration: 0.35, blackCard: true, shake: 0 }),
    ].filter((c): c is ClipItem => Boolean(c));

    const texts: TextOverlay[] = [
      { id: 'er0', clipIndex: 0, text: 'ALL IN', subtext: 'NO TURNING BACK', style: 'hero_title', anim: 'slide_up', tone: 'cyan', positionY: 0.78, delayIn: 0.06, tailPad: 0.06 },
      { id: 'er1', clipIndex: 3, text: 'UCHIHA', style: 'quote_title', anim: 'fade', tone: 'white', positionY: 0.5, delayIn: 0.02, tailPad: 0.02 },
      { id: 'er2', clipIndex: 4, text: 'EYES', style: 'echo_serif', anim: 'pop', tone: 'cyan', positionY: 0.5, delayIn: 0.04, tailPad: 0.04 },
      { id: 'er3', clipIndex: 8, text: 'CURSED', style: 'echo_serif', anim: 'pop', tone: 'crimson', positionY: 0.5, delayIn: 0.04, tailPad: 0.04 },
      { id: 'er4', clipIndex: 12, text: 'CHIDORI', style: 'chrome_impact', anim: 'pop', tone: 'cyan', positionY: 0.78, delayIn: 0.05, tailPad: 0.05 },
      { id: 'er5', clipIndex: 13, text: 'AMATERASU', style: 'chrome_impact', anim: 'slide_up', tone: 'crimson', positionY: 0.24, delayIn: 0.06, tailPad: 0.05 },
      { id: 'er6', clipIndex: clips.length - 1, text: 'XADER', subtext: '@tiktok · @instagram · @youtube', style: 'outro_card', anim: 'fade', tone: 'white', avatarUrl: DEFAULT_AVATAR_URL, positionY: 0.5, delayIn: 0.06, tailPad: 0 },
    ];

    return {
      name: 'Uchiha — Edgerunners Impact',
      clips,
      texts,
      audio: { mediaId: audio?.id || null, startOffset: AUDIO_DROP_OFFSET, volume: 1, fadeIn: 0.05, fadeOut: 0.8, muted: false },
      grade: { brightness: 0.04, contrast: 1.14, saturation: 1.28, gamma: 1.07, sharpness: 0.46, vignette: 0.14 },
      creatorName: 'XADER',
      socialHandles: '@tiktok · @instagram · @youtube',
      avatarUrl: DEFAULT_AVATAR_URL,
    };
  }

  // DEFAULT: BIG THREE PRO (112.0 BPM drop-locked to 18.85s!)
  // Real velocity ramps (0.65x slow build -> 1.25x snap!), macro eye cut-ins (1.38-1.48x),
  // B&W manga impact frame, exposure blooms, zoom punch, spin whip & animated chrome/serif typography!
  const clips = [
    // Opening slow-mo hook -> beat 0..2 (1.07s)
    makeClip(bee, 'Sharingan Slow', 39.2, 39.9, { speed: 0.65, transitionIn: 'cut', shake: 0.22 }), // 1.07s (2 beats)
    // Macro eye cut-in #1 -> beat 2..3 (0.54s)
    makeClip(itachi, 'Genjutsu Eye', 29.8, 30.34, { speed: 1.0, transitionIn: 'exposure_flash', transitionDuration: 0.09, cutInZoom: 1.38, shake: 0.52, brightnessLift: 0.12 }), // 0.54s
    // Macro eye cut-in #2 -> beat 3..4 (0.54s)
    makeClip(itachi, 'Sharingan Macro', 38.6, 39.14, { speed: 1.0, transitionIn: 'cut', cutInZoom: 1.48, shake: 0.55, brightnessLift: 0.11 }), // 0.54s
    // Pre-drop pure black quoted title card breather! -> beat 4..5 (0.54s right over RMS 256 silence!)
    makeClip(itachi, 'Title Card', 29.8, 30.34, { speed: 1.0, transitionIn: 'cut', blackCard: true, shake: 0 }), // 0.54s

    // === 2.68s (BEAT 5): MASSIVE 808 BASS DROP! ===
    makeClip(bee, 'Mangekyou Drop', 51.4, 52.47, { speed: 1.0, transitionIn: 'zoom_punch', transitionDuration: 0.1, shake: 0.96 }), // 1.07s (2 beats)
    // Half-beat impact volley! (4 beats = 2.14s)
    makeClip(rage, 'Rage Cut-In', 5.9, 6.44, { speed: 1.0, transitionIn: 'impact_bw', transitionDuration: 0.08, cutInZoom: 1.28, shake: 0.88, brightnessLift: 0.08 }), // 0.54s
    makeClip(bee, 'Sword Sparks', 12.1, 12.77, { speed: 1.25, transitionIn: 'whip_left', transitionDuration: 0.1, shake: 0.8 }), // 0.54s
    makeClip(bee, 'Sparks Macro', 16.0, 16.67, { speed: 1.25, transitionIn: 'invert_hit', transitionDuration: 0.08, cutInZoom: 1.32, shake: 0.84 }), // 0.54s
    makeClip(bee, 'Sharingan Flash', 39.8, 40.34, { speed: 1.0, transitionIn: 'exposure_flash', transitionDuration: 0.08, cutInZoom: 1.46, shake: 0.82 }), // 0.54s

    // Hero clash phrase + spin whip
    makeClip(bee, 'Red Chakra Rush', 31.8, 32.8, { speed: 0.93, transitionIn: 'spin_whip', transitionDuration: 0.12, shake: 0.9, brightnessLift: 0.07 }), // 1.07s (2 beats)
    makeClip(itachi, 'Blade Glint', 6.1, 6.64, { speed: 1.0, transitionIn: 'slice_h', transitionDuration: 0.1, cutInZoom: 1.34, shake: 0.78, brightnessLift: 0.1 }), // 0.54s
    makeClip(bee, 'Fire Sweep', 44.3, 44.97, { speed: 1.25, transitionIn: 'whip_right', transitionDuration: 0.1, shake: 0.85 }), // 0.54s
    makeClip(bee, 'Blood Mangekyou', 56.0, 56.95, { speed: 0.89, transitionIn: 'exposure_flash', transitionDuration: 0.09, shake: 0.9 }), // 1.07s (2 beats)

    // Climax barrage -> hero sky finisher!
    makeClip(bee, 'Fiery Impact', 47.9, 48.57, { speed: 1.25, transitionIn: 'zoom_punch', transitionDuration: 0.1, shake: 0.96 }), // 0.54s
    makeClip(itachi, 'Chidori Strike', 21.0, 21.67, { speed: 1.25, transitionIn: 'glitch', transitionDuration: 0.1, shake: 0.92, brightnessLift: 0.11 }), // 0.54s
    makeClip(rage, 'Cave Explosion', 17.6, 18.67, { speed: 1.0, transitionIn: 'impact_bw', transitionDuration: 0.09, shake: 1.0 }), // 1.07s (2 beats)
    makeClip(bee, 'Amaterasu Sky', 67.8, 68.87, { speed: 0.88, transitionIn: 'circle_open', transitionDuration: 0.16, shake: 0.86 }), // ~1.22s hero hold

    // Clean XADER outro card
    makeClip(itachi, 'Outro Credits', 29.8, 32.0, { speed: 1, transitionIn: 'fade', transitionDuration: 0.36, blackCard: true, shake: 0 }),
  ].filter((c): c is ClipItem => Boolean(c));

  const texts: TextOverlay[] = [
    { id: 'bt0', clipIndex: 0, text: 'UCHIHA', subtext: 'THE CLAN OF SHADOW', style: 'hero_title', anim: 'slide_up', tone: 'crimson', positionY: 0.78, delayIn: 0.06, tailPad: 0.08 },
    { id: 'bt1', clipIndex: 3, text: 'UCHIHA ITACHI', style: 'quote_title', anim: 'fade', tone: 'white', positionY: 0.5, delayIn: 0.02, tailPad: 0.02 },
    { id: 'bt2', clipIndex: 4, text: 'LOOK', style: 'echo_serif', anim: 'pop', tone: 'crimson', positionY: 0.5, delayIn: 0.04, tailPad: 0.04 },
    { id: 'bt3', clipIndex: 9, text: 'NO MERCY\nLEFT IN HIM', accentWord: 'MERCY', style: 'stacked_dialogue', anim: 'slide_up', tone: 'gold', positionY: 0.79, delayIn: 0.06, tailPad: 0.06 },
    { id: 'bt4', clipIndex: 12, text: 'HIM', style: 'echo_serif', anim: 'pop', tone: 'white', positionY: 0.5, delayIn: 0.04, tailPad: 0.04 },
    { id: 'bt5', clipIndex: 15, text: 'CHIDORI', style: 'chrome_impact', anim: 'pop', tone: 'cyan', positionY: 0.78, delayIn: 0.04, tailPad: 0.05 },
    { id: 'bt6', clipIndex: 16, text: 'AMATERASU', style: 'chrome_impact', anim: 'slide_up', tone: 'crimson', positionY: 0.24, delayIn: 0.06, tailPad: 0.06 },
    { id: 'bt7', clipIndex: clips.length - 1, text: 'XADER', subtext: '@tiktok · @instagram · @youtube', style: 'outro_card', anim: 'fade', tone: 'white', avatarUrl: DEFAULT_AVATAR_URL, positionY: 0.5, delayIn: 0.06, tailPad: 0 },
  ];

  // Ensure BEAT is used for reference clarity
  void BEAT;

  return {
    name: 'Uchiha — Big Three Pro',
    clips,
    texts,
    audio: {
      mediaId: audio ? audio.id : null,
      startOffset: AUDIO_DROP_OFFSET,
      volume: 1.0,
      fadeIn: 0.05,
      fadeOut: 0.85,
      muted: false,
    },
    grade: { ...DEFAULT_GRADE },
    creatorName: 'XADER',
    socialHandles: '@tiktok · @instagram · @youtube',
    avatarUrl: DEFAULT_AVATAR_URL,
  };
}

export function buildDefaultProject(media: MediaAsset[]): ProjectData {
  return buildProjectForStyle(media, 'big_three');
}
