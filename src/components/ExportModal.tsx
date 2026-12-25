import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FolderDown,
  Loader2,
  Share2,
  X,
} from 'lucide-react';
import { renderExportCanvas } from '../engine/impressionismEngine';
import type { PaintingSettings } from '../types/studio';
import { StudioSlider } from './StudioSlider';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceImage: HTMLImageElement | null;
  sourceTitle: string;
  artistName: string;
  settings: PaintingSettings;
}

type ExportFormat = 'png' | 'jpeg';

interface PreparedExport {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  fileName: string;
}

type SavePickerFn = (options?: {
  suggestedName?: string;
  types?: Array<{ description?: string; accept: Record<string, string[]> }>;
}) => Promise<{
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
}>;

function sanitizeFilePart(value: string, fallback: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} КБ`;
  return `${(kb / 1024).toFixed(1)} МБ`;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Не удалось сформировать файл изображения.'));
          }
        },
        mime,
        quality
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Ошибка чтения холста.'));
    }
  });
}

export function ExportModal({
  isOpen,
  onClose,
  sourceImage,
  sourceTitle,
  artistName,
  settings,
}: ExportModalProps) {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [maxDim, setMaxDim] = useState(1600);
  const [jpegQuality, setJpegQuality] = useState(92);
  const [withFrame, setWithFrame] = useState(true);

  const [isPreparing, setIsPreparing] = useState(false);
  const [prepared, setPrepared] = useState<PreparedExport | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const activeUrlRef = useRef<string | null>(null);
  const renderIdRef = useRef(0);

  const fileName = useMemo(() => {
    const titleSlug = sanitizeFilePart(sourceTitle, 'painting');
    const artistSlug = sanitizeFilePart(artistName, 'style');
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    return `${titleSlug}-${artistSlug}.${ext}`;
  }, [sourceTitle, artistName, format]);

  const canUseSavePicker = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return (
        'showSaveFilePicker' in window &&
        typeof (window as unknown as { showSaveFilePicker?: SavePickerFn }).showSaveFilePicker ===
          'function' &&
        window.self === window.top
      );
    } catch {
      return false;
    }
  }, []);

  const canShareFiles = useMemo(() => {
    if (typeof navigator === 'undefined' || !navigator.canShare || !prepared) return false;
    try {
      const testFile = new File([prepared.blob], prepared.fileName, {
        type: prepared.blob.type,
      });
      return navigator.canShare({ files: [testFile] });
    } catch {
      return false;
    }
  }, [prepared]);

  const canCopyImage = useMemo(() => {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.clipboard?.write) &&
      typeof ClipboardItem !== 'undefined'
    );
  }, []);

  const revokeActiveUrl = useCallback(() => {
    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = null;
    }
  }, []);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      revokeActiveUrl();
    };
  }, [revokeActiveUrl]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Pre-render the export Blob so clicking "Скачать" runs synchronously inside the user gesture
  useEffect(() => {
    if (!isOpen || !sourceImage) {
      return;
    }

    const runId = ++renderIdRef.current;
    setIsPreparing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setIsCopied(false);

    const timer = window.setTimeout(async () => {
      try {
        const rendered = renderExportCanvas(sourceImage, maxDim, settings, {
          withFrame,
          captionTitle: sourceTitle,
          captionArtist: `В стиле: ${artistName}`,
        });

        const mime = format === 'png' ? 'image/png' : 'image/jpeg';
        const blob = await canvasToBlob(
          rendered,
          mime,
          format === 'jpeg' ? jpegQuality / 100 : undefined
        );

        if (runId !== renderIdRef.current) return;

        revokeActiveUrl();
        const url = URL.createObjectURL(blob);
        activeUrlRef.current = url;

        setPrepared({
          blob,
          url,
          width: rendered.width,
          height: rendered.height,
          fileName,
        });
      } catch (err) {
        if (runId !== renderIdRef.current) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Не удалось подготовить файл к сохранению.';
        setErrorMsg(message);
        setPrepared(null);
      } finally {
        if (runId === renderIdRef.current) {
          setIsPreparing(false);
        }
      }
    }, 60);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    sourceImage,
    maxDim,
    format,
    jpegQuality,
    withFrame,
    sourceTitle,
    artistName,
    settings,
    fileName,
    revokeActiveUrl,
  ]);

  if (!isOpen) return null;

  const triggerBlobDownload = (data: PreparedExport) => {
    const link = document.createElement('a');
    link.href = data.url;
    link.download = data.fileName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
      link.remove();
    }, 250);
  };

  // Synchronous user-gesture download (never wraps click inside setTimeout)
  const handleDownload = () => {
    if (!prepared) return;
    setErrorMsg(null);
    try {
      triggerBlobDownload(prepared);
      setStatusMsg(
        `Файл «${prepared.fileName}» отправлен в папку «Загрузки». Если загрузка заблокирована, сохраните картинку через правую кнопку мыши (или долгое нажатие) на превью выше.`
      );
    } catch {
      setErrorMsg(
        'Автоматическая загрузка недоступна в этом окне. Нажмите правой кнопкой мыши на превью выше → «Сохранить изображение как…».'
      );
    }
  };

  // Native Save As dialog (when running outside a cross-origin iframe on desktop Chromium)
  const handleSaveAsPicker = async () => {
    if (!prepared) return;
    const picker = (window as unknown as { showSaveFilePicker?: SavePickerFn })
      .showSaveFilePicker;
    if (!picker) {
      handleDownload();
      return;
    }

    setIsDownloading(true);
    setErrorMsg(null);
    try {
      const handle = await picker({
        suggestedName: prepared.fileName,
        types: [
          {
            description: format === 'png' ? 'Изображение PNG' : 'Изображение JPEG',
            accept:
              format === 'png'
                ? { 'image/png': ['.png'] }
                : { 'image/jpeg': ['.jpg', '.jpeg'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(prepared.blob);
      await writable.close();
      setStatusMsg(`Картина успешно сохранена как «${prepared.fileName}».`);
    } catch (err) {
      // User cancelled Save dialog — do not show an error
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      // Fallback cleanly to standard download if picker is blocked
      try {
        triggerBlobDownload(prepared);
        setStatusMsg(
          `Файл «${prepared.fileName}» отправлен в «Загрузки».`
        );
      } catch {
        setErrorMsg(
          'Не удалось открыть окно сохранения. Используйте правую кнопку мыши на превью выше → «Сохранить изображение как…».'
        );
      }
    } finally {
      setIsDownloading(false);
    }
  };

  // Share sheet / Save to Photos on mobile browsers
  const handleShare = async () => {
    if (!prepared || !navigator.share) return;
    setErrorMsg(null);
    try {
      const file = new File([prepared.blob], prepared.fileName, {
        type: prepared.blob.type,
      });
      await navigator.share({
        title: sourceTitle,
        files: [file],
      });
      setStatusMsg('Файл передан в меню отправки / сохранения.');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorMsg('Не удалось открыть меню «Поделиться». Используйте кнопку «Скачать».');
    }
  };

  // Copy PNG directly to clipboard (works reliably even inside sandboxed iframes)
  const handleCopy = async () => {
    if (!sourceImage || !canCopyImage) return;
    setErrorMsg(null);
    try {
      let pngBlob = prepared && format === 'png' ? prepared.blob : null;
      if (!pngBlob) {
        const rendered = renderExportCanvas(sourceImage, maxDim, settings, {
          withFrame,
          captionTitle: sourceTitle,
          captionArtist: `В стиле: ${artistName}`,
        });
        pngBlob = await canvasToBlob(rendered, 'image/png');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      setIsCopied(true);
      setStatusMsg('Картина скопирована в буфер обмена — можно вставить (Ctrl+V) в чат или редактор.');
      window.setTimeout(() => setIsCopied(false), 2400);
    } catch {
      setErrorMsg(
        'Буфер обмена недоступен в текущем окне. Нажмите правой кнопкой мыши на превью выше → «Копировать изображение» или «Сохранить изображение как…».'
      );
    }
  };

  const natW = sourceImage?.naturalWidth || 1080;
  const natH = sourceImage?.naturalHeight || 1440;
  const ratio = Math.min(1, maxDim / Math.max(natW, natH));
  const estW = prepared?.width ?? Math.round(natW * ratio);
  const estH = prepared?.height ?? Math.round(natH * ratio);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1A1917]/48 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDownloading) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-white border border-[#E3E0D8] shadow-[0_24px_64px_-20px_rgba(26,25,23,0.35)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#ECE9E2] shrink-0">
          <h2
            id="export-modal-title"
            className="text-[24px] font-semibold text-[#1A1917] leading-none"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Сохранить картину
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#69645B] hover:text-[#1A1917] hover:bg-[#F3F1EC] transition-colors cursor-pointer"
            aria-label="Закрыть окно"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto studio-scroll px-6 py-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            {/* Left: Ready-to-save rendered image preview */}
            <div className="space-y-2.5">
              <div className="relative aspect-[3/4] max-h-[360px] w-full rounded-xl bg-[#ECEAE4] border border-[#E3E0D8] flex items-center justify-center overflow-hidden p-3">
                {isPreparing && (
                  <div className="flex flex-col items-center gap-2 text-[#5E5950]">
                    <Loader2 className="w-5 h-5 animate-spin text-[#1E3A68]" aria-hidden="true" />
                    <span className="text-[12px] font-medium">Готовим файл...</span>
                  </div>
                )}

                {!isPreparing && prepared && (
                  <img
                    src={prepared.url}
                    alt={`${sourceTitle} — готовая картина`}
                    className="max-w-full max-h-full object-contain rounded shadow-[0_6px_20px_rgba(26,25,23,0.16)] select-all"
                  />
                )}

                {!isPreparing && !prepared && (
                  <span className="text-[12px] text-[#69645B] text-center px-4">
                    Предпросмотр появится после подготовки изображения
                  </span>
                )}
              </div>

              <div className="flex items-baseline justify-between gap-2 text-[12px] text-[#69645B] tabular-nums px-0.5">
                <span className="truncate">
                  {estW} × {estH} px
                  {prepared ? ` · ${formatFileSize(prepared.blob.size)}` : ''}
                </span>
                <span className="shrink-0 truncate max-w-[140px]" title={fileName}>
                  {format.toUpperCase()}
                </span>
              </div>

              <p className="text-[11px] leading-relaxed text-[#7A746A] px-0.5">
                Подсказка: на предпросмотре можно также нажать правой кнопкой мыши
                (или удерживать пальцем на телефоне) → «Сохранить изображение».
              </p>
            </div>

            {/* Right: Export controls */}
            <div className="space-y-4">
              {/* Format */}
              <div className="space-y-2">
                <div className="text-[12px] font-semibold text-[#69645B]">Формат файла</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormat('png')}
                    className={`py-2 px-3 rounded-lg border text-[13px] font-medium transition-colors cursor-pointer ${
                      format === 'png'
                        ? 'border-[#1E3A68] bg-[#F4F7FB] text-[#1E3A68]'
                        : 'border-[#E0DDD5] text-[#4E4A43] hover:border-[#C2BDB2]'
                    }`}
                  >
                    PNG — без потерь
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat('jpeg')}
                    className={`py-2 px-3 rounded-lg border text-[13px] font-medium transition-colors cursor-pointer ${
                      format === 'jpeg'
                        ? 'border-[#1E3A68] bg-[#F4F7FB] text-[#1E3A68]'
                        : 'border-[#E0DDD5] text-[#4E4A43] hover:border-[#C2BDB2]'
                    }`}
                  >
                    JPEG — меньше вес
                  </button>
                </div>
              </div>

              {format === 'jpeg' && (
                <StudioSlider
                  label="Качество сжатия"
                  value={jpegQuality}
                  min={60}
                  max={100}
                  step={1}
                  formatValue={(v) => `${v}%`}
                  onChange={setJpegQuality}
                />
              )}

              {/* Resolution */}
              <div className="space-y-2">
                <div className="text-[12px] font-semibold text-[#69645B]">Разрешение</div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: 1100, label: 'Экран' },
                    { value: 1600, label: 'Высокое' },
                    { value: 2200, label: 'Печать' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setMaxDim(opt.value)}
                      className={`py-2 px-2 rounded-lg border text-center transition-colors cursor-pointer ${
                        maxDim === opt.value
                          ? 'border-[#1E3A68] bg-[#F4F7FB] text-[#1E3A68]'
                          : 'border-[#E0DDD5] text-[#4E4A43] hover:border-[#C2BDB2]'
                      }`}
                    >
                      <div className="text-[13px] font-medium leading-tight">{opt.label}</div>
                      <div className="text-[11px] text-[#7A746A] tabular-nums mt-0.5">
                        до {opt.value} px
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Museum mat framing toggle */}
              <label className="flex items-start gap-3 p-3 rounded-lg bg-[#F7F5F0] border border-[#E8E4DC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={withFrame}
                  onChange={(e) => setWithFrame(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#1E3A68] cursor-pointer"
                />
                <span className="text-[13px] leading-snug text-[#2E2C28]">
                  <span className="font-medium block">Оформить в музейное паспарту</span>
                  <span className="text-[12px] text-[#69645B]">
                    Тонкая рамка из тёплой бумаги с названием и стилем внизу
                  </span>
                </span>
              </label>

              {/* Feedback states */}
              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-[12px] leading-relaxed text-red-900"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {statusMsg && !errorMsg && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F3F7F2] border border-[#CFE0CC] text-[12px] leading-relaxed text-[#254223]"
                >
                  <Check className="w-4 h-4 shrink-0 mt-0.5 text-[#2E6B29]" aria-hidden="true" />
                  <span>{statusMsg}</span>
                </div>
              )}

              {/* Secondary reliable save actions */}
              <div className="flex flex-wrap gap-2 pt-1">
                {canUseSavePicker && (
                  <button
                    type="button"
                    onClick={handleSaveAsPicker}
                    disabled={isPreparing || !prepared || isDownloading}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-[#2E2C28] bg-white border border-[#D8D4CB] hover:bg-[#F5F3EE] disabled:opacity-45 rounded-lg transition-colors cursor-pointer"
                  >
                    <FolderDown className="w-3.5 h-3.5" aria-hidden="true" />
                    Выбрать папку…
                  </button>
                )}

                {canCopyImage && (
                  <button
                    type="button"
                    onClick={handleCopy}
                    disabled={isPreparing || !sourceImage}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-[#2E2C28] bg-white border border-[#D8D4CB] hover:bg-[#F5F3EE] disabled:opacity-45 rounded-lg transition-colors cursor-pointer"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#2E6B29]" aria-hidden="true" />
                        Скопировано
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Копировать
                      </>
                    )}
                  </button>
                )}

                {canShareFiles && (
                  <button
                    type="button"
                    onClick={handleShare}
                    disabled={isPreparing || !prepared}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-[#2E2C28] bg-white border border-[#D8D4CB] hover:bg-[#F5F3EE] disabled:opacity-45 rounded-lg transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Поделиться
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#ECE9E2] bg-[#FAF9F6] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[12px] text-[#69645B] truncate hidden sm:inline" title={fileName}>
            Файл: {fileName}
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-[13px] font-medium text-[#524E46] hover:bg-[#ECEAE4] rounded-lg transition-colors cursor-pointer"
            >
              Закрыть
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={isPreparing || !prepared}
              className="inline-flex items-center gap-2 px-5 py-2 text-[13px] font-semibold text-white bg-[#1E3A68] hover:bg-[#162D52] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {isPreparing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Подготовка…
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Скачать {format.toUpperCase()}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
