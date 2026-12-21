import { RefObject, useEffect, useRef } from 'react';

interface UseOutsideClickOptions {
  /** Close when the user presses the Escape key (default: true). */
  closeOnEscape?: boolean;
}

/**
 * Reusable outside-click and Escape key handler for search dropdowns,
 * autocomplete popovers, and floating search overlays.
 *
 * - Uses capture-phase `pointerdown`, `touchstart`, and `mousedown` listeners
 *   with deduplication so desktop mice, touchscreens, and mobile browsers all
 *   close immediately when tapping/clicking outside `containerRef`.
 * - Ignores any interaction whose target is inside `containerRef` so clicking
 *   the search input or selecting a dropdown option is never treated as outside.
 * - Cleans up all document event listeners automatically.
 */
export function useOutsideClick<T extends HTMLElement>(
  containerRef: RefObject<T | null>,
  isOpen: boolean,
  onClose: () => void,
  options: UseOutsideClickOptions = {}
) {
  const { closeOnEscape = true } = options;
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    let lastPointerOrTouchAt = 0;

    const handleOutsideTarget = (target: EventTarget | null) => {
      const container = containerRef.current;
      if (!container || !(target instanceof Node)) return;
      if (container.contains(target)) return;
      onCloseRef.current();
    };

    const handlePointerDown = (event: PointerEvent) => {
      lastPointerOrTouchAt = Date.now();
      handleOutsideTarget(event.target);
    };

    const handleTouchStart = (event: TouchEvent) => {
      lastPointerOrTouchAt = Date.now();
      handleOutsideTarget(event.target);
    };

    const handleMouseDown = (event: MouseEvent) => {
      if (Date.now() - lastPointerOrTouchAt < 500) return;
      handleOutsideTarget(event.target);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (closeOnEscape && event.key === 'Escape') {
        onCloseRef.current();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('touchstart', handleTouchStart, true);
    document.addEventListener('mousedown', handleMouseDown, true);
    if (closeOnEscape) {
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('touchstart', handleTouchStart, true);
      document.removeEventListener('mousedown', handleMouseDown, true);
      if (closeOnEscape) {
        document.removeEventListener('keydown', handleKeyDown);
      }
    };
  }, [containerRef, isOpen, closeOnEscape]);
}
