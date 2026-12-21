import { Eraser, PenLine, Redo2, Trash2, Undo2 } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';

interface FreehandDrawingCanvasProps {
  initialDataUrl?: string;
  defaultSample?: 'bed' | 'sofa';
  onChange: (dataUrl: string) => void;
  heightClass?: string;
  drawLabel?: string;
}

export const FreehandDrawingCanvas: React.FC<FreehandDrawingCanvasProps> = ({
  initialDataUrl,
  defaultSample,
  onChange,
  heightClass = 'h-80',
  drawLabel = 'Pen',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [history, setHistory] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const isDrawingRef = useRef(false);

  const drawDefaultSketch = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    if (defaultSample === 'bed') {
      ctx.strokeStyle = '#1B365D';
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.25, h * 0.18, w * 0.5, h * 0.62);
      ctx.strokeRect(w * 0.25, h * 0.18, w * 0.5, h * 0.14);
      ctx.fillStyle = '#006A63';
      ctx.font = '12px monospace';
      ctx.fillText('72" W × 84" L (Tufted Headboard 48" H)', w * 0.27, h * 0.9);
    } else if (defaultSample === 'sofa') {
      ctx.strokeStyle = '#1B365D';
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.22, h * 0.22, w * 0.38, h * 0.24);
      ctx.strokeRect(w * 0.6, h * 0.22, w * 0.16, h * 0.52);
      ctx.fillStyle = '#006A63';
      ctx.font = '12px monospace';
      ctx.fillText('112" W × 68" Left Chaise', w * 0.24, h * 0.86);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    const w = parent?.clientWidth || 680;
    const h = parent?.clientHeight || 300;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (initialDataUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        setHistory([canvas.toDataURL()]);
      };
      img.src = initialDataUrl;
    } else {
      drawDefaultSketch(ctx, w, h);
      const snap = canvas.toDataURL();
      setHistory([snap]);
      onChange(snap);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pushSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const snap = canvas.toDataURL();
    setHistory((prev) => [...prev.slice(-29), snap]);
    setRedoStack([]);
    onChange(snap);
  };

  const restoreImage = (src: string) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      onChange(src);
    };
    img.src = src;
  };

  const handleUndo = () => {
    if (history.length <= 1) return;
    const popped = history[history.length - 1];
    const nextHist = history.slice(0, -1);
    setHistory(nextHist);
    setRedoStack((r) => [...r, popped]);
    restoreImage(nextHist[nextHist.length - 1]);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setHistory((h) => [...h, next]);
    restoreImage(next);
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    pushSnapshot();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    isDrawingRef.current = true;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.strokeStyle = tool === 'eraser' ? '#FFFFFF' : '#1B365D';
    ctx.lineWidth = tool === 'eraser' ? 16 : 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    pushSnapshot();
  };

  return (
    <div className="border border-outline overflow-hidden">
      <div className="bg-surface px-4 py-2 border-b border-outline-variant flex flex-wrap items-center justify-between gap-3">
        <span className="font-label text-label-md text-primary tracking-wider">Drawing</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTool('pen')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-label text-label-sm ${
              tool === 'pen'
                ? 'bg-primary text-on-primary'
                : 'border border-outline-variant bg-surface text-on-surface hover:bg-surface-container-low'
            }`}
          >
            <PenLine className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
            <span>{drawLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('eraser')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-label text-label-sm ${
              tool === 'eraser'
                ? 'bg-primary text-on-primary'
                : 'border border-outline-variant bg-surface text-on-surface hover:bg-surface-container-low'
            }`}
          >
            <Eraser className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
            <span>Eraser</span>
          </button>
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length <= 1}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant bg-surface text-on-surface font-label text-label-sm hover:bg-surface-container-low disabled:opacity-40"
          >
            <Undo2 className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant bg-surface text-on-surface font-label text-label-sm hover:bg-surface-container-low disabled:opacity-40"
          >
            <Redo2 className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
            <span>Redo</span>
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant bg-surface text-error font-label text-label-sm hover:bg-error-container/40"
          >
            <Trash2 className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>
      <div className="bg-surface p-2">
        <div className={`relative w-full ${heightClass} bg-surface overflow-hidden`}>
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full h-full cursor-crosshair touch-none"
          />
        </div>
      </div>
    </div>
  );
};

interface SignaturePadProps {
  label: string;
  strokeColor?: string;
  initialDataUrl?: string;
  onChange: (dataUrl: string) => void;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({
  label,
  strokeColor = '#1B365D',
  initialDataUrl,
  onChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    canvas.width = parent?.clientWidth || 260;
    canvas.height = parent?.clientHeight || 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (initialDataUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = initialDataUrl;
    }
  }, [initialDataUrl]);

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    activeRef.current = true;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const handleUp = () => {
    if (!activeRef.current) return;
    activeRef.current = false;
    if (canvasRef.current) onChange(canvasRef.current.toDataURL());
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    onChange('');
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="bg-surface border border-outline-variant rounded h-16 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
          className="w-full h-full cursor-crosshair touch-none"
        />
      </div>
      <div className="flex items-center justify-between">
        <span className="font-label text-label-sm text-on-surface">{label}</span>
        <button
          type="button"
          onClick={handleClear}
          className="font-label text-label-sm text-secondary hover:underline"
        >
          Clear
        </button>
      </div>
    </div>
  );
};
