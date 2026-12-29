import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const stillPreferred = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts a whole number such as "BDT 4,022,200" up to its value. Other text is shown unchanged. */
export const CountUp: React.FC<{ value: React.ReactNode }> = ({ value }) => {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const match = /^(BDT )?(\d[\d,]*)(\.\d{2})?(%?)$/.exec(text);
  const target = match ? Number(match[2].replace(/,/g, '')) : 0;
  const [current, setCurrent] = useState<number | null>(null);
  const last = useRef(0);

  useLayoutEffect(() => {
    const from = last.current;
    last.current = target;
    if (from === target || stillPreferred()) return;
    setCurrent(from);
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
  return <>{`${match[1] || ''}${current.toLocaleString('en-US')}${match[4]}`}</>;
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

/** "SOLD" stamp on finalizing, map pin on attendance check-in. Never blocks taps. */
export const Celebration: React.FC<{ message: string | null }> = ({ message }) => {
  if (message && /^Invoice .+ finalized —/.test(message)) {
    return (
      <div className="cf-fx no-print" aria-hidden="true">
        <span className="cf-ripple" />
        <span className="cf-stamp">SOLD</span>
      </div>
    );
  }
  if (message && /^Attendance recorded/.test(message)) {
    return (
      <div className="cf-fx no-print" aria-hidden="true">
        <span className="cf-ripple" />
        <span className="cf-ripple cf-ripple-late" />
        <svg className="cf-pin" viewBox="0 0 48 60">
          <path d="M24 58C10 40 4 32 4 22a20 20 0 0 1 40 0c0 10-6 18-20 36Z" />
          <path className="cf-check" d="M14 22l7 7 13-14" />
        </svg>
      </div>
    );
  }
  if (message && /^Payment recorded/.test(message)) {
    return (
      <div className="cf-fx no-print" aria-hidden="true">
        <svg className="cf-coins" viewBox="0 0 100 120">
          {[38, 58, 48].map((x, i) => (
            <circle key={x} className="cf-coin" style={{ animationDelay: `${i * 0.18}s` }} cx={x} cy={64} r={13} />
          ))}
          <path d="M14 70h72v36a8 8 0 0 1-8 8H22a8 8 0 0 1-8-8Z" />
        </svg>
      </div>
    );
  }
  if (message && /delivery status updated to Delivered/i.test(message)) {
    return (
      <div className="cf-fx no-print" aria-hidden="true">
        <span className="cf-ripple" />
        <svg className="cf-shield" viewBox="0 0 60 68">
          <path pathLength={100} d="M30 3 55 12v20c0 17-11 28-25 33C16 60 5 49 5 32V12Z" />
          <path className="cf-check" d="M18 33l9 9 17-18" />
        </svg>
      </div>
    );
  }
  return null;
};

/**
 * Closes the space a removed item leaves behind. Returns a restore function (call it after the
 * removal, or if the removal fails), or null if this item is already being removed.
 */
export async function collapse(el: Element | null): Promise<(() => void) | null> {
  const none = () => undefined;
  if (!(el instanceof HTMLElement) || stillPreferred()) return none;
  if (el.dataset.collapsing) return null;
  el.dataset.collapsing = '1';
  const flights: Animation[] = [];
  const timing: KeyframeAnimationOptions = { duration: 280, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' };
  if (el.tagName === 'TR') {
    // Table rows cannot shrink, so the rows underneath slide up over the gap.
    for (let next = el.nextElementSibling; next; next = next.nextElementSibling) {
      flights.push(next.animate([{ translate: '0 0' }, { translate: `0 ${-el.offsetHeight}px` }], timing));
    }
  } else {
    const own = getComputedStyle(el);
    const parent = el.parentElement ? getComputedStyle(el.parentElement) : null;
    let from: Keyframe;
    let to: Keyframe;
    if (parent?.display === 'grid' && parent.gridTemplateColumns.split(' ').length > 1) {
      from = { scale: '1', opacity: 1 };
      to = { scale: '0.6', opacity: 0 };
    } else if (parent?.display === 'flex' && parent.flexDirection === 'row') {
      from = { flexBasis: `${el.offsetWidth}px`, minWidth: `${el.offsetWidth}px`, opacity: 1, overflow: 'hidden', marginRight: own.marginRight };
      to = { flexBasis: '0px', minWidth: '0px', opacity: 0, overflow: 'hidden', borderLeftWidth: '0px', borderRightWidth: '0px', marginRight: `${-(parseFloat(parent.columnGap) || 0)}px` };
    } else {
      from = { height: `${el.offsetHeight}px`, opacity: 1, overflow: 'hidden', paddingTop: own.paddingTop, paddingBottom: own.paddingBottom, marginBottom: own.marginBottom };
      to = { height: '0px', opacity: 0, overflow: 'hidden', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px', marginBottom: `${-(parseFloat(parent?.rowGap || '') || 0)}px` };
    }
    flights.push(el.animate([from, to], timing));
  }
  await new Promise((done) => window.setTimeout(done, 280));
  return () => {
    flights.forEach((flight) => flight.cancel());
    delete el.dataset.collapsing;
  };
}

/** Folds a deleted draft's card or row away. Call the returned function once the delete has finished. */
export async function foldAway(invoiceId: string): Promise<() => void> {
  if (stillPreferred()) return () => undefined;
  const flights = Array.from(document.querySelectorAll(`[data-invoice-row="${invoiceId}"]`)).map((el) =>
    el.animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: 'perspective(600px) rotateX(70deg) scale(0.92)', opacity: 0.7, offset: 0.5 },
        { transform: 'translateY(60px) rotate(6deg) scale(0.6)', opacity: 0 },
      ],
      { duration: 500, easing: 'ease-in', fill: 'forwards' }
    )
  );
  // A hidden copy (phone or computer layout) may never finish, so do not wait longer than the animation.
  await new Promise((done) => window.setTimeout(done, 500));
  const rows = Array.from(document.querySelectorAll(`[data-invoice-row="${invoiceId}"]`));
  const restores = await Promise.all(rows.map((row) => collapse(row)));
  return () => {
    restores.forEach((restore) => restore?.());
    flights.forEach((flight) => flight.cancel());
  };
}

/** Tapping an invoice makes its card grow into the invoice page. Decoration only. */
export const CardGrow: React.FC = () => {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      // Invoice cards are buttons; table rows on computers are <tr> elements.
      const card = (event.target as Element).closest('main tr, main button, main [role="button"]');
      if (!card || stillPreferred() || !/(CFS|DRAFT)-/.test(card.textContent || '')) return;
      const from = card.getBoundingClientRect();
      let tries = 0;
      const grow = () => {
        const title = document.querySelector('header h1')?.textContent || '';
        const main = document.querySelector('main');
        // The invoice page may still be loading, so look again for about a second.
        if (!main || !/^(CFS-|DRAFT-|Edit invoice)/.test(title)) {
          if (++tries < 20) window.setTimeout(grow, 50);
          return;
        }
        const to = main.getBoundingClientRect();
        const ghost = document.createElement('div');
        ghost.className = 'cf-grow';
        document.body.appendChild(ghost);
        const box = (left: number, top: number, width: number, height: number) => ({
          left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
        });
        ghost.animate(
          [
            { ...box(from.left, from.top, from.width, from.height), opacity: 1 },
            { ...box(to.left, Math.max(0, to.top), to.width, window.innerHeight - Math.max(0, to.top)), opacity: 0 },
          ],
          { duration: 450, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
        ).onfinish = () => ghost.remove();
      };
      window.setTimeout(grow, 50);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  return null;
};

/** A bed and a sofa that draw themselves, then fill with colour. */
export const FurnitureArt: React.FC = () => (
  <svg className="cf-art" viewBox="0 0 220 80" aria-hidden="true">
    <path pathLength={100} d="M8 72V20h8v30h82v22M16 62h82M20 50V40h22v10M46 50V42h52v8" />
    <path pathLength={100} d="M122 72v-8h-6V44h14v8V28h62v24-8h14v20h-6v8M130 52h62M130 64h62M161 28v24" />
  </svg>
);

/** A small parcel arcs from the tapped button into the invoice total. */
export const FlyToInvoice: React.FC = () => {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const button = (event.target as Element).closest('button');
      if (!button || stillPreferred()) return;
      const picked = button.closest('#other-product-picker');
      if (!picked && !button.textContent?.includes('Save and Continue to Invoice Summary')) return;
      const count = () => document.querySelectorAll('article[id^="other-item-"]').length;
      const before = count();
      const { clientX: x, clientY: y } = event;
      window.setTimeout(() => {
        const total = document.querySelector<HTMLElement>('[data-invoice-total]');
        if (!total || (picked && count() <= before)) return;
        const box = total.getBoundingClientRect();
        const toX = box.left + box.width / 2;
        const toY = Math.min(window.innerHeight - 30, Math.max(30, box.top + box.height / 2));
        const parcel = document.createElement('span');
        parcel.className = 'cf-parcel';
        document.body.appendChild(parcel);
        const flight = parcel.animate(
          [
            { transform: `translate(${x}px, ${y}px) scale(1.3)` },
            { transform: `translate(${(x + toX) / 2}px, ${Math.min(y, toY) - 90}px) rotate(180deg)`, offset: 0.5 },
            { transform: `translate(${toX}px, ${toY}px) scale(0.4) rotate(360deg)` },
          ],
          { duration: 700, easing: 'ease-in-out' }
        );
        flight.onfinish = () => {
          parcel.remove();
          total.animate([{ scale: 1 }, { scale: 1.12 }, { scale: 1 }], { duration: 300 });
        };
      }, picked ? 150 : 600);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  return null;
};
