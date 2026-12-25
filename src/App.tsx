import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { CanvasStage } from './components/CanvasStage';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { DEFAULT_MASTER, MASTER_PRESETS, PALETTE_PRESETS, SAMPLE_PHOTOS } from './data/presets';
import { ImpressionismRenderer } from './engine/impressionismEngine';
import type {
  InspectorTab,
  MasterPreset,
  PaintingSettings,
  RenderStats,
  SamplePhoto,
  ViewMode,
} from './types/studio';

const CUSTOM_PRESETS_KEY = 'atelier-sveta-custom-presets-v1';
const PREVIEW_MAX_DIM = 1120;

function loadCustomPresets(): MasterPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MasterPreset =>
        item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        item.settings &&
        typeof item.settings === 'object'
    );
  } catch {
    return [];
  }
}

export default function App() {
  const [customPresets, setCustomPresets] = useState<MasterPreset[]>(() => loadCustomPresets());
  const allMasters = useMemo(
    () => [...MASTER_PRESETS, ...customPresets],
    [customPresets]
  );

  const [activeMasterId, setActiveMasterId] = useState<string>(DEFAULT_MASTER.id);
  const [settings, setSettings] = useState<PaintingSettings>(() => ({
    ...DEFAULT_MASTER.settings,
    seed: 1874,
  }));

  // Undo / Redo history
  const [history, setHistory] = useState<PaintingSettings[]>([
    { ...DEFAULT_MASTER.settings, seed: 1874 },
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const historyTimerRef = useRef<number | null>(null);

  const [activeTab, setActiveTab] = useState<InspectorTab>('masters');
  const [viewMode, setViewMode] = useState<ViewMode>('compare');
  const [isExportOpen, setIsExportOpen] = useState(false);

  // Source photo state
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLE_PHOTOS[0].id);
  const [sourceUrl, setSourceUrl] = useState<string>(SAMPLE_PHOTOS[0].src);
  const [sourceTitle, setSourceTitle] = useState<string>(SAMPLE_PHOTOS[0].title);
  const [sourceImage, setSourceImage] = useState<HTMLImageElement | null>(null);
  const [sourceKey, setSourceKey] = useState<string>(SAMPLE_PHOTOS[0].id);
  const [naturalSize, setNaturalSize] = useState({ width: 1080, height: 1440 });
  const [notice, setNotice] = useState<string | null>(null);

  const [stats, setStats] = useState<RenderStats>({
    width: 0,
    height: 0,
    strokeCount: 0,
    renderTimeMs: 0,
    progress: 0,
    isRendering: false,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ImpressionismRenderer | null>(null);
  const uploadedBlobUrlRef = useRef<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
    }, 2800);
  }, []);

  // Lazily instantiate renderer once and clean up on unmount
  useEffect(() => {
    rendererRef.current = new ImpressionismRenderer();
    return () => {
      rendererRef.current?.cancel();
      if (uploadedBlobUrlRef.current) {
        URL.revokeObjectURL(uploadedBlobUrlRef.current);
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (historyTimerRef.current !== null) {
        window.clearTimeout(historyTimerRef.current);
      }
    };
  }, []);

  // Load current source image whenever sourceUrl changes
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (cancelled) return;
      setSourceImage(img);
      setNaturalSize({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      });
    };
    img.onerror = () => {
      if (cancelled) return;
      showNotice('Не удалось загрузить выбранное изображение.');
    };
    img.src = sourceUrl;

    return () => {
      cancelled = true;
    };
  }, [sourceUrl, showNotice]);

  // Debounced painterly render pipeline
  useEffect(() => {
    if (!sourceImage || !canvasRef.current || !rendererRef.current) return;

    const natW = sourceImage.naturalWidth || sourceImage.width;
    const natH = sourceImage.naturalHeight || sourceImage.height;
    const ratio = Math.min(1, PREVIEW_MAX_DIM / Math.max(natW, natH));
    const targetW = Math.max(64, Math.round(natW * ratio));
    const targetH = Math.max(64, Math.round(natH * ratio));

    const timer = window.setTimeout(() => {
      if (!canvasRef.current || !rendererRef.current) return;
      rendererRef.current.renderAsync(
        canvasRef.current,
        sourceImage,
        sourceKey,
        targetW,
        targetH,
        settings,
        (nextStats) => setStats(nextStats)
      );
    }, 65);

    return () => {
      window.clearTimeout(timer);
      rendererRef.current?.cancel();
    };
  }, [sourceImage, sourceKey, settings]);

  // Push settings snapshot to history (debounced for smooth sliders)
  const commitToHistory = useCallback(
    (next: PaintingSettings, immediate = false) => {
      if (historyTimerRef.current !== null) {
        window.clearTimeout(historyTimerRef.current);
      }
      const apply = () => {
        setHistory((prev) => {
          const sliced = prev.slice(0, historyIndex + 1);
          const updated = [...sliced, next].slice(-30);
          setHistoryIndex(updated.length - 1);
          return updated;
        });
      };
      if (immediate) {
        apply();
      } else {
        historyTimerRef.current = window.setTimeout(apply, 360);
      }
    },
    [historyIndex]
  );

  const handleChangeSetting = useCallback(
    <K extends keyof PaintingSettings>(key: K, value: PaintingSettings[K]) => {
      setSettings((prev) => {
        const next = { ...prev, [key]: value };
        commitToHistory(next, false);
        return next;
      });
    },
    [commitToHistory]
  );

  const handleSelectMaster = useCallback(
    (master: MasterPreset) => {
      setActiveMasterId(master.id);
      setSettings((prev) => {
        const next: PaintingSettings = {
          ...master.settings,
          seed: prev.seed,
        };
        commitToHistory(next, true);
        return next;
      });
      if (viewMode === 'original') {
        setViewMode('painted');
      }
    },
    [commitToHistory, viewMode]
  );

  const handleSelectSample = useCallback((sample: SamplePhoto) => {
    setActiveSampleId(sample.id);
    setSourceUrl(sample.src);
    setSourceTitle(sample.title);
    setSourceKey(sample.id);
    const recommended = MASTER_PRESETS.find((m) => m.id === sample.recommendedMasterId);
    if (recommended) {
      setActiveMasterId(recommended.id);
      const next: PaintingSettings = {
        ...recommended.settings,
        seed: 1874 + sample.id.length * 17,
      };
      setSettings(next);
      setHistory([next]);
      setHistoryIndex(0);
    }
    if (viewMode === 'original') {
      setViewMode('painted');
    }
  }, [viewMode]);

  const handleUploadFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        showNotice('Пожалуйста, выберите изображение в формате PNG, JPG или WebP.');
        return;
      }
      if (uploadedBlobUrlRef.current) {
        URL.revokeObjectURL(uploadedBlobUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      uploadedBlobUrlRef.current = url;
      const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setActiveSampleId(null);
      setSourceUrl(url);
      setSourceTitle(cleanName || 'Загруженное фото');
      setSourceKey(`upload-${Date.now()}`);
      setViewMode('painted');
    },
    [showNotice]
  );

  const handleRandomizeSeed = useCallback(() => {
    setSettings((prev) => {
      const nextSeed = Math.floor(Math.random() * 99999) + 1;
      const next = { ...prev, seed: nextSeed };
      commitToHistory(next, true);
      return next;
    });
  }, [commitToHistory]);

  const activeMaster = useMemo(
    () => allMasters.find((m) => m.id === activeMasterId) ?? DEFAULT_MASTER,
    [allMasters, activeMasterId]
  );

  const handleReset = useCallback(() => {
    setSettings((prev) => {
      const next = {
        ...activeMaster.settings,
        seed: prev.seed,
      };
      commitToHistory(next, true);
      return next;
    });
    showNotice(`Настройки сброшены к манере «${activeMaster.artistShort}».`);
  }, [activeMaster, commitToHistory, showNotice]);

  const handleUndo = useCallback(() => {
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    setSettings(history[nextIdx]);
  }, [history, historyIndex]);

  const handleRedo = useCallback(() => {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    setHistoryIndex(nextIdx);
    setSettings(history[nextIdx]);
  }, [history, historyIndex]);

  // Keyboard shortcuts for Undo/Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleSaveCustomPreset = useCallback(
    (name: string) => {
      const pal =
        PALETTE_PRESETS.find((p) => p.id === settings.paletteId) ?? PALETTE_PRESETS[0];
      const swatches =
        settings.paletteId === 'custom'
          ? [settings.customShadowColor, '#6C7382', '#9A9386', '#D9BC89', settings.customHighlightColor]
          : pal.swatches;
      const { seed: _unused, ...restSettings } = settings;
      void _unused;
      const newPreset: MasterPreset = {
        id: `custom-${Date.now()}`,
        name,
        artistShort: name,
        years: 'Авторский стиль',
        period: 'Сохранённая настройка',
        description: `Своя комбинация кисти и гаммы «${pal.name}».`,
        swatches,
        settings: restSettings,
        isCustom: true,
      };
      setCustomPresets((prev) => {
        const next = [...prev, newPreset];
        try {
          localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota issues
        }
        return next;
      });
      setActiveMasterId(newPreset.id);
      showNotice(`Стиль «${name}» сохранён.`);
    },
    [settings, showNotice]
  );

  const handleDeleteCustomPreset = useCallback(
    (id: string) => {
      setCustomPresets((prev) => {
        const next = prev.filter((p) => p.id !== id);
        try {
          localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota issues
        }
        return next;
      });
      if (activeMasterId === id) {
        setActiveMasterId(DEFAULT_MASTER.id);
      }
      showNotice('Сохранённый стиль удалён.');
    },
    [activeMasterId, showNotice]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F5F2] text-[#1A1917]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-[57px] px-4 sm:px-6 flex items-center justify-between gap-8 border-b border-[#E3E0D8] bg-[#FAF9F6] shrink-0">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#studio"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('masters');
            setViewMode('painted');
          }}
          className="text-[25px] font-semibold tracking-[-0.01em] text-[#1A1917] whitespace-nowrap shrink-0 leading-none"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Ателье Света
        </a>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[#5E5950]"
          aria-label="Разделы студии"
        >
          <button
            type="button"
            onClick={() => setActiveTab('masters')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:text-[#1A1917] ${
              activeTab === 'masters' ? 'text-[#1E3A68] underline underline-offset-8 decoration-[#1E3A68]/60' : ''
            }`}
          >
            Мастера
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('brush')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:text-[#1A1917] ${
              activeTab === 'brush' ? 'text-[#1E3A68] underline underline-offset-8 decoration-[#1E3A68]/60' : ''
            }`}
          >
            Мазки кисти
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('color')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:text-[#1A1917] ${
              activeTab === 'color' ? 'text-[#1E3A68] underline underline-offset-8 decoration-[#1E3A68]/60' : ''
            }`}
          >
            Цветовая гамма
          </button>
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'compare' ? 'painted' : 'compare'))}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:text-[#1A1917] ${
              viewMode === 'compare' ? 'text-[#1E3A68] underline underline-offset-8 decoration-[#1E3A68]/60' : ''
            }`}
          >
            До и после
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-medium text-white bg-[#1E3A68] hover:bg-[#162D52] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Сохранить
          </button>
        </div>
      </header>

      {/* Main Responsive Studio Workspace */}
      <main id="studio" className="flex-1 flex flex-col lg:flex-row min-h-0">
        <CanvasStage
          canvasRef={canvasRef}
          sourceUrl={sourceUrl}
          sourceTitle={sourceTitle}
          artistName={activeMaster.name}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          stats={stats}
          samples={SAMPLE_PHOTOS}
          activeSampleId={activeSampleId}
          onSelectSample={handleSelectSample}
          onUploadFile={handleUploadFile}
          naturalWidth={naturalSize.width}
          naturalHeight={naturalSize.height}
        />

        <InspectorPanel
          activeTab={activeTab}
          onTabChange={setActiveTab}
          settings={settings}
          defaultsForMaster={activeMaster.settings}
          masters={allMasters}
          activeMasterId={activeMasterId}
          onSelectMaster={handleSelectMaster}
          onChangeSetting={handleChangeSetting}
          onRandomizeSeed={handleRandomizeSeed}
          onReset={handleReset}
          onSaveCustomPreset={handleSaveCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          canUndo={historyIndex > 0}
          canRedo={historyIndex < history.length - 1}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />
      </main>

      {/* Export Dialog */}
      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        sourceImage={sourceImage}
        sourceTitle={sourceTitle}
        artistName={activeMaster.name}
        settings={settings}
      />

      {/* Quiet fleeting confirmation toast */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2 text-[13px] font-medium text-white bg-[#1A1917]/92 rounded-lg shadow-lg whitespace-nowrap pointer-events-none"
        >
          {notice}
        </div>
      )}
    </div>
  );
}
