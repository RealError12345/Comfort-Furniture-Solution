import React from 'react';
import { LOGO_BED } from './logoData';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const PX = { sm: 32, md: 36, lg: 44, xl: 64 } as const;

// Brand colours taken from the shop's signage logo: deep aubergine frame, gold edge, warm cream wall.
export const BRAND_PURPLE = '#3B2A4F';
export const BRAND_GOLD = '#C9A25B';
export const BRAND_CREAM = '#F5ECD9';

/** Serif stack that echoes the logo's wordmark without loading an external font. */
export const BRAND_SERIF = "'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif";

/**
 * Comfort Furniture Solution mark, redrawn as vector from the shop's logo:
 * a square aubergine frame with a gold inner edge on cream, holding the bed icon.
 * The gold stroke is drawn first and slightly wider so the purple line gets the same
 * metallic edge as the real signage.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ size = 'md', className = '' }) => {
  const px = PX[size];
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 ${className}`}
      style={{
        width: px,
        height: px,
        borderRadius: Math.round(px * 0.16),
        background: `linear-gradient(145deg, #FBF4E3 0%, ${BRAND_CREAM} 55%, #E8DAB9 100%)`,
        boxShadow: `inset 0 0 0 ${px >= 56 ? 2.5 : 2}px ${BRAND_PURPLE}, inset 0 0 0 ${px >= 56 ? 4 : 3}px ${BRAND_GOLD}, 0 8px 20px -8px rgba(0,0,0,0.55)`,
      }}
    >
      <img
        src={LOGO_BED}
        alt=""
        draggable={false}
        style={{ width: '70%', height: 'auto', margin: 'auto' }}
      />
    </span>
  );
};

/** The logo is set in Title Case; settings may store the name in capitals. Only re-cases all-caps names. */
export const brandCase = (name: string): string =>
  name === name.toUpperCase() && /[A-Z]/.test(name)
    ? name.toLowerCase().replace(/(^|\s)([a-z])/g, (_, sp, ch) => sp + ch.toUpperCase())
    : name;

/** Mark + serif wordmark lockup, mark on the left of the shop name. */
export const BrandLockup: React.FC<{
  name: string;
  tagline?: string;
  size?: BrandMarkProps['size'];
  nameClassName?: string;
  taglineClassName?: string;
  className?: string;
}> = ({ name, tagline, size = 'md', nameClassName = '', taglineClassName = '', className = '' }) => (
  <div className={`flex items-center gap-3.5 min-w-0 ${className}`}>
    <BrandMark size={size} />
    <div className="min-w-0">
      <p className={`leading-tight truncate ${nameClassName}`} style={{ fontFamily: BRAND_SERIF }}>
        {name}
      </p>
      {tagline && <p className={taglineClassName}>{tagline}</p>}
    </div>
  </div>
);
