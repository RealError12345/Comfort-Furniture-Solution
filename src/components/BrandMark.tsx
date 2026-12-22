import React from 'react';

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
      <svg viewBox="0 0 64 64" width="100%" height="100%" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g transform="translate(0 2)">
          {[
            { stroke: BRAND_GOLD, w: 6.4 },
            { stroke: BRAND_PURPLE, w: 3.6 },
          ].map((p, i) => (
            <g key={i} stroke={p.stroke} strokeWidth={p.w}>
              {/* headboard */}
              <path d="M20 29V15a3 3 0 0 1 3-3h18a3 3 0 0 1 3 3v14" />
              {/* pillows */}
              <path d="M25 24v-3a1.5 1.5 0 0 1 1.5-1.5H30a1.5 1.5 0 0 1 1.5 1.5v3M32.5 24v-3a1.5 1.5 0 0 1 1.5-1.5h3.5A1.5 1.5 0 0 1 39 21v3" strokeWidth={p.w * 0.62} />
              {/* mattress rail with legs */}
              <path d="M13 50V34a3 3 0 0 1 3-3h32a3 3 0 0 1 3 3v16" />
              <path d="M13 41h38" />
            </g>
          ))}
        </g>
      </svg>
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
