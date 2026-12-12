import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { clampSideWidth, readSideWidth, saveSideWidth, SIDE_STEP, sideWidthRange } from '../lib/side-width';

/** The panel width the user chose, clamped to what fits in the reader right now. */
export function useSideWidth(reader: RefObject<HTMLElement | null>) {
  const [chosen, setChosen] = useState<number | null>(() => readSideWidth());
  const [total, setTotal] = useState(0);

  useEffect(() => {
    const node = reader.current;
    if (!node) return;
    const update = () => setTotal(node.getBoundingClientRect().width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [reader]);

  const width = chosen !== null && total > 0 ? clampSideWidth(chosen, total) : null;
  return { width, total, setChosen };
}

interface ResizerProps {
  side: RefObject<HTMLElement | null>;
  reader: RefObject<HTMLElement | null>;
  total: number;
  width: number | null;
  onChange: (width: number | null) => void;
}

const viewportWidth = () => (typeof window === 'undefined' ? 1280 : window.innerWidth);

/** A drag handle on the panel's left edge. Mouse, touch, pen and arrow keys all work. */
export function SideResizer({ side, reader, total, width, onChange }: ResizerProps) {
  const drag = useRef<{ id: number; startX: number; startWidth: number; next: number; frame: number } | null>(null);
  const current = () => width ?? side.current?.getBoundingClientRect().width ?? 0;
  const { min, max } = sideWidthRange(total || viewportWidth());

  const finish = () => {
    const state = drag.current;
    if (!state) return;
    cancelAnimationFrame(state.frame);
    drag.current = null;
    reader.current?.removeAttribute('data-resizing');
    onChange(state.next);
    saveSideWidth(state.next);
  };

  useEffect(() => () => {
    if (drag.current) cancelAnimationFrame(drag.current.frame);
    reader.current?.removeAttribute('data-resizing');
  }, [reader]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = current();
    drag.current = { id: event.pointerId, startX: event.clientX, startWidth: start, next: start, frame: 0 };
    reader.current?.setAttribute('data-resizing', '');
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    // Dragging left widens the panel.
    state.next = clampSideWidth(state.startWidth + state.startX - event.clientX, total || viewportWidth());
    cancelAnimationFrame(state.frame);
    state.frame = requestAnimationFrame(() => onChange(state.next));
  };

  const set = (next: number | null) => {
    const value = next === null ? null : clampSideWidth(next, total || viewportWidth());
    onChange(value);
    saveSideWidth(value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? SIDE_STEP * 4 : SIDE_STEP;
    if (event.key === 'ArrowLeft') set(current() + step);
    else if (event.key === 'ArrowRight') set(current() - step);
    else if (event.key === 'Home') set(min);
    else if (event.key === 'End') set(max);
    else if (event.key === 'Enter' || event.key === 'Escape') set(null);
    else return;
    event.preventDefault();
  };

  const shown = Math.round(current());
  return (
    <div
      className="side-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize paper tools. Arrow keys change the width, Enter resets it."
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={shown || undefined}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onDoubleClick={() => set(null)}
      onKeyDown={onKeyDown}
    />
  );
}
