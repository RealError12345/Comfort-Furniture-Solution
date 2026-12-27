import React, { useState } from 'react';
import { TrendPoint } from '../../utils/analytics/engine';
import { formatNumber } from '../../data/seedData';

const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** Rounds the axis maximum up to a tidy 1 / 2 / 2.5 / 5 / 10 × 10ⁿ value. */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

/** Grouped bars: revenue billed vs payments collected for each period bucket. */
export const TrendChart: React.FC<{ points: TrendPoint[] }> = ({ points }) => {
  const [active, setActive] = useState<number | null>(null);
  const W = 760;
  const H = 260;
  const pad = { l: 54, r: 10, t: 12, b: 32 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const max = niceMax(Math.max(0, ...points.flatMap((p) => [p.revenue, p.collected])));
  const n = Math.max(points.length, 1);
  const gw = plotW / n;
  const bw = Math.max(2, Math.min(22, gw * 0.36));
  const labelEvery = Math.max(1, Math.ceil(n / 12));
  const y = (v: number) => pad.t + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const shown = active !== null ? points[active] : null;

  return (
    <div>
      <p className="min-h-[20px] text-[12.5px] text-on-surface-variant mb-2" aria-live="polite">
        {shown ? (
          <>
            <span className="font-semibold text-on-surface">{shown.label}</span> · Billed{' '}
            <span className="font-mono tabular-nums text-on-surface">{formatNumber(shown.revenue, 0)}</span> · Collected{' '}
            <span className="font-mono tabular-nums text-on-surface">{formatNumber(shown.collected, 0)}</span> · {shown.invoices} invoice
            {shown.invoices === 1 ? '' : 's'}
          </>
        ) : (
          'Hover or tap a bar for details'
        )}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Revenue billed and payments collected over time">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--outline-variant)" strokeWidth="1" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--on-surface-variant)">
              {compact(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const cx = pad.l + gw * i + gw / 2;
          const isActive = active === i;
          return (
            <g
              key={p.key}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onClick={() => setActive(i)}
              tabIndex={0}
              role="listitem"
              aria-label={`${p.label}: billed ${formatNumber(p.revenue, 0)}, collected ${formatNumber(p.collected, 0)}`}
              style={{ outline: 'none', cursor: 'pointer' }}
            >
              <rect x={pad.l + gw * i} y={pad.t} width={gw} height={plotH} fill={isActive ? 'var(--surface-container)' : 'transparent'} rx="4" />
              <rect className="cf-bar" x={cx - bw - 1} y={y(p.revenue)} width={bw} height={Math.max(0, pad.t + plotH - y(p.revenue))} rx="2" fill="var(--primary)" />
              <rect className="cf-bar" x={cx + 1} y={y(p.collected)} width={bw} height={Math.max(0, pad.t + plotH - y(p.collected))} rx="2" fill="var(--success)" />
              {i % labelEvery === 0 && (
                <text x={cx} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--on-surface-variant)">
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export interface BarItem {
  key: string;
  label: React.ReactNode;
  value: number;
  valueLabel: React.ReactNode;
  sub?: React.ReactNode;
}

/** Horizontal ranking bars (products, categories). */
export const BarList: React.FC<{ items: BarItem[]; emptyText: string }> = ({ items, emptyText }) => {
  if (items.length === 0) return <p className="text-[13px] text-on-surface-variant py-6 text-center">{emptyText}</p>;
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="flex flex-col gap-3.5">
      {items.map((it) => (
        <li key={it.key} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] font-medium text-on-surface truncate min-w-0">{it.label}</span>
            <span className="text-[12.5px] font-mono tabular-nums text-on-surface shrink-0">{it.valueLabel}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-container overflow-hidden" role="presentation">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max((it.value / max) * 100, it.value > 0 ? 2 : 0)}%` }} />
          </div>
          {it.sub && <p className="text-[11.5px] text-on-surface-variant">{it.sub}</p>}
        </li>
      ))}
    </ul>
  );
};

const TONE_BG: Record<string, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
  info: 'bg-primary',
  neutral: 'bg-subtle',
};

/** One stacked bar + legend for a status distribution. */
export const StatusBar: React.FC<{ items: Array<{ label: string; count: number; tone: string }>; emptyText?: string }> = ({ items, emptyText = 'No data in this period.' }) => {
  const total = items.reduce((s, i) => s + i.count, 0);
  if (total === 0) return <p className="text-[13px] text-on-surface-variant py-3">{emptyText}</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-3 rounded-full overflow-hidden bg-surface-container" role="img" aria-label={items.map((i) => `${i.label}: ${i.count}`).join(', ')}>
        {items
          .filter((i) => i.count > 0)
          .map((i) => (
            <div key={i.label} className={TONE_BG[i.tone] || 'bg-subtle'} style={{ width: `${(i.count / total) * 100}%` }} title={`${i.label}: ${i.count}`} />
          ))}
      </div>
      <ul className="flex flex-col gap-1.5">
        {items.map((i) => (
          <li key={i.label} className="flex items-center justify-between text-[12.5px]">
            <span className="inline-flex items-center gap-2 text-on-surface">
              <span className={`w-2.5 h-2.5 rounded-sm ${TONE_BG[i.tone] || 'bg-subtle'}`} />
              {i.label}
            </span>
            <span className="tabular-nums text-on-surface-variant">
              <span className="font-semibold text-on-surface">{i.count}</span> · {Math.round((i.count / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};
