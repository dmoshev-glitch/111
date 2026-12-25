import { useEffect, useRef, useState } from 'react';
import type { DragEvent, PointerEvent, RefObject } from 'react';
import { Columns2, Image as ImageIcon, Maximize2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import type { RenderStats, SamplePhoto, ViewMode } from '../types/studio';

interface CanvasStageProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  sourceUrl: string;
  sourceTitle: string;
  artistName: string;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  stats: RenderStats;
  samples: SamplePhoto[];
  activeSampleId: string | null;
  onSelectSample: (sample: SamplePhoto) => void;
  onUploadFile: (file: File) => void;
  naturalWidth: number;
  naturalHeight: number;
}

export function CanvasStage({
  canvasRef,
  sourceUrl,
  sourceTitle,
  artistName,
  viewMode,
  onViewModeChange,
  stats,
  samples,
  activeSampleId,
  onSelectSample,
  onUploadFile,
  naturalWidth,
  naturalHeight,
}: CanvasStageProps) {
  const [splitPct, setSplitPct] = useState(34);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [isDropOver, setIsDropOver] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const frameRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (zoom <= 1) {
      setPan({ x: 0, y: 0 });
    }
  }, [zoom]);

  const updateSplitFromClientX = (clientX: number) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(2, Math.min(98, pct)));
  };

  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (viewMode === 'compare' && zoom === 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDraggingSplit(true);
      updateSplitFromClientX(e.clientX);
      return;
    }
    if (zoom > 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    }
  };

  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (isDraggingSplit) {
      updateSplitFromClientX(e.clientX);
      return;
    }
    if (isPanning && zoom > 1) {
      const dx = e.clientX - panOriginRef.current.x;
      const dy = e.clientY - panOriginRef.current.y;
      const maxPan = 260 * (zoom - 1);
      setPan({
        x: Math.max(-maxPan, Math.min(maxPan, panOriginRef.current.panX + dx)),
        y: Math.max(-maxPan, Math.min(maxPan, panOriginRef.current.panY + dy)),
      });
    }
  };

  const handleStagePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (isDraggingSplit || isPanning) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released
      }
      setIsDraggingSplit(false);
      setIsPanning(false);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDropOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDropOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDropOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onUploadFile(file);
    }
  };

  const aspectRatio =
    naturalWidth > 0 && naturalHeight > 0 ? `${naturalWidth} / ${naturalHeight}` : '4 / 3';

  return (
    <section
      className="flex-1 min-w-0 flex flex-col bg-[#ECEAE4]"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      aria-label="Рабочий холст"
    >
      {/* Top quiet stage toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-[#DEDAD1] bg-[#F2F0EB]">
        <div
          className="inline-flex items-center p-0.5 rounded-lg bg-[#E4E1D9]"
          role="group"
          aria-label="Режим просмотра"
        >
          <button
            type="button"
            onClick={() => onViewModeChange('painted')}
            className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'painted'
                ? 'bg-white text-[#1A1917] shadow-xs'
                : 'text-[#625D54] hover:text-[#1A1917]'
            }`}
          >
            Живопись
          </button>
          <button
            type="button"
            onClick={() => {
              onViewModeChange('compare');
              setZoom(1);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'compare'
                ? 'bg-white text-[#1A1917] shadow-xs'
                : 'text-[#625D54] hover:text-[#1A1917]'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
            Сравнение
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('original')}
            className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'original'
                ? 'bg-white text-[#1A1917] shadow-xs'
                : 'text-[#625D54] hover:text-[#1A1917]'
            }`}
          >
            Оригинал
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center border border-[#D8D4CB] rounded-lg bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
              disabled={zoom <= 1}
              className="p-1.5 text-[#47433D] hover:bg-[#F5F3EE] disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
              aria-label="Уменьшить масштаб"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[12px] font-medium text-[#47433D] tabular-nums min-w-[46px] text-center select-none">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => {
                if (viewMode === 'compare') onViewModeChange('painted');
                setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))));
              }}
              disabled={zoom >= 2.5}
              className="p-1.5 text-[#47433D] hover:bg-[#F5F3EE] disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
              aria-label="Увеличить масштаб"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="p-1.5 text-[#47433D] hover:bg-[#F5F3EE] border-l border-[#E6E2DA] transition-colors cursor-pointer"
                title="Вписать в окно"
                aria-label="Вписать в окно"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#1A1917] bg-white border border-[#D8D4CB] rounded-lg hover:bg-[#F9F8F5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Загрузить фото
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Central framed painting easel */}
      <div className="relative flex-1 min-h-[340px] flex flex-col items-center justify-center p-4 sm:p-7 lg:p-9 overflow-hidden">
        {isDropOver && (
          <div className="absolute inset-4 z-30 rounded-xl border-2 border-dashed border-[#1E3A68] bg-[#F6F5F2]/90 flex flex-col items-center justify-center gap-2 pointer-events-none">
            <ImageIcon className="w-8 h-8 text-[#1E3A68]" aria-hidden="true" />
            <p className="text-[15px] font-semibold text-[#1A1917]">
              Отпустите изображение, чтобы перенести на холст
            </p>
            <p className="text-[12px] text-[#69645B]">PNG, JPG или WebP</p>
          </div>
        )}

        <div
          className="w-full flex flex-col items-center"
          style={{
            maxWidth:
              naturalWidth > 0 && naturalHeight > 0
                ? `min(920px, calc(64vh * ${naturalWidth / naturalHeight}))`
                : '920px',
          }}
        >
          {/* Outer subtle museum frame */}
          <div className="relative w-full p-2.5 sm:p-3.5 bg-[#FAF9F6] shadow-[0_18px_48px_-20px_rgba(26,25,23,0.28),0_2px_6px_rgba(26,25,23,0.06)] border border-[#DFDBD2]">
            <div
              ref={frameRef}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={handleStagePointerUp}
              className={`relative w-full overflow-hidden bg-[#E7E4DC] select-none touch-none ${
                viewMode === 'compare' && zoom === 1
                  ? 'cursor-ew-resize'
                  : zoom > 1
                    ? isPanning
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                    : 'cursor-default'
              }`}
              style={{ aspectRatio }}
            >
              {/* Transform wrapper for zoom/pan inspection */}
              <div
                className="relative w-full h-full will-change-transform"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: 'center center',
                  transition: isPanning ? 'none' : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                {/* Painted live canvas */}
                <canvas
                  ref={canvasRef}
                  className={`block w-full h-full object-contain ${
                    viewMode === 'original' ? 'invisible' : 'visible'
                  }`}
                />

                {/* Original image overlay (full in original mode, clipped curtain in compare mode) */}
                {(viewMode === 'original' || viewMode === 'compare') && (
                  <img
                    src={sourceUrl}
                    alt={sourceTitle}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                    style={
                      viewMode === 'compare'
                        ? { clipPath: `inset(0 ${100 - splitPct}% 0 0)` }
                        : undefined
                    }
                  />
                )}
              </div>

              {/* Split Curtain Divider Handle */}
              {viewMode === 'compare' && zoom === 1 && (
                <div
                  className="absolute top-0 bottom-0 z-10 w-px bg-white/95 shadow-[0_0_8px_rgba(0,0,0,0.45)] pointer-events-none"
                  style={{ left: `${splitPct}%` }}
                >
                  <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white text-[#1E3A68] shadow-[0_2px_10px_rgba(0,0,0,0.28)] border border-[#E3E0D8] flex items-center justify-center">
                    <span className="text-[11px] font-bold tracking-tighter select-none">↔</span>
                  </div>
                  <span className="absolute bottom-3 -translate-x-[calc(100%+10px)] px-2 py-0.5 text-[11px] font-medium text-white bg-[#1A1917]/65 backdrop-blur-xs rounded whitespace-nowrap">
                    Фото
                  </span>
                  <span className="absolute bottom-3 left-2.5 px-2 py-0.5 text-[11px] font-medium text-white bg-[#1E3A68]/80 backdrop-blur-xs rounded whitespace-nowrap">
                    Холст
                  </span>
                </div>
              )}

              {/* Subtle hairline rendering progress line along bottom edge */}
              {stats.isRendering && (
                <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-black/10 z-20 pointer-events-none">
                  <div
                    className="h-full bg-[#1E3A68] transition-[width] duration-75 ease-linear"
                    style={{ width: `${Math.round(stats.progress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Clean unboxed museum caption metadata (zero pills) */}
          <div className="w-full mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-0.5">
            <div className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-[#4C4841]">
              <span
                className="font-semibold text-[#1A1917]"
                style={{ fontFamily: 'var(--font-display)', fontSize: '18px' }}
              >
                {sourceTitle}
              </span>
              <span aria-hidden="true" className="text-[#B6B0A3]">
                ·
              </span>
              <span>Стиль: {artistName}</span>
            </div>
            <div className="flex items-center gap-2 text-[12px] text-[#69645B] tabular-nums">
              <span>
                {stats.width > 0 ? `${stats.width} × ${stats.height} px` : 'Подготовка холста'}
              </span>
              {stats.strokeCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#B6B0A3]">
                    ·
                  </span>
                  <span>
                    {stats.strokeCount.toLocaleString('ru-RU')} мазков
                  </span>
                </>
              )}
              {stats.isRendering && (
                <>
                  <span aria-hidden="true" className="text-[#B6B0A3]">
                    ·
                  </span>
                  <span className="text-[#1E3A68] font-medium">
                    Нанесение {Math.round(stats.progress * 100)}%
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Sample Gallery Strip */}
      <div className="border-t border-[#DEDAD1] bg-[#F4F2ED] px-4 sm:px-6 py-3">
        <div className="flex items-center gap-3 overflow-x-auto studio-scroll">
          <span className="text-[12px] font-medium text-[#69645B] whitespace-nowrap shrink-0 mr-1">
            Примеры фото
          </span>
          {samples.map((sample) => {
            const active = activeSampleId === sample.id;
            return (
              <button
                key={sample.id}
                type="button"
                onClick={() => onSelectSample(sample)}
                className={`group flex items-center gap-2.5 pr-3 p-1 rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white border-[#1E3A68] text-[#1A1917]'
                    : 'bg-transparent border-transparent hover:bg-white/75 hover:border-[#D8D4CB] text-[#4C4841]'
                }`}
              >
                <div className="w-11 h-8 rounded overflow-hidden bg-[#DDD9D0] shrink-0">
                  <img
                    src={sample.src}
                    alt={sample.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                </div>
                <div className="text-left leading-tight">
                  <div className="text-[12px] font-medium">{sample.title}</div>
                  <div className="text-[11px] text-[#7A746A]">{sample.location}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
