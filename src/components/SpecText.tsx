import React from 'react';
import { parseSpecLine } from '../utils/specLine';

/** One specification line on the printable invoice: spaced out, with a bold heading. */
export const SpecText: React.FC<{ line: string }> = ({ line }) => {
  const spec = parseSpecLine(line);
  if (!spec) return <p className="font-body text-[11.5px] text-on-surface mt-2">{line}</p>;
  return (
    <div
      className={`mt-2 font-body text-[11.5px] leading-relaxed ${spec.key ? 'rounded border-l-4 border-primary bg-surface-container-low px-2 py-1' : ''}`}
      style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
    >
      <span className="block font-bold uppercase tracking-wide text-[10px] text-primary">{spec.label}</span>
      <span className={`whitespace-pre-line text-on-surface ${spec.key ? 'font-semibold text-[12px]' : ''}`}>{spec.value}</span>
    </div>
  );
};
