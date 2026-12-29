import React, { useCallback, useEffect, useRef } from 'react';

/** On phones: a swipeable row where side cards sit back in depth. Wider screens use `className`'s grid. */
export const DepthCarousel: React.FC<{ className: string; children: React.ReactNode }> = ({ className, children }) => {
  const ref = useRef<HTMLDivElement>(null);

  const paint = useCallback(() => {
    const track = ref.current;
    if (!track) return;
    const flat =
      !window.matchMedia('(max-width: 639px)').matches ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const box = track.getBoundingClientRect();
    const middle = box.left + box.width / 2;
    for (const card of Array.from(track.children) as HTMLElement[]) {
      const r = card.getBoundingClientRect();
      const off = Math.max(-1, Math.min(1, (r.left + r.width / 2 - middle) / box.width));
      const far = Math.abs(off);
      card.style.transform = flat ? '' : `perspective(800px) rotateY(${-off * 14}deg) scale(${1 - far * 0.14})`;
      card.style.opacity = flat ? '' : String(1 - far * 0.4);
    }
  }, []);

  useEffect(paint);
  useEffect(() => {
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  }, [paint]);

  return (
    <div ref={ref} onScroll={paint} className={`cf-depth ${className}`}>
      {children}
    </div>
  );
};
