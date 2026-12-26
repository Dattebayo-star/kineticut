import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Film,
  GitBranch,
  Loader2,
  Music,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import {
  CURVE_LABELS,
  NODE_LABELS,
  TEXT_STYLE_LABELS,
  TRANSITION_LABELS,
  computeTimelineTimings,
  type ClipItem,
  type CutoutMode,
  type EffectNode,
  type EffectNodeKind,
  type KeyframeCurve,
  type MediaAsset,
  type ProjectData,
  type RenderStatus,
  type StylePresetId,
  type TextAnim,
  type TextOverlay,
  type TextStyle,
  type TextTone,
  type TransitionKind,
} from './types';
import { DEFAULT_AVATAR_URL, DEFAULT_GRADE, STYLE_PRESETS, buildDefaultProject, buildProjectForStyle } from './data/defaultProject';
import { renderTextOverlayPng } from './utils/textRenderer';

const STORAGE_KEY = 'kineticut_v5_project';

type InspectorTab = 'clips' | 'nodes' | 'text' | 'audio' | 'grade' | 'media';

function fmtSec(s: number): string {
  const safe = Math.max(0, s);
  const mins = Math.floor(safe / 60);
  const secs = (safe % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${secs}`;
}

async function downloadViaBlob(url: string, filename: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
}

export default function App() {
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<InspectorTab>('clips');
  const [selectedClipIdx, setSelectedClipIdx] = useState(0);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [activeStyle, setActiveStyle] = useState<StylePresetId>('big_three');

  const [renderState, setRenderState] = useState<RenderStatus | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRes, setExportRes] = useState<'720p' | '1080p' | '4k'>('1080p');
  const [exportFps, setExportFps] = useState<30 | 60>(30);
  const [isExporting, setIsExporting] = useState(false);
  const [exportJob, setExportJob] = useState<RenderStatus | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [selectedVideoIds, setSelectedVideoIds] = useState<string[]>([]);
  const [customLyrics, setCustomLyrics] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pollRef = useRef<number | null>(null);
  const autoRenderedRef = useRef(false);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 3800);
  }, []);

  const { items: timings, totalDuration } = useMemo(
    () => (project ? computeTimelineTimings(project.clips) : { items: [], totalDuration: 0 }),
    [project]
  );

  // Persist project
  useEffect(() => {
    if (!project) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch {
      // ignore storage quota errors
    }
  }, [project]);

  // Load media & restore or create fresh default project
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/media');
        if (!res.ok) throw new Error('Failed to load media library');
        const data = (await res.json()) as { media: MediaAsset[] };
        if (cancelled) return;
        setMedia(data.media);

        const validIds = new Set(data.media.map((m) => m.id));
        let restored: ProjectData | null = null;
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as ProjectData;
            const validClips = (parsed.clips || []).filter((c) => validIds.has(c.mediaId));
            if (validClips.length > 0) {
              restored = {
                ...parsed,
                clips: validClips,
                avatarUrl: parsed.avatarUrl || DEFAULT_AVATAR_URL,
                audio: {
                  ...parsed.audio,
                  mediaId:
                    parsed.audio?.mediaId && validIds.has(parsed.audio.mediaId)
                      ? parsed.audio.mediaId
                      : data.media.find((m) => m.type === 'audio')?.id || null,
                },
              };
            }
          }
        } catch {
          restored = null;
        }

        const initial = restored || buildDefaultProject(data.media);
        setProject(initial);
        if (initial.texts[0]) setSelectedTextId(initial.texts[0].id);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Failed to load studio');
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
      if (pollRef.current) window.clearTimeout(pollRef.current);
    };
  }, [showNotice]);

  // Core FFmpeg real render helper (shared by Preview Render and Final Export)
  const startRender = useCallback(
    async (
      proj: ProjectData,
      resolution: '720p' | '1080p' | '4k',
      fps: 30 | 60,
      onProgress: (st: RenderStatus) => void
    ): Promise<RenderStatus> => {
      const dims =
        resolution === '4k'
          ? { w: 1920, h: 1080 } // crisp PNG plate scaled cleanly in FFmpeg
          : resolution === '1080p'
          ? { w: 1920, h: 1080 }
          : { w: 1280, h: 720 };

      const { items: tItems, totalDuration: dur } = computeTimelineTimings(proj.clips);

      const overlays = await Promise.all(
        proj.texts.map(async (ov) => {
          const anchor = tItems[Math.min(tItems.length - 1, Math.max(0, ov.clipIndex))];
          if (!anchor) return null;
          const startTime = Math.max(0, anchor.start + (ov.delayIn || 0));
          const endTime = Math.min(dur, Math.max(startTime + 0.28, anchor.end - (ov.tailPad || 0)));
          const pngDataUrl = await renderTextOverlayPng(ov, dims.w, dims.h, proj.avatarUrl || DEFAULT_AVATAR_URL);
          return {
            id: ov.id,
            pngDataUrl,
            startTime,
            endTime,
            anim: ov.anim || 'slide_up',
            fadeIn: ov.style === 'echo_serif' ? 0.06 : 0.11,
            fadeOut: ov.style === 'echo_serif' ? 0.08 : 0.14,
          };
        })
      );

      const res = await fetch('/api/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clips: proj.clips,
          overlays: overlays.filter(Boolean),
          audio: proj.audio,
          grade: proj.grade,
          resolution,
          fps,
          projectName: proj.name,
        }),
      });
      const started = await res.json();
      if (!res.ok) throw new Error(started.error || 'Failed to start render');

      const jobId = started.jobId as string;
      return new Promise<RenderStatus>((resolve, reject) => {
        const poll = async () => {
          try {
            const sr = await fetch(`/api/render/${jobId}`);
            const st = (await sr.json()) as RenderStatus;
            onProgress(st);
            if (st.status === 'done') {
              resolve(st);
            } else if (st.status === 'error') {
              reject(new Error(st.error || 'Render failed'));
            } else {
              pollRef.current = window.setTimeout(poll, 450);
            }
          } catch (e) {
            reject(e);
          }
        };
        poll();
      });
    },
    []
  );

  const handleRenderPreview = useCallback(
    async (projOverride?: ProjectData) => {
      const target = projOverride || project;
      if (!target || target.clips.length === 0 || isRendering) return;
      setIsRendering(true);
      setDirty(false);
      setRenderState({
        id: 'pending',
        status: 'running',
        progress: 2,
        stage: 'Preparing text plates...',
        duration: totalDuration,
        width: 1280,
        height: 720,
        fps: 30,
      });
      try {
        const done = await startRender(target, '720p', 30, (st) => setRenderState(st));
        setRenderState(done);
        showNotice('Edit rendered — playing real MP4');
      } catch (err) {
        setRenderState(null);
        showNotice(err instanceof Error ? err.message : 'Render failed');
      } finally {
        setIsRendering(false);
      }
    },
    [project, isRendering, startRender, totalDuration, showNotice]
  );

  // Auto-render the fresh default project once on open so user immediately sees real edited MP4
  useEffect(() => {
    if (!project || autoRenderedRef.current) return;
    autoRenderedRef.current = true;
    handleRenderPreview(project);
  }, [project, handleRenderPreview]);

  const handleExport = async () => {
    if (!project || isExporting) return;
    setIsExporting(true);
    setExportJob({
      id: 'exp',
      status: 'running',
      progress: 2,
      stage: `Rendering ${exportRes} ${exportFps}fps...`,
      duration: totalDuration,
      width: exportRes === '4k' ? 3840 : exportRes === '1080p' ? 1920 : 1280,
      height: exportRes === '4k' ? 2160 : exportRes === '1080p' ? 1080 : 720,
      fps: exportFps,
    });
    try {
      const done = await startRender(project, exportRes, exportFps, (st) => setExportJob(st));
      setExportJob(done);
      showNotice(`Export ready (${exportRes} ${exportFps}fps)`);
    } catch (err) {
      setExportJob(null);
      showNotice(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownload = async (url?: string, filename?: string) => {
    if (!url || !filename) return;
    setDownloading(true);
    try {
      await downloadViaBlob(url, filename);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  };

  const updateProject = (fn: (p: ProjectData) => ProjectData) => {
    setProject((prev) => (prev ? fn(prev) : prev));
    setDirty(true);
  };

  const updateClip = (idx: number, patch: Partial<ClipItem>) => {
    updateProject((p) => ({
      ...p,
      clips: p.clips.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }));
  };

  const moveClip = (idx: number, dir: -1 | 1) => {
    updateProject((p) => {
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= p.clips.length) return p;
      const arr = [...p.clips];
      const [item] = arr.splice(idx, 1);
      arr.splice(nextIdx, 0, item);
      return { ...p, clips: arr };
    });
    setSelectedClipIdx((cur) => Math.max(0, Math.min((project?.clips.length || 1) - 1, cur + dir)));
  };

  const duplicateClip = (idx: number) => {
    updateProject((p) => {
      const c = p.clips[idx];
      if (!c) return p;
      const copy: ClipItem = { ...c, id: `clip_${Date.now()}` };
      const arr = [...p.clips];
      arr.splice(idx + 1, 0, copy);
      return { ...p, clips: arr };
    });
  };

  const deleteClip = (idx: number) => {
    updateProject((p) => {
      if (p.clips.length <= 1) return p;
      return { ...p, clips: p.clips.filter((_, i) => i !== idx) };
    });
    setSelectedClipIdx((cur) => Math.max(0, cur - 1));
  };

  const addClipFromMedia = (m: MediaAsset) => {
    if (m.type !== 'video') return;
    const newClip: ClipItem = {
      id: `clip_${Date.now()}`,
      mediaId: m.id,
      label: m.displayName.slice(0, 18),
      sourceStart: 0,
      sourceEnd: Math.min(m.duration || 3, 1.5),
      speed: 1,
      transitionIn: 'cut',
      transitionDuration: 0.14,
      shake: 0.5,
      brightnessLift: 0,
      muted: true,
      volume: 0.9,
    };
    updateProject((p) => ({ ...p, clips: [...p.clips, newClip] }));
    setSelectedClipIdx(project?.clips.length || 0);
    setTab('clips');
    showNotice(`Added "${newClip.label}" to timeline`);
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/upload', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        const asset = data.media as MediaAsset;
        setMedia((prev) => [...prev, asset]);
        if (asset.type === 'image') {
          updateProject((p) => ({
            ...p,
            avatarUrl: asset.url,
            texts: p.texts.map((t) => (t.style === 'outro_card' ? { ...t, avatarUrl: asset.url } : t)),
          }));
          showNotice('Updated outro avatar image');
        } else if (asset.type === 'audio') {
          updateProject((p) => ({ ...p, audio: { ...p.audio, mediaId: asset.id, startOffset: 0 } }));
          showNotice(`Loaded audio "${asset.displayName}"`);
        } else {
          setSelectedVideoIds((prev) => [...prev, asset.id]);
          showNotice(`Uploaded "${asset.displayName}"`);
        }
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleAutoEdit = async (styleOverride?: StylePresetId) => {
    if (isAnalyzing || isRendering) return;
    const style = styleOverride || activeStyle;
    const availVideos = media.filter((m) => m.type === 'video' && !m.name.startsWith('20261226-'));
    const chosenIds =
      selectedVideoIds.length > 0
        ? selectedVideoIds.filter((id) => availVideos.some((v) => v.id === id))
        : availVideos.map((v) => v.id);

    if (chosenIds.length === 0) {
      showNotice('Upload at least one video first');
      setTab('media');
      return;
    }

    setIsAnalyzing(true);
    if (styleOverride) setActiveStyle(styleOverride);
    showNotice('Analyzing scenes, brightness, beats & drop...');
    try {
      const res = await fetch('/api/auto-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoIds: chosenIds,
          audioId: project?.audio.mediaId || null,
          style,
          targetDuration: 12.5,
          customLyrics,
          creatorName: project?.creatorName || 'XADER',
          socialHandles: project?.socialHandles || '@tiktok · @instagram · @youtube',
          avatarUrl: project?.avatarUrl || DEFAULT_AVATAR_URL,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Auto-edit failed');
      const next = data.project as ProjectData;
      setProject(next);
      setSelectedClipIdx(0);
      setSelectedTextId(next.texts[0]?.id || null);
      setDirty(false);
      if (next.analysis) {
        const a = next.analysis;
        showNotice(
          `Analyzed ${a.videosAnalyzed} video(s) · ${a.shotsDetected} shots · ${a.bpm} BPM · Drop ${a.dropOffset}s`
        );
      }
      setIsAnalyzing(false);
      await handleRenderPreview(next);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Auto-edit failed');
      setIsAnalyzing(false);
    }
  };

  const handleSwitchStyle = (styleId: StylePresetId) => {
    setActiveStyle(styleId);
    const next = buildProjectForStyle(media, styleId);
    setProject(next);
    setSelectedClipIdx(0);
    setSelectedTextId(next.texts[0]?.id || null);
    setDirty(false);
    handleRenderPreview(next);
  };

  const handleReset = () => {
    localStorage.removeItem(STORAGE_KEY);
    handleSwitchStyle('big_three');
  };

  const jumpToTime = (sec: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = Math.max(0, sec);
    }
  };

  if (booting || !project) {
    return (
      <div className="h-screen w-screen bg-[#0D0D10] text-[#F4F4F6] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-[#E53935]" />
        <span className="text-sm text-[#A1A1AA]">Loading KinetiCut...</span>
      </div>
    );
  }

  const selectedClip = project.clips[selectedClipIdx] || project.clips[0];
  const selectedClipMedia = media.find((m) => m.id === selectedClip?.mediaId);
  const selectedText = project.texts.find((t) => t.id === selectedTextId) || project.texts[0] || null;
  const audioAssets = media.filter((m) => m.type === 'audio');
  const videoAssets = media.filter((m) => m.type === 'video' && !m.name.startsWith('20261226-'));

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0D0D10] text-[#F4F4F6]">
      {/* Clean Top Bar */}
      <header className="h-12 shrink-0 px-4 flex items-center justify-between gap-3 bg-[#131317] border-b border-[#24242C]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 rounded bg-[#E53935] flex items-center justify-center shrink-0">
            <Film className="w-4 h-4 text-white" />
          </div>
          <span className="font-semibold text-[15px] tracking-tight whitespace-nowrap">KinetiCut</span>
          <span className="text-[#3F3F4B]">/</span>
          <input
            value={project.name}
            onChange={(e) => updateProject((p) => ({ ...p, name: e.target.value }))}
            className="bg-transparent text-[13px] text-[#D4D4D8] focus:text-white focus:outline-none w-40 truncate"
          />
          {dirty && !isRendering && (
            <span className="text-[11px] font-medium text-amber-400 whitespace-nowrap">
              Unsaved changes — click Render
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center bg-[#0F0F14] border border-[#262630] rounded p-0.5 mr-1">
            {STYLE_PRESETS.map((sp) => (
              <button
                key={sp.id}
                type="button"
                title={sp.summary}
                disabled={isRendering}
                onClick={() => handleSwitchStyle(sp.id)}
                className={`h-7 px-2.5 text-[11px] font-medium rounded-sm whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 ${
                  activeStyle === sp.id
                    ? 'bg-[#282834] text-white'
                    : 'text-[#8C8C9A] hover:text-white'
                }`}
              >
                {sp.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={isAnalyzing || isRendering}
            onClick={() => handleAutoEdit()}
            title="Analyze uploaded videos & audio and auto-generate the complete beat-locked edit"
            className="h-8 px-3 text-[12px] font-semibold bg-[#E53935] hover:bg-[#F04B47] text-white rounded flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
            {isAnalyzing ? 'Analyzing...' : 'Auto-Edit'}
          </button>

          <button
            type="button"
            onClick={handleReset}
            title="Reset to fresh starter edit"
            className="h-8 px-2.5 text-[12px] text-[#A1A1AA] hover:text-white hover:bg-[#1F1F27] rounded flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <button
            type="button"
            disabled={isRendering}
            onClick={() => handleRenderPreview()}
            className={`h-8 px-3.5 text-[12px] font-semibold rounded flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
              dirty ? 'bg-[#E53935] hover:bg-[#F04B47] text-white' : 'bg-[#23232D] hover:bg-[#2F2F3B] text-[#F4F4F6]'
            }`}
          >
            {isRendering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            {isRendering ? `Rendering ${renderState?.progress || 0}%` : 'Render Edit'}
          </button>

          <button
            type="button"
            onClick={() => {
              setExportJob(null);
              setExportOpen(true);
            }}
            className="h-8 px-3.5 text-[12px] font-semibold bg-[#F4F4F6] hover:bg-white text-[#0D0D10] rounded flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 min-h-0 flex overflow-hidden">
        {/* Big Clean Native MP4 Preview Stage (Preview == Export!) */}
        <section className="flex-1 min-w-0 bg-black flex items-center justify-center relative overflow-hidden">
          {renderState?.videoUrl ? (
            <video
              key={renderState.videoUrl}
              ref={videoRef}
              src={renderState.videoUrl}
              controls
              playsInline
              preload="auto"
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <div className="flex flex-col items-center gap-3 text-center px-6">
              <Loader2 className="w-7 h-7 animate-spin text-[#E53935]" />
              <div className="text-[14px] font-medium text-[#F4F4F6]">
                {renderState?.stage || 'Rendering your edit...'}
              </div>
              <div className="w-64 h-1.5 bg-[#22222A] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#E53935] transition-all duration-200"
                  style={{ width: `${renderState?.progress || 8}%` }}
                />
              </div>
              <div className="text-[12px] text-[#71717A]">
                Real FFmpeg render — smooth playback, exact audio sync, crisp export
              </div>
            </div>
          )}

          {isRendering && renderState?.videoUrl && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded bg-black/85 border border-[#2C2C36] text-[12px] flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E53935]" />
              <span>Re-rendering edit... {renderState.progress}%</span>
            </div>
          )}

          {notice && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded bg-[#18181F]/95 border border-[#2E2E38] text-[12px] text-[#F4F4F6] shadow-lg pointer-events-none">
              {notice}
            </div>
          )}
        </section>

        {/* Compact Clean Right Inspector */}
        <aside className="w-[300px] shrink-0 bg-[#131317] border-l border-[#24242C] flex flex-col min-h-0">
          <div className="shrink-0 grid grid-cols-6 border-b border-[#24242C] bg-[#101014]">
            {([
              ['clips', 'Clips', Film],
              ['nodes', 'Nodes', GitBranch],
              ['text', 'Text', Type],
              ['audio', 'Audio', Music],
              ['grade', 'Grade', SlidersHorizontal],
              ['media', 'Media', Upload],
            ] as const).map(([id, label, Icon]) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`py-2.5 flex flex-col items-center gap-1 text-[10px] font-medium cursor-pointer relative transition-colors ${
                    active ? 'text-white bg-[#17171D]' : 'text-[#7C7C88] hover:text-[#D4D4D8]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                  {active && <span className="absolute left-1 right-1 bottom-0 h-[2px] bg-[#E53935]" />}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-[12px]">
            {/* CLIPS TAB */}
            {tab === 'clips' && selectedClip && (
              <>
                <div className="flex items-center justify-between">
                  <div className="min-w-0">
                    <div className="text-[11px] uppercase tracking-wider text-[#71717A]">
                      Clip #{selectedClipIdx + 1} of {project.clips.length}
                    </div>
                    <input
                      value={selectedClip.label}
                      onChange={(e) => updateClip(selectedClipIdx, { label: e.target.value })}
                      className="mt-0.5 w-full bg-transparent font-semibold text-[14px] text-white focus:outline-none border-b border-transparent focus:border-[#E53935]"
                    />
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveClip(selectedClipIdx, -1)}
                      className="p-1 text-[#A1A1AA] hover:text-white hover:bg-[#22222B] rounded cursor-pointer"
                      title="Move earlier"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveClip(selectedClipIdx, 1)}
                      className="p-1 text-[#A1A1AA] hover:text-white hover:bg-[#22222B] rounded cursor-pointer"
                      title="Move later"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateClip(selectedClipIdx)}
                      className="p-1 text-[#A1A1AA] hover:text-white hover:bg-[#22222B] rounded cursor-pointer"
                      title="Duplicate clip"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteClip(selectedClipIdx)}
                      className="p-1 text-[#A1A1AA] hover:text-[#E53935] hover:bg-[#22222B] rounded cursor-pointer"
                      title="Delete clip"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {selectedClipMedia && (
                  <div className="text-[11px] text-[#71717A] truncate">
                    Source: {selectedClipMedia.displayName} ({fmtSec(selectedClipMedia.duration)})
                  </div>
                )}

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Transition In</span>
                  </div>
                  <select
                    value={selectedClip.transitionIn}
                    onChange={(e) => updateClip(selectedClipIdx, { transitionIn: e.target.value as TransitionKind })}
                    className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white focus:outline-none focus:border-[#E53935]"
                  >
                    {(Object.keys(TRANSITION_LABELS) as TransitionKind[]).map((k) => (
                      <option key={k} value={k}>
                        {TRANSITION_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[#A1A1AA]">In (sec)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={Math.max(0, (selectedClipMedia?.duration || 30) - 0.3)}
                      value={selectedClip.sourceStart}
                      onChange={(e) => updateClip(selectedClipIdx, { sourceStart: Math.max(0, Number(e.target.value)) })}
                      className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white font-mono text-[11.5px]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#A1A1AA]">Out (sec)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={selectedClip.sourceStart + 0.3}
                      max={selectedClipMedia?.duration || 30}
                      value={selectedClip.sourceEnd}
                      onChange={(e) =>
                        updateClip(selectedClipIdx, {
                          sourceEnd: Math.max(selectedClip.sourceStart + 0.3, Number(e.target.value)),
                        })
                      }
                      className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white font-mono text-[11.5px]"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Speed</span>
                    <span className="font-mono text-white">{selectedClip.speed.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={selectedClip.speed}
                    onChange={(e) => updateClip(selectedClipIdx, { speed: Number(e.target.value) })}
                    className="studio-slider"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Transition Duration</span>
                    <span className="font-mono text-white">{selectedClip.transitionDuration.toFixed(2)}s</span>
                  </div>
                  <input
                    type="range"
                    min={0.08}
                    max={0.4}
                    step={0.02}
                    value={selectedClip.transitionDuration}
                    onChange={(e) => updateClip(selectedClipIdx, { transitionDuration: Number(e.target.value) })}
                    className="studio-slider"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Impact Shake</span>
                    <span className="font-mono text-white">{Math.round(selectedClip.shake * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedClip.shake}
                    onChange={(e) => updateClip(selectedClipIdx, { shake: Number(e.target.value) })}
                    className="studio-slider"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Cut-In Zoom</span>
                    <span className="font-mono text-white">{(selectedClip.cutInZoom ?? 1).toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={1.6}
                    step={0.02}
                    value={selectedClip.cutInZoom ?? 1}
                    onChange={(e) => updateClip(selectedClipIdx, { cutInZoom: Number(e.target.value) })}
                    className="studio-slider"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Brightness Lift</span>
                    <span className="font-mono text-white">+{Math.round(selectedClip.brightnessLift * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.25}
                    step={0.01}
                    value={selectedClip.brightnessLift}
                    onChange={(e) => updateClip(selectedClipIdx, { brightnessLift: Number(e.target.value) })}
                    className="studio-slider"
                  />
                </label>

                <div className="flex items-center justify-between pt-2 border-t border-[#24242C]">
                  <span className="text-[#A1A1AA]">Clip Audio</span>
                  <button
                    type="button"
                    onClick={() => updateClip(selectedClipIdx, { muted: !selectedClip.muted })}
                    className={`h-7 px-2.5 rounded flex items-center gap-1.5 text-[11px] font-medium cursor-pointer ${
                      selectedClip.muted !== false ? 'bg-[#22222B] text-[#A1A1AA]' : 'bg-[#E53935]/20 text-[#FF8A80]'
                    }`}
                  >
                    {selectedClip.muted !== false ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    {selectedClip.muted !== false ? 'Muted' : 'Unmuted'}
                  </button>
                </div>

                <label className="flex items-center justify-between pt-1">
                  <span className="text-[#A1A1AA]">Black Card (Outro)</span>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedClip.blackCard)}
                    onChange={(e) => updateClip(selectedClipIdx, { blackCard: e.target.checked })}
                    className="accent-[#E53935] cursor-pointer"
                  />
                </label>
              </>
            )}

            {/* NODES, KEYFRAMES & CUT-OUTS TAB */}
            {tab === 'nodes' && selectedClip && (() => {
              const kf = selectedClip.keyframes || { scaleStart: 1.18, scaleEnd: 1.0, curve: 'ease_out_exp' as KeyframeCurve };
              const nodes: EffectNode[] = selectedClip.nodes || [];
              const samplePts = Array.from({ length: 21 }, (_, idx) => {
                const u = idx / 20;
                const d = Math.max(0.25, selectedClip.sourceEnd - selectedClip.sourceStart);
                const t = u * d;
                let v = 0;
                if (kf.curve === 'snap_linear') v = u;
                else if (kf.curve === 'ease_in_out') v = 0.5 - 0.5 * Math.cos(Math.PI * u);
                else if (kf.curve === 'bounce') v = 1 - Math.exp(-8 * t) * Math.cos(22 * t);
                else v = 1 - Math.exp(-9.5 * t);
                const y = 44 - Math.max(-0.15, Math.min(1.15, v)) * 32;
                return `${(8 + u * 236).toFixed(1)},${y.toFixed(1)}`;
              }).join(' ');

              const updateKf = (patch: Partial<NonNullable<ClipItem['keyframes']>>) =>
                updateClip(selectedClipIdx, { keyframes: { ...kf, ...patch } });

              const toggleNode = (id: string) =>
                updateClip(selectedClipIdx, {
                  nodes: nodes.map((n) => (n.id === id ? { ...n, enabled: !n.enabled } : n)),
                });

              const setNodeStrength = (id: string, strength: number) =>
                updateClip(selectedClipIdx, {
                  nodes: nodes.map((n) => (n.id === id ? { ...n, strength } : n)),
                });

              const removeNode = (id: string) =>
                updateClip(selectedClipIdx, {
                  nodes: nodes.filter((n) => n.id !== id),
                });

              const addNode = (kind: EffectNodeKind) => {
                if (nodes.some((n) => n.kind === kind)) return;
                updateClip(selectedClipIdx, {
                  nodes: [...nodes, { id: `n_${Date.now()}_${kind}`, kind, enabled: true, strength: 0.8 }],
                });
              };

              return (
                <>
                  <div className="space-y-2">
                    <div className="text-[11px] uppercase tracking-wider text-[#71717A]">
                      Keyframe Graph · Clip #{selectedClipIdx + 1}
                    </div>
                    <div className="bg-[#0E0E13] border border-[#24242F] rounded p-2">
                      <svg viewBox="0 0 252 54" className="w-full h-[54px] block">
                        <line x1="8" y1="44" x2="244" y2="44" stroke="#242430" strokeWidth="1" />
                        <line x1="8" y1="12" x2="244" y2="12" stroke="#242430" strokeDasharray="3 3" strokeWidth="1" />
                        <polyline fill="none" stroke="#E53935" strokeWidth="2.2" points={samplePts} />
                        <circle cx="8" cy="44" r="3.5" fill="#F4F4F6" />
                        <circle cx="244" cy="12" r="3.5" fill="#E53935" />
                      </svg>
                    </div>
                    <select
                      value={kf.curve}
                      onChange={(e) => updateKf({ curve: e.target.value as KeyframeCurve })}
                      className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white"
                    >
                      {(Object.keys(CURVE_LABELS) as KeyframeCurve[]).map((c) => (
                        <option key={c} value={c}>{CURVE_LABELS[c]}</option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <div className="flex justify-between text-[#A1A1AA]">
                          <span>Scale In</span>
                          <span className="font-mono text-white">{kf.scaleStart.toFixed(2)}×</span>
                        </div>
                        <input
                          type="range" min={1} max={1.5} step={0.02}
                          value={kf.scaleStart}
                          onChange={(e) => updateKf({ scaleStart: Number(e.target.value) })}
                          className="studio-slider"
                        />
                      </label>
                      <label className="block space-y-1">
                        <div className="flex justify-between text-[#A1A1AA]">
                          <span>Scale Out</span>
                          <span className="font-mono text-white">{kf.scaleEnd.toFixed(2)}×</span>
                        </div>
                        <input
                          type="range" min={1} max={1.5} step={0.02}
                          value={kf.scaleEnd}
                          onChange={(e) => updateKf({ scaleEnd: Number(e.target.value) })}
                          className="studio-slider"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-[#24242C]">
                    <span className="text-[11px] uppercase tracking-wider text-[#71717A]">Cut-Out / Depth Layer</span>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        ['none', 'Full'],
                        ['focus_depth', 'Focus Depth'],
                        ['split_duo', 'Split Duo'],
                      ] as Array<[CutoutMode, string]>).map(([mode, lbl]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => updateClip(selectedClipIdx, { cutoutMode: mode })}
                          className={`h-7 rounded text-[11px] font-medium cursor-pointer border ${
                            (selectedClip.cutoutMode || 'none') === mode
                              ? 'bg-[#E53935]/20 border-[#E53935] text-white'
                              : 'bg-[#1A1A22] border-[#2A2A34] text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-[#24242C]">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] uppercase tracking-wider text-[#71717A]">Effect Node Graph</span>
                      <span className="text-[10px] font-mono text-[#71717A]">{nodes.filter((n) => n.enabled).length} active</span>
                    </div>

                    {nodes.length === 0 ? (
                      <div className="text-[11px] text-[#71717A] bg-[#16161E] border border-dashed border-[#2B2B36] rounded p-2.5 text-center">
                        No effect nodes on this clip yet — add one below or click Auto-Edit.
                      </div>
                    ) : (
                      <div className="space-y-0">
                        {nodes.map((node, ni) => (
                          <div key={node.id} className="flex flex-col items-center">
                            {ni > 0 && <div className="w-[2px] h-2.5 bg-[#3B3B4D]" />}
                            <div
                              className={`w-full rounded border p-2 space-y-1.5 ${
                                node.enabled ? 'bg-[#191922] border-[#38384A]' : 'bg-[#131319] border-[#23232C] opacity-60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => toggleNode(node.id)}
                                  className="flex items-center gap-2 text-left cursor-pointer"
                                >
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                      node.enabled ? 'bg-[#E53935]' : 'bg-[#4B4B59]'
                                    }`}
                                  />
                                  <span className="font-medium text-white text-[11.5px]">{NODE_LABELS[node.kind]}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeNode(node.id)}
                                  className="p-0.5 text-[#71717A] hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                              <div className="flex items-center gap-2">
                                <input
                                  type="range" min={0.1} max={1} step={0.05}
                                  value={node.strength}
                                  disabled={!node.enabled}
                                  onChange={(e) => setNodeStrength(node.id, Number(e.target.value))}
                                  className="studio-slider flex-1"
                                />
                                <span className="text-[10px] font-mono text-[#A1A1AA] w-8 text-right">
                                  {Math.round(node.strength * 100)}%
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1 pt-2">
                      {(Object.keys(NODE_LABELS) as EffectNodeKind[])
                        .filter((k) => !nodes.some((n) => n.kind === k))
                        .map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => addNode(k)}
                            className="h-6 px-2 rounded bg-[#1A1A22] hover:bg-[#262634] border border-[#2A2A34] text-[10px] text-[#CBD5E1] cursor-pointer"
                          >
                            + {NODE_LABELS[k]}
                          </button>
                        ))}
                    </div>
                  </div>
                </>
              );
            })()}

            {/* TEXT TAB */}
            {tab === 'text' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-wider text-[#71717A]">
                    Overlays ({project.texts.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const id = `t_${Date.now()}`;
                      const nt: TextOverlay = {
                        id,
                        clipIndex: selectedClipIdx,
                        text: 'NEW TEXT',
                        style: 'floating_lyric',
                        tone: 'white',
                        positionY: 0.5,
                        delayIn: 0.1,
                        tailPad: 0.06,
                      };
                      updateProject((p) => ({ ...p, texts: [...p.texts, nt] }));
                      setSelectedTextId(id);
                    }}
                    className="h-6 px-2 bg-[#23232D] hover:bg-[#30303D] rounded text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Text
                  </button>
                </div>

                <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                  {project.texts.map((ov) => (
                    <button
                      key={ov.id}
                      type="button"
                      onClick={() => setSelectedTextId(ov.id)}
                      className={`w-full px-2.5 py-1.5 rounded text-left flex items-center justify-between gap-2 cursor-pointer border ${
                        selectedText?.id === ov.id
                          ? 'bg-[#1D1D26] border-[#E53935]/70 text-white'
                          : 'bg-[#18181F] border-transparent text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      <span className="truncate font-medium">{ov.text.replace(/\n/g, ' / ')}</span>
                      <span className="text-[10px] font-mono text-[#71717A] shrink-0">#{ov.clipIndex + 1}</span>
                    </button>
                  ))}
                </div>

                {selectedText && (
                  <div className="pt-3 border-t border-[#24242C] space-y-3">
                    <label className="block space-y-1">
                      <span className="text-[#A1A1AA]">Text (Enter for 2 lines)</span>
                      <textarea
                        rows={2}
                        value={selectedText.text}
                        onChange={(e) =>
                          updateProject((p) => ({
                            ...p,
                            texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, text: e.target.value } : t)),
                          }))
                        }
                        className="w-full p-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white focus:outline-none focus:border-[#E53935] resize-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[#A1A1AA]">Style</span>
                      <select
                        value={selectedText.style}
                        onChange={(e) =>
                          updateProject((p) => ({
                            ...p,
                            texts: p.texts.map((t) =>
                              t.id === selectedText.id ? { ...t, style: e.target.value as TextStyle } : t
                            ),
                          }))
                        }
                        className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white"
                      >
                        {(Object.keys(TEXT_STYLE_LABELS) as TextStyle[]).map((st) => (
                          <option key={st} value={st}>
                            {TEXT_STYLE_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[#A1A1AA]">Color Tone</span>
                        <select
                          value={selectedText.tone}
                          onChange={(e) =>
                            updateProject((p) => ({
                              ...p,
                              texts: p.texts.map((t) =>
                                t.id === selectedText.id ? { ...t, tone: e.target.value as TextTone } : t
                              ),
                            }))
                          }
                          className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white"
                        >
                          <option value="white">White</option>
                          <option value="crimson">Crimson</option>
                          <option value="cyan">Cyan</option>
                          <option value="gold">Gold</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[#A1A1AA]">Clip #</span>
                        <select
                          value={selectedText.clipIndex}
                          onChange={(e) =>
                            updateProject((p) => ({
                              ...p,
                              texts: p.texts.map((t) =>
                                t.id === selectedText.id ? { ...t, clipIndex: Number(e.target.value) } : t
                              ),
                            }))
                          }
                          className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white"
                        >
                          {project.clips.map((c, i) => (
                            <option key={c.id} value={i}>
                              #{i + 1} {c.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {selectedText.style === 'outro_card' ? (
                      <label className="block space-y-1">
                        <span className="text-[#A1A1AA]">Social Handles (dot-separated)</span>
                        <input
                          value={selectedText.subtext || ''}
                          onChange={(e) =>
                            updateProject((p) => ({
                              ...p,
                              socialHandles: e.target.value,
                              texts: p.texts.map((t) =>
                                t.id === selectedText.id ? { ...t, subtext: e.target.value } : t
                              ),
                            }))
                          }
                          className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white"
                        />
                      </label>
                    ) : (
                      <label className="block space-y-1">
                        <span className="text-[#A1A1AA]">Accent Word (optional)</span>
                        <input
                          value={selectedText.accentWord || ''}
                          placeholder="e.g. MERCY"
                          onChange={(e) =>
                            updateProject((p) => ({
                              ...p,
                              texts: p.texts.map((t) =>
                                t.id === selectedText.id ? { ...t, accentWord: e.target.value } : t
                              ),
                            }))
                          }
                          className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white"
                        />
                      </label>
                    )}

                    <label className="block space-y-1">
                      <span className="text-[#A1A1AA]">Motion</span>
                      <select
                        value={selectedText.anim || 'slide_up'}
                        onChange={(e) =>
                          updateProject((p) => ({
                            ...p,
                            texts: p.texts.map((t) =>
                              t.id === selectedText.id ? { ...t, anim: e.target.value as TextAnim } : t
                            ),
                          }))
                        }
                        className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white"
                      >
                        <option value="slide_up">Slide Up (Ease-Out)</option>
                        <option value="pop">Snap Pop</option>
                        <option value="drift_down">Drift Down</option>
                        <option value="fade">Soft Fade</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[#A1A1AA]">
                        <span>Vertical Position</span>
                        <span className="font-mono text-white">{Math.round(selectedText.positionY * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.18}
                        max={0.86}
                        step={0.02}
                        value={selectedText.positionY}
                        onChange={(e) =>
                          updateProject((p) => ({
                            ...p,
                            texts: p.texts.map((t) =>
                              t.id === selectedText.id ? { ...t, positionY: Number(e.target.value) } : t
                            ),
                          }))
                        }
                        className="studio-slider"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        updateProject((p) => ({ ...p, texts: p.texts.filter((t) => t.id !== selectedText.id) }));
                        setSelectedTextId(null);
                      }}
                      className="w-full h-8 bg-[#221A1C] hover:bg-[#331E22] text-[#FF8A80] rounded text-[11.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove Overlay
                    </button>
                  </div>
                )}
              </>
            )}

            {/* AUDIO TAB */}
            {tab === 'audio' && (
              <>
                <label className="block space-y-1">
                  <span className="text-[#A1A1AA]">Master Audio Track</span>
                  <select
                    value={project.audio.mediaId || ''}
                    onChange={(e) =>
                      updateProject((p) => ({
                        ...p,
                        audio: { ...p.audio, mediaId: e.target.value || null },
                      }))
                    }
                    className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white"
                  >
                    <option value="">None (silent)</option>
                    {audioAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.displayName} ({fmtSec(a.duration)})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Start Offset</span>
                    <span className="font-mono text-white">{project.audio.startOffset.toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(30, (audioAssets.find((a) => a.id === project.audio.mediaId)?.duration || 60) - 5)}
                    step={0.1}
                    value={project.audio.startOffset}
                    onChange={(e) =>
                      updateProject((p) => ({
                        ...p,
                        audio: { ...p.audio, startOffset: Number(e.target.value) },
                      }))
                    }
                    className="studio-slider"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Volume</span>
                    <span className="font-mono text-white">{Math.round(project.audio.volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.4}
                    step={0.05}
                    value={project.audio.volume}
                    onChange={(e) =>
                      updateProject((p) => ({
                        ...p,
                        audio: { ...p.audio, volume: Number(e.target.value) },
                      }))
                    }
                    className="studio-slider"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[#A1A1AA]">Fade In (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={3}
                      value={project.audio.fadeIn}
                      onChange={(e) =>
                        updateProject((p) => ({
                          ...p,
                          audio: { ...p.audio, fadeIn: Math.max(0, Number(e.target.value)) },
                        }))
                      }
                      className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#A1A1AA]">Fade Out (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={4}
                      value={project.audio.fadeOut}
                      onChange={(e) =>
                        updateProject((p) => ({
                          ...p,
                          audio: { ...p.audio, fadeOut: Math.max(0, Number(e.target.value)) },
                        }))
                      }
                      className="w-full h-8 px-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-white font-mono"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    updateProject((p) => ({ ...p, audio: { ...p.audio, muted: !p.audio.muted } }))
                  }
                  className={`w-full h-8 rounded flex items-center justify-center gap-2 font-medium cursor-pointer ${
                    project.audio.muted ? 'bg-[#E53935]/20 text-[#FF8A80]' : 'bg-[#22222B] text-white'
                  }`}
                >
                  {project.audio.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  {project.audio.muted ? 'Audio Muted' : 'Audio Active'}
                </button>
              </>
            )}

            {/* GRADE TAB */}
            {tab === 'grade' && (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    ['Bright', { ...DEFAULT_GRADE }],
                    ['Punchy', { brightness: 0.04, contrast: 1.18, saturation: 1.32, gamma: 1.06, sharpness: 0.5, vignette: 0.16 }],
                    ['Natural', { brightness: 0.01, contrast: 1.02, saturation: 1.05, gamma: 1.02, sharpness: 0.15, vignette: 0 }],
                  ].map(([label, g]) => (
                    <button
                      key={label as string}
                      type="button"
                      onClick={() => updateProject((p) => ({ ...p, grade: g as ProjectData['grade'] }))}
                      className="h-7 bg-[#1C1C25] hover:bg-[#272734] border border-[#2C2C38] rounded text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 text-[#E53935]" />
                      {label as string}
                    </button>
                  ))}
                </div>

                {([
                  ['brightness', 'Brightness', -0.15, 0.25, 0.01],
                  ['gamma', 'Shadow Lift (Gamma)', 0.9, 1.35, 0.02],
                  ['contrast', 'Contrast', 0.9, 1.3, 0.02],
                  ['saturation', 'Saturation', 0, 1.7, 0.04],
                  ['sharpness', 'Sharpness', 0, 1, 0.05],
                  ['vignette', 'Vignette', 0, 0.45, 0.02],
                ] as const).map(([key, label, min, max, step]) => (
                  <label key={key} className="block space-y-1">
                    <div className="flex justify-between text-[#A1A1AA]">
                      <span>{label}</span>
                      <span className="font-mono text-white">{project.grade[key].toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      step={step}
                      value={project.grade[key]}
                      onChange={(e) =>
                        updateProject((p) => ({
                          ...p,
                          grade: { ...p.grade, [key]: Number(e.target.value) },
                        }))
                      }
                      className="studio-slider"
                    />
                  </label>
                ))}
              </>
            )}

            {/* MEDIA TAB */}
            {tab === 'media' && (
              <>
                <label className="w-full h-9 bg-[#23232D] hover:bg-[#2E2E3A] border border-dashed border-[#3E3E4C] rounded flex items-center justify-center gap-2 text-[12px] font-medium cursor-pointer">
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {uploading ? 'Uploading...' : 'Upload Videos / Audio / Avatar'}
                  <input
                    type="file"
                    multiple
                    accept="video/*,audio/*,image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleUploadFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] uppercase tracking-wider text-[#71717A]">
                    Flow Words / Lyrics (optional)
                  </span>
                  <textarea
                    rows={2}
                    value={customLyrics}
                    onChange={(e) => setCustomLyrics(e.target.value)}
                    placeholder="e.g. RISE, LOOK, LIKE, HIM, NO MERCY, OVERDRIVE"
                    className="w-full p-2 bg-[#1A1A22] border border-[#2A2A34] rounded text-[11.5px] text-white placeholder-[#636372] focus:outline-none focus:border-[#E53935]"
                  />
                </label>

                <button
                  type="button"
                  disabled={isAnalyzing || isRendering}
                  onClick={() => handleAutoEdit()}
                  className="w-full h-9 bg-[#E53935] hover:bg-[#F04B47] disabled:opacity-50 text-white rounded font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                  {isAnalyzing ? 'Analyzing videos & audio...' : 'Analyze & Generate Full Edit'}
                </button>

                {project.analysis && (
                  <div className="bg-[#16161F] border border-[#282834] rounded p-2.5 text-[11px] space-y-1 text-[#CBD5E1]">
                    <div className="font-semibold text-white">Last Analysis</div>
                    <div className="font-mono text-[10.5px] text-[#A1A1AA]">
                      {project.analysis.videosAnalyzed} videos · {project.analysis.shotsDetected} clean shots · {project.analysis.bpm} BPM
                    </div>
                    <div className="font-mono text-[10.5px] text-[#A1A1AA]">
                      Drop offset {project.analysis.dropOffset}s · Avg YAVG {project.analysis.avgBrightness}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-[11px] uppercase tracking-wider text-[#71717A]">
                    Videos (check to include · click + to append)
                  </div>
                  {videoAssets.map((v) => {
                    const checked = selectedVideoIds.length === 0 || selectedVideoIds.includes(v.id);
                    return (
                      <div
                        key={v.id}
                        className="w-full p-1.5 rounded bg-[#1A1A22] hover:bg-[#23232F] flex items-center gap-2 text-left"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedVideoIds((prev) => {
                              const base = prev.length === 0 ? videoAssets.map((x) => x.id) : prev;
                              return base.includes(v.id)
                                ? base.filter((id) => id !== v.id)
                                : [...base, v.id];
                            })
                          }
                          className="accent-[#E53935] cursor-pointer shrink-0"
                        />
                        {v.thumbnailUrl ? (
                          <img src={v.thumbnailUrl} alt={v.displayName} className="w-14 h-8 object-cover rounded shrink-0 bg-black" />
                        ) : (
                          <div className="w-14 h-8 rounded bg-black shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[#F4F4F6]">{v.displayName}</div>
                          <div className="text-[10.5px] font-mono text-[#71717A]">{fmtSec(v.duration)}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => addClipFromMedia(v)}
                          title="Append clip manually"
                          className="p-1 text-[#A1A1AA] hover:text-white cursor-pointer shrink-0"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </aside>
      </main>

      {/* Clean Visual Timeline */}
      <footer className="h-[156px] shrink-0 bg-[#111115] border-t border-[#24242C] flex flex-col select-none">
        <div className="h-7 shrink-0 px-3 flex items-center justify-between text-[11px] text-[#71717A] border-b border-[#1E1E26]">
          <span className="font-mono">
            {project.clips.length} clips · {fmtSec(totalDuration)} total
          </span>
          <span>Click any clip or text block to edit &amp; jump</span>
        </div>

        <div className="flex-1 overflow-x-auto overflow-y-hidden px-3 py-2">
          <div
            className="flex flex-col gap-1.5 h-full"
            style={{ minWidth: `${Math.max(960, Math.round(totalDuration * 78))}px` }}
          >
            {/* Video Track */}
            <div className="flex items-stretch gap-1 h-[54px]">
              {timings.map((t) => {
                const active = selectedClipIdx === t.index;
                const widthPct = `${Math.max(4, (t.duration / Math.max(1, totalDuration)) * 100)}%`;
                return (
                  <button
                    key={t.clip.id}
                    type="button"
                    onClick={() => {
                      setSelectedClipIdx(t.index);
                      setTab('clips');
                      jumpToTime(t.start);
                    }}
                    style={{ width: widthPct }}
                    className={`rounded px-2 py-1 text-left flex flex-col justify-between overflow-hidden cursor-pointer border transition-colors ${
                      t.clip.blackCard
                        ? 'bg-[#09090C]'
                        : active
                        ? 'bg-[#2B2024]'
                        : 'bg-[#1C1C26] hover:bg-[#252532]'
                    } ${active ? 'border-[#E53935]' : 'border-[#2D2D3A]'}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10.5px] font-semibold text-white truncate">
                        {t.index + 1}. {t.clip.label}
                      </span>
                      <span className="text-[9.5px] font-mono text-[#A1A1AA] shrink-0">
                        {t.duration.toFixed(1)}s
                      </span>
                    </div>
                    <span className="text-[9.5px] font-mono text-[#7C7C8C] truncate">
                      {TRANSITION_LABELS[t.clip.transitionIn]}
                      {t.clip.shake > 0.2 ? ` · Shake` : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Text Overlay Track */}
            <div className="relative h-[24px] bg-[#16161C] rounded">
              {project.texts.map((ov) => {
                const anchor = timings[Math.min(timings.length - 1, Math.max(0, ov.clipIndex))];
                if (!anchor) return null;
                const leftPct = (anchor.start / Math.max(1, totalDuration)) * 100;
                const wPct = Math.max(3.5, (anchor.duration / Math.max(1, totalDuration)) * 100);
                const active = selectedText?.id === ov.id;
                return (
                  <button
                    key={ov.id}
                    type="button"
                    onClick={() => {
                      setSelectedTextId(ov.id);
                      setTab('text');
                      jumpToTime(anchor.start);
                    }}
                    style={{ left: `${leftPct}%`, width: `${wPct}%` }}
                    className={`absolute top-0.5 bottom-0.5 rounded px-1.5 text-[10px] font-medium truncate cursor-pointer border ${
                      active
                        ? 'bg-[#FACC15]/25 border-[#FACC15] text-[#FEF9C3]'
                        : 'bg-[#2A2640] border-[#443C68] text-[#E9D5FF] hover:bg-[#363052]'
                    }`}
                    title={`${ov.text} (${TEXT_STYLE_LABELS[ov.style]})`}
                  >
                    {ov.text.replace(/\n/g, ' ')}
                  </button>
                );
              })}
            </div>

            {/* Audio Track */}
            <button
              type="button"
              onClick={() => setTab('audio')}
              className={`h-[24px] rounded px-2 flex items-center gap-2 text-[10.5px] font-medium cursor-pointer border ${
                project.audio.muted
                  ? 'bg-[#1A1A20] border-[#2A2A34] text-[#71717A]'
                  : 'bg-[#12262E] border-[#1F4959] text-[#7DD3FC]'
              }`}
            >
              <Music className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {project.audio.muted
                  ? 'Master audio muted'
                  : audioAssets.find((a) => a.id === project.audio.mediaId)?.displayName || 'No audio selected'}
              </span>
            </button>
          </div>
        </div>
      </footer>

      {/* Export Modal */}
      {exportOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#16161C] border border-[#2C2C38] rounded-xl shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#262630] flex items-center justify-between">
              <span className="font-semibold text-[15px]">Export MP4</span>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                className="p-1 text-[#A1A1AA] hover:text-white rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-[13px]">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11.5px] text-[#A1A1AA]">Resolution</span>
                  <select
                    value={exportRes}
                    disabled={isExporting}
                    onChange={(e) => setExportRes(e.target.value as '720p' | '1080p' | '4k')}
                    className="w-full h-9 px-2 bg-[#101015] border border-[#2A2A34] rounded text-white"
                  >
                    <option value="720p">720p HD (Fastest)</option>
                    <option value="1080p">1080p Full HD</option>
                    <option value="4k">4K UHD</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11.5px] text-[#A1A1AA]">Frame Rate</span>
                  <select
                    value={exportFps}
                    disabled={isExporting}
                    onChange={(e) => setExportFps(Number(e.target.value) as 30 | 60)}
                    className="w-full h-9 px-2 bg-[#101015] border border-[#2A2A34] rounded text-white"
                  >
                    <option value={30}>30 fps</option>
                    <option value={60}>60 fps</option>
                  </select>
                </label>
              </div>

              {exportJob?.status === 'running' && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[12px] text-[#A1A1AA]">
                    <span>{exportJob.stage}</span>
                    <span className="font-mono text-white">{exportJob.progress}%</span>
                  </div>
                  <div className="h-2 bg-[#23232D] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#E53935] transition-all duration-200"
                      style={{ width: `${exportJob.progress}%` }}
                    />
                  </div>
                </div>
              )}

              {exportJob?.status === 'done' && exportJob.videoUrl && (
                <div className="space-y-3">
                  <video
                    src={exportJob.videoUrl}
                    controls
                    playsInline
                    className="w-full aspect-video bg-black rounded border border-[#2A2A34]"
                  />
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={() => handleDownload(exportJob.downloadUrl, exportJob.outputName)}
                    className="w-full h-10 bg-[#F4F4F6] hover:bg-white text-[#0D0D10] font-semibold rounded flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    {downloading ? 'Downloading...' : `Download ${exportJob.outputName}`}
                  </button>
                </div>
              )}

              {(!exportJob || exportJob.status === 'error') && (
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={isExporting}
                  className="w-full h-10 bg-[#E53935] hover:bg-[#F04B47] text-white font-semibold rounded flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  Render &amp; Export MP4
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
