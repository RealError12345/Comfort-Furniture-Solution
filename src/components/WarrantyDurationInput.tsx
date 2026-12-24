import React from 'react';
import { NumberInput } from './NumberInput';
import { ShieldCheck } from 'lucide-react';
import { SelectField } from './ui';
import { WARRANTY_OPTIONS, formatWarrantyLabel } from '../utils/otherProducts';
import {
  MAX_WARRANTY_YEARS,
  combineWarrantyYearsMonths,
  splitWarrantyMonths,
} from '../utils/warranty';

interface WarrantyDurationInputProps {
  totalMonths: number;
  onChange: (nextTotalMonths: number) => void;
  itemLabel: string;
  disabled?: boolean;
  title?: string;
  compact?: boolean;
}

export const WarrantyDurationInput: React.FC<WarrantyDurationInputProps> = ({
  totalMonths,
  onChange,
  itemLabel,
  disabled = false,
  title = 'Warranty Duration (Years & Months)',
  compact = false,
}) => {
  const safeTotal =
    typeof totalMonths === 'number' && Number.isFinite(totalMonths)
      ? Math.max(0, Math.round(totalMonths))
      : 0;
  const { years, months } = splitWarrantyMonths(safeTotal);
  const matchingPreset = WARRANTY_OPTIONS.some((opt) => opt.months === safeTotal);
  const selectValue = matchingPreset ? String(safeTotal) : 'custom';

  const handleYearsChange = (raw: string) => {
    if (disabled) return;
    const parsed = raw.trim() === '' ? 0 : parseInt(raw, 10);
    const nextYears = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    onChange(combineWarrantyYearsMonths(nextYears, months));
  };

  const handleMonthsChange = (raw: string) => {
    if (disabled) return;
    const parsed = raw.trim() === '' ? 0 : parseInt(raw, 10);
    const nextMonths = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    onChange(combineWarrantyYearsMonths(years, nextMonths));
  };

  const handlePresetChange = (value: string) => {
    if (disabled || value === 'custom') return;
    const parsed = parseInt(value, 10);
    if (!Number.isNaN(parsed)) {
      onChange(Math.max(0, parsed));
    }
  };

  return (
    <div
      className={`rounded-2xl border border-primary-border bg-primary-container/40 ${
        compact ? 'p-3' : 'p-3.5'
      } flex flex-col gap-2.5 w-full max-w-full min-w-0`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-on-surface">
          <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>{title}</span>
        </span>
        <span
          data-testid={`warranty-summary-${itemLabel}`}
          className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold tabular-nums ${
            safeTotal > 0
              ? 'bg-primary-container text-on-primary-container'
              : 'bg-surface-container-high text-on-surface-variant'
          }`}
        >
          {formatWarrantyLabel(safeTotal)}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
        <label className="sm:col-span-4 flex flex-col gap-1 min-w-0">
          <span className="text-[11px] font-semibold text-on-surface-variant">Years</span>
          <div className="relative flex items-center">
            <NumberInput
              min={0}
              max={MAX_WARRANTY_YEARS}
              step={1}
              disabled={disabled}
              aria-label={`Warranty Years for ${itemLabel}`}
              value={years}
              onChange={(e) => handleYearsChange(e.target.value)}
              className="w-full h-9 rounded-xl border border-outline bg-surface-container-low pl-3 pr-11 font-mono text-[13px] font-semibold text-on-surface tabular-nums focus:border-primary focus:outline-none disabled:bg-surface-container disabled:text-on-surface-variant"
            />
            <span className="absolute right-2.5 text-[11px] font-medium text-on-surface-variant pointer-events-none">
              yrs
            </span>
          </div>
        </label>

        <label className="sm:col-span-4 flex flex-col gap-1 min-w-0">
          <span className="text-[11px] font-semibold text-on-surface-variant">Months</span>
          <div className="relative flex items-center">
            <NumberInput
              min={0}
              max={11}
              step={1}
              disabled={disabled}
              aria-label={`Warranty Months for ${itemLabel}`}
              value={months}
              onChange={(e) => handleMonthsChange(e.target.value)}
              className="w-full h-9 rounded-xl border border-outline bg-surface-container-low pl-3 pr-11 font-mono text-[13px] font-semibold text-on-surface tabular-nums focus:border-primary focus:outline-none disabled:bg-surface-container disabled:text-on-surface-variant"
            />
            <span className="absolute right-2.5 text-[11px] font-medium text-on-surface-variant pointer-events-none">
              mos
            </span>
          </div>
        </label>

        <label className="sm:col-span-4 flex flex-col gap-1 min-w-0">
          <span className="text-[11px] font-semibold text-on-surface-variant">Quick Preset</span>
          <SelectField
            className="!h-9"
            disabled={disabled}
            aria-label={`Warranty Preset for ${itemLabel}`}
            value={selectValue}
            onChange={(e) => handlePresetChange(e.target.value)}
          >
            {!matchingPreset && <option value="custom">Custom ({formatWarrantyLabel(safeTotal)})</option>}
            {WARRANTY_OPTIONS.map((opt) => (
              <option key={opt.months} value={String(opt.months)}>
                {opt.label}
              </option>
            ))}
          </SelectField>
        </label>
      </div>
    </div>
  );
};
