import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const stillPreferred = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts a whole number such as "BDT 4,022,200" up to its value. Other text is shown unchanged. */
export const CountUp: React.FC<{ value: React.ReactNode }> = ({ value }) => {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const match = /^(BDT )?(\d[\d,]*)(%?)$/.exec(text);
  const target = match ? Number(match[2].replace(/,/g, '')) : 0;
  const [current, setCurrent] = useState<number | null>(null);
  const last = useRef(0);

  useEffect(() => {
    const from = last.current;
    last.current = target;
    if (!target || from === target || stillPreferred()) return;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 700);
      setCurrent(k < 1 ? Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3))) : null);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      last.current = from;
      setCurrent(null);
    };
  }, [target]);

  if (!match || current === null) return <>{value}</>;
  return <>{`${match[1] || ''}${current.toLocaleString('en-US')}${match[3]}`}</>;
};

/** Menu marker that glides to the selected item. Place it inside a relatively positioned <nav>. */
export const NavGlide: React.FC = () => {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const marker = ref.current;
    const nav = marker?.parentElement;
    if (!marker || !nav) return;
    const item = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!item) {
      marker.style.height = '0px';
      return;
    }
    marker.style.top = `${item.offsetTop + 8}px`;
    marker.style.left = `${Math.max(0, item.offsetLeft - 12)}px`;
    marker.style.height = `${Math.max(0, item.offsetHeight - 16)}px`;
  });
  return <span ref={ref} aria-hidden="true" className="cf-nav-glide" />;
};

/** Large animated tick shown when an invoice is finalized. Never blocks taps. */
export const SuccessTick: React.FC = () => (
  <svg className="cf-tick no-print" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="48" />
    <path d="M28 52 L44 67 L73 36" />
  </svg>
);
