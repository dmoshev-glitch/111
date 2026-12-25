import { useState } from 'react';
import { BookmarkPlus, Check, Redo2, RotateCcw, Shuffle, Trash2, Undo2 } from 'lucide-react';
import {
  BRUSH_SHAPE_OPTIONS,
  FLOW_MODE_OPTIONS,
  PALETTE_PRESETS,
} from '../data/presets';
import type { InspectorTab, MasterPreset, PaintingSettings } from '../types/studio';
import { StudioSlider } from './StudioSlider';

interface InspectorPanelProps {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  settings: PaintingSettings;
  defaultsForMaster: Omit<PaintingSettings, 'seed'>;
  masters: MasterPreset[];
  activeMasterId: string;
  onSelectMaster: (master: MasterPreset) => void;
  onChangeSetting: <K extends keyof PaintingSettings>(key: K, value: PaintingSettings[K]) => void;
  onRandomizeSeed: () => void;
  onReset: () => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

export function InspectorPanel({
  activeTab,
  onTabChange,
  settings,
  defaultsForMaster,
  masters,
  activeMasterId,
  onSelectMaster,
  onChangeSetting,
  onRandomizeSeed,
  onReset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: InspectorPanelProps) {
  const [isNamingPreset, setIsNamingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');

  const handleSaveSubmit = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSaveCustomPreset(trimmed);
    setPresetName('');
    setIsNamingPreset(false);
  };

  return (
    <aside
      className="w-full lg:w-[376px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-[#E3E0D8] flex flex-col lg:max-h-[calc(100vh-57px)]"
      aria-label="Настройки стиля, кисти и цвета"
    >
      {/* Segmented 3-Tab Switcher */}
      <div className="px-4 pt-4 pb-3 border-b border-[#ECE9E2]">
        <div
          className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#F1EFEA]"
          role="tablist"
          aria-label="Разделы настроек"
        >
          {(
            [
              { id: 'masters', label: 'Мастера' },
              { id: 'brush', label: 'Мазки' },
              { id: 'color', label: 'Палитра' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(tab.id)}
                className={`py-2 px-2 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-[#1A1917] shadow-xs'
                    : 'text-[#666158] hover:text-[#1A1917]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable tab content */}
      <div className="flex-1 overflow-y-auto studio-scroll px-5 py-4 space-y-5">
        {activeTab === 'masters' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] text-[#69645B] leading-relaxed">
                Выберите манеру художника — параметры кисти и палитры можно доработать вручную.
              </p>
            </div>

            <div className="space-y-2.5">
              {masters.map((master) => {
                const isActive = activeMasterId === master.id;
                return (
                  <div
                    key={master.id}
                    className={`group relative rounded-xl border transition-colors ${
                      isActive
                        ? 'border-[#1E3A68] bg-[#F7F9FC]'
                        : 'border-[#E6E3DC] bg-white hover:border-[#C8C3B8]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectMaster(master)}
                      className="w-full text-left p-3.5 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div
                            className="text-[20px] font-semibold leading-tight text-[#1A1917]"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            {master.name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#757067]">
                            <span>{master.period}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{master.years}</span>
                          </div>
                        </div>
                        {isActive && (
                          <span className="mt-0.5 text-[#1E3A68] shrink-0" aria-label="Выбран">
                            <Check className="w-4 h-4" />
                          </span>
                        )}
                      </div>

                      <p className="mt-2 text-[12px] leading-relaxed text-[#555048]">
                        {master.description}
                      </p>

                      {/* Authentic 5-swatch oil pigment strip */}
                      <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-sm">
                        {master.swatches.map((hex, idx) => (
                          <span
                            key={`${master.id}-${idx}`}
                            className="flex-1"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </button>

                    {master.isCustom && (
                      <button
                        type="button"
                        onClick={() => onDeleteCustomPreset(master.id)}
                        className="absolute top-3 right-3 p-1 rounded text-[#8A8377] hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                        title="Удалить сохранённый стиль"
                        aria-label={`Удалить стиль ${master.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Save custom style */}
            <div className="pt-2 border-t border-[#ECE9E2]">
              {!isNamingPreset ? (
                <button
                  type="button"
                  onClick={() => setIsNamingPreset(true)}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-[13px] font-medium text-[#1E3A68] bg-[#F3F6FA] hover:bg-[#E7EEF7] rounded-lg transition-colors cursor-pointer"
                >
                  <BookmarkPlus className="w-4 h-4" aria-hidden="true" />
                  Сохранить текущие настройки как стиль
                </button>
              ) : (
                <div className="space-y-2">
                  <label
                    htmlFor="custom-preset-name"
                    className="block text-[12px] font-medium text-[#4A463F]"
                  >
                    Название нового стиля
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="custom-preset-name"
                      type="text"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveSubmit();
                        if (e.key === 'Escape') setIsNamingPreset(false);
                      }}
                      placeholder="Например: Вечер на Волге"
                      maxLength={32}
                      autoFocus
                      className="flex-1 min-w-0 px-3 py-2 text-[13px] bg-white border border-[#CFCBC1] rounded-lg focus:outline-none focus:border-[#1E3A68]"
                    />
                    <button
                      type="button"
                      onClick={handleSaveSubmit}
                      disabled={!presetName.trim()}
                      className="px-3 py-2 text-[13px] font-medium text-white bg-[#1E3A68] hover:bg-[#162D52] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Сохранить
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'brush' && (
          <div className="space-y-5">
            {/* Brush Medium */}
            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-[#69645B]">Тип мазка</div>
              <div className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-[#F1EFEA]">
                {BRUSH_SHAPE_OPTIONS.map((opt) => {
                  const active = settings.brushShape === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeSetting('brushShape', opt.id)}
                      className={`py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white text-[#1E3A68] shadow-xs'
                          : 'text-[#625D54] hover:text-[#1A1917]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Flow Field */}
            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-[#69645B]">Направление мазков</div>
              <div className="flex flex-wrap gap-1.5">
                {FLOW_MODE_OPTIONS.map((opt) => {
                  const active = settings.flowMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeSetting('flowMode', opt.id)}
                      className={`px-2.5 py-1.5 text-[12px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#1E3A68] text-white border-[#1E3A68]'
                          : 'bg-white text-[#4E4A43] border-[#DDD9D0] hover:border-[#B8B2A6]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[#ECE9E2] pt-4 space-y-3.5">
              <div className="text-[12px] font-semibold text-[#69645B]">Геометрия кисти</div>

              <StudioSlider
                label="Размер кисти"
                value={settings.brushSize}
                defaultValue={defaultsForMaster.brushSize}
                min={4}
                max={32}
                step={1}
                formatValue={(v) => `${v} px`}
                onChange={(v) => onChangeSetting('brushSize', v)}
              />

              <StudioSlider
                label="Длина мазка"
                value={settings.strokeLength}
                defaultValue={defaultsForMaster.strokeLength}
                min={0.4}
                max={3.2}
                step={0.05}
                formatValue={(v) => `${v.toFixed(2)}×`}
                onChange={(v) => onChangeSetting('strokeLength', v)}
              />

              <StudioSlider
                label="Изгиб мазка"
                value={settings.curvature}
                defaultValue={defaultsForMaster.curvature}
                min={0}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('curvature', v)}
              />

              <StudioSlider
                label="Плотность покрытия"
                value={settings.density}
                defaultValue={defaultsForMaster.density}
                min={30}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('density', v)}
              />
            </div>

            <div className="border-t border-[#ECE9E2] pt-4 space-y-3.5">
              <div className="text-[12px] font-semibold text-[#69645B]">Ритм и слои</div>

              <StudioSlider
                label="Угол наклона"
                value={settings.angleOffset}
                defaultValue={defaultsForMaster.angleOffset}
                min={-90}
                max={90}
                step={1}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v}°`}
                onChange={(v) => onChangeSetting('angleOffset', v)}
              />

              <StudioSlider
                label="Свобода (разброс углов)"
                value={settings.angleJitter}
                defaultValue={defaultsForMaster.angleJitter}
                min={0}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('angleJitter', v)}
              />

              <StudioSlider
                label="Многослойность"
                value={settings.layers}
                defaultValue={defaultsForMaster.layers}
                min={1}
                max={4}
                step={1}
                formatValue={(v) => `${v} ${v === 1 ? 'слой' : v < 5 ? 'слоя' : 'слоёв'}`}
                onChange={(v) => onChangeSetting('layers', v)}
              />

              <StudioSlider
                label="Сохранение деталей"
                value={settings.detailPreservation}
                defaultValue={defaultsForMaster.detailPreservation}
                min={0}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('detailPreservation', v)}
              />
            </div>

            <div className="border-t border-[#ECE9E2] pt-4 space-y-3.5">
              <div className="text-[12px] font-semibold text-[#69645B]">Материальность</div>

              <StudioSlider
                label="Рельеф краски (импасто)"
                value={settings.impasto}
                defaultValue={defaultsForMaster.impasto}
                min={0}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('impasto', v)}
              />

              <StudioSlider
                label="Фактура холста"
                value={settings.canvasTexture}
                defaultValue={defaultsForMaster.canvasTexture}
                min={0}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('canvasTexture', v)}
              />
            </div>
          </div>
        )}

        {activeTab === 'color' && (
          <div className="space-y-5">
            {/* Palette Grid */}
            <div className="space-y-2.5">
              <div className="text-[12px] font-semibold text-[#69645B]">Палитра пигментов</div>
              <div className="grid grid-cols-2 gap-2">
                {PALETTE_PRESETS.map((pal) => {
                  const active = settings.paletteId === pal.id;
                  const swatches =
                    pal.id === 'custom'
                      ? [settings.customShadowColor, '#7E7F8C', settings.customHighlightColor]
                      : pal.swatches;
                  return (
                    <button
                      key={pal.id}
                      type="button"
                      onClick={() => onChangeSetting('paletteId', pal.id)}
                      className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#1E3A68] bg-[#F6F8FC]'
                          : 'border-[#E6E3DC] bg-white hover:border-[#C5C0B5]'
                      }`}
                    >
                      <div className="flex h-3 w-full overflow-hidden rounded-xs mb-1.5">
                        {swatches.map((hex, idx) => (
                          <span
                            key={`${pal.id}-${idx}`}
                            className="flex-1"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <div className="text-[12px] font-semibold text-[#1A1917] leading-tight truncate">
                        {pal.name}
                      </div>
                    </button>
                  );
                })}
              </div>

              {settings.paletteId === 'custom' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[#E3E0D8] bg-[#FAF9F6] cursor-pointer">
                    <span className="text-[12px] font-medium text-[#3C3933]">Тени</span>
                    <input
                      type="color"
                      value={settings.customShadowColor}
                      onChange={(e) => onChangeSetting('customShadowColor', e.target.value)}
                      className="w-7 h-5 border-0 bg-transparent cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[#E3E0D8] bg-[#FAF9F6] cursor-pointer">
                    <span className="text-[12px] font-medium text-[#3C3933]">Света</span>
                    <input
                      type="color"
                      value={settings.customHighlightColor}
                      onChange={(e) => onChangeSetting('customHighlightColor', e.target.value)}
                      className="w-7 h-5 border-0 bg-transparent cursor-pointer"
                    />
                  </label>
                </div>
              )}

              {settings.paletteId !== 'original' && (
                <div className="pt-1">
                  <StudioSlider
                    label="Сила тонирования гаммой"
                    value={settings.paletteStrength}
                    defaultValue={defaultsForMaster.paletteStrength}
                    min={0}
                    max={100}
                    step={1}
                    formatValue={(v) => `${v}%`}
                    onChange={(v) => onChangeSetting('paletteStrength', v)}
                  />
                </div>
              )}
            </div>

            <div className="border-t border-[#ECE9E2] pt-4 space-y-3.5">
              <div className="text-[12px] font-semibold text-[#69645B]">Оптика цвета</div>

              <StudioSlider
                label="Оптическое дробление мазков"
                value={settings.brokenColor}
                defaultValue={defaultsForMaster.brokenColor}
                min={0}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('brokenColor', v)}
              />

              <StudioSlider
                label="Цветные тени (кобальт / лиловый)"
                value={settings.shadowTint}
                defaultValue={defaultsForMaster.shadowTint}
                min={0}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('shadowTint', v)}
              />

              <StudioSlider
                label="Солнечное сияние светов"
                value={settings.highlightGlow}
                defaultValue={defaultsForMaster.highlightGlow}
                min={0}
                max={100}
                step={1}
                formatValue={(v) => `${v}%`}
                onChange={(v) => onChangeSetting('highlightGlow', v)}
              />
            </div>

            <div className="border-t border-[#ECE9E2] pt-4 space-y-3.5">
              <div className="text-[12px] font-semibold text-[#69645B]">Баланс и тон</div>

              <StudioSlider
                label="Теплота света"
                value={settings.temperature}
                defaultValue={defaultsForMaster.temperature}
                min={-100}
                max={100}
                step={1}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v}`}
                onChange={(v) => onChangeSetting('temperature', v)}
              />

              <StudioSlider
                label="Сдвиг оттенка"
                value={settings.hueShift}
                defaultValue={defaultsForMaster.hueShift}
                min={-180}
                max={180}
                step={1}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v}°`}
                onChange={(v) => onChangeSetting('hueShift', v)}
              />

              <StudioSlider
                label="Насыщенность"
                value={settings.saturation}
                defaultValue={defaultsForMaster.saturation}
                min={-50}
                max={100}
                step={1}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v}%`}
                onChange={(v) => onChangeSetting('saturation', v)}
              />

              <StudioSlider
                label="Светлота"
                value={settings.exposure}
                defaultValue={defaultsForMaster.exposure}
                min={-40}
                max={40}
                step={1}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v}`}
                onChange={(v) => onChangeSetting('exposure', v)}
              />

              <StudioSlider
                label="Контраст"
                value={settings.contrast}
                defaultValue={defaultsForMaster.contrast}
                min={-40}
                max={60}
                step={1}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v}`}
                onChange={(v) => onChangeSetting('contrast', v)}
              />
            </div>
          </div>
        )}
      </div>

      {/* Bottom Sticky Action Footer */}
      <div className="px-4 py-3 border-t border-[#E3E0D8] bg-[#FAF9F6] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className="p-2 rounded-lg text-[#4A463F] hover:bg-[#ECEAE4] disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
            title="Отменить (Ctrl+Z)"
            aria-label="Отменить изменение"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            className="p-2 rounded-lg text-[#4A463F] hover:bg-[#ECEAE4] disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
            title="Повторить (Ctrl+Y)"
            aria-label="Повторить изменение"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRandomizeSeed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#3C3933] bg-white border border-[#D8D4CB] hover:bg-[#F3F1EC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Перераспределить мазки кисти"
          >
            <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
            Другой расклад
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#5E5950] hover:text-[#1A1917] hover:bg-[#ECEAE4] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Сбросить к параметрам выбранного мастера"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Сброс
          </button>
        </div>
      </div>
    </aside>
  );
}
