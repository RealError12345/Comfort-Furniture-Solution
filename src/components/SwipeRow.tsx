import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

const OPEN = 88;

/** Swipe left to reveal Delete; swipe most of the way to ask straight away. */
export const SwipeRow: React.FC<{ onDelete: () => void; children: React.ReactNode }> = ({ onDelete, children }) => {
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; from: number; to: number; on: boolean } | null>(null);
  const swiped = useRef(false);

  const end = (width: number, cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d?.on) return;
    if (!cancelled && -d.to > width * 0.6) {
      setX(0);
      onDelete();
    } else {
      setX(-d.to > OPEN / 2 ? -OPEN : 0);
    }
  };

  return (
    <div className="relative overflow-hidden rounded-2xl">
      {x < 0 && (
        <button
          type="button"
          onClick={() => {
            setX(0);
            onDelete();
          }}
          className="absolute inset-y-0 right-0 w-full flex items-center justify-end pr-6 bg-error text-on-solid text-[12px] font-semibold"
        >
          <span className="flex flex-col items-center gap-1">
            <Trash2 className="w-4 h-4" />
            Delete
          </span>
        </button>
      )}
      <div
        className={`relative grid ${dragging ? '' : 'transition-transform duration-200'}`}
        style={{ touchAction: 'pan-y', transform: x ? `translateX(${x}px)` : undefined }}
        onPointerDown={(e) => {
          swiped.current = false;
          if (e.button === 0) drag.current = { x: e.clientX, y: e.clientY, from: x, to: x, on: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.on) {
            if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) drag.current = null;
            if (Math.abs(dx) <= 8 || Math.abs(dx) <= Math.abs(dy)) return;
            d.on = true;
            swiped.current = true;
            setDragging(true);
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          d.to = Math.min(0, d.from + dx);
          setX(d.to);
        }}
        onPointerUp={(e) => end(e.currentTarget.offsetWidth, false)}
        onPointerCancel={(e) => end(e.currentTarget.offsetWidth, true)}
        onClickCapture={(e) => {
          // A swipe, or a tap on an open row, must not also open the invoice.
          if (swiped.current || x < 0) {
            e.preventDefault();
            e.stopPropagation();
            if (!swiped.current) setX(0);
            swiped.current = false;
          }
        }}
      >
        {children}
      </div>
    </div>
  );
};
