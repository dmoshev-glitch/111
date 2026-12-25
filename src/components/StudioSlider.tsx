import type { CSSProperties } from 'react';

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (value: number) => string;
  onChange: (value: number) => void;
  defaultValue?: number;
  hint?: string;
}

export function StudioSlider({
  label,
  value,
  min,
  max,
  step = 1,
  formatValue,
  onChange,
  defaultValue,
  hint,
}: StudioSliderProps) {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const display = formatValue ? formatValue(value) : `${value}`;

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <label
          className="text-[13px] font-medium text-[#2A2825] select-none cursor-pointer"
          title={hint ?? (defaultValue !== undefined ? 'Двойной клик для сброса значения' : undefined)}
          onDoubleClick={() => {
            if (defaultValue !== undefined) onChange(defaultValue);
          }}
        >
          {label}
        </label>
        <span className="text-[12px] font-medium text-[#69645B] tabular-nums shrink-0">
          {display}
        </span>
      </div>
      <input
        type="range"
        className="studio-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--slider-pct': `${pct}%` } as CSSProperties}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
}
