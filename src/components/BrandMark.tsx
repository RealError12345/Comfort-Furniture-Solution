import React from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES = { sm: 'w-8 h-8 rounded-[10px]', md: 'w-9 h-9 rounded-xl', lg: 'w-11 h-11 rounded-xl' } as const;

/** Comfort Furniture Solution monogram: a bronze tile with a line-drawn armchair. */
export const BrandMark: React.FC<BrandMarkProps> = ({ size = 'md', className = '' }) => (
  <span
    aria-hidden="true"
    className={`${SIZES[size]} saas-gradient-accent inline-flex items-center justify-center shrink-0 shadow-[0_6px_16px_-6px_rgba(138,90,43,0.55)] ring-1 ring-inset ring-white/15 ${className}`}
  >
    <svg viewBox="0 0 24 24" className="w-[58%] h-[58%] text-on-solid" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 11V8.5A3.5 3.5 0 0 1 8.5 5h7A3.5 3.5 0 0 1 19 8.5V11" />
      <path d="M3 13.5a2 2 0 0 1 4 0V16h10v-2.5a2 2 0 0 1 4 0V19H3z" />
      <path d="M6 19v2M18 19v2" />
    </svg>
  </span>
);
