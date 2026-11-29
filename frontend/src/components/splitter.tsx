// Handles you drag to change a size: an edge (the DM screen's columns, a panel's width or
// height) or a corner (a panel's width and height at once, like a window's).

import { useRef, type PointerEvent as ReactPointerEvent } from "react";

/** Pointer handling for a handle: `move(dx, dy)` with how far the pointer is from where it was
 *  pressed; `start` and `end` around a drag. */
function useHandle({ start, move, end }: { start: () => void; move: (dx: number, dy: number) => void; end?: () => void }) {
  const at = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      start();
      at.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    onPointerMove: (e: ReactPointerEvent) => at.current && move(e.clientX - at.current.x, e.clientY - at.current.y),
    onPointerUp: () => {
      if (at.current) end?.();
      at.current = null;
    },
  };
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n)));

export function Splitter({ axis, start, onChange, min = 0, max = Infinity, invert = false, onRelease, onReset, className = "", label, title }: {
  /** "x" changes a width (drag sideways), "y" a height (drag up and down). */
  axis: "x" | "y";
  /** The size when a drag starts. */
  start: () => number;
  onChange: (size: number) => void;
  min?: number;
  /** The largest size; a function when it depends on the room there is at the time. */
  max?: number | (() => number);
  /** The size grows as the pointer moves left or up (a handle on the far side of what it sizes). */
  invert?: boolean;
  /** Called with the final size when the drag ends. */
  onRelease?: (size: number) => void;
  /** Double-click. */
  onReset?: () => void;
  className?: string;
  label?: string;
  title?: string;
}) {
  const drag = useRef({ size: 0, last: 0 });
  const handle = useHandle({
    start: () => {
      const size = start();
      drag.current = { size, last: size };
    },
    move: (dx, dy) => {
      const top = typeof max === "function" ? max() : max;
      drag.current.last = clamp(drag.current.size + (axis === "x" ? dx : dy) * (invert ? -1 : 1), min, top);
      onChange(drag.current.last);
    },
    end: () => onRelease?.(drag.current.last),
  });
  return (
    <div className={className} role="separator" aria-orientation={axis === "x" ? "vertical" : "horizontal"} aria-label={label} title={title}
      {...handle} onDoubleClick={onReset} />
  );
}

/** A corner handle: drag it to change a width and a height together. */
export function Corner({ start, onChange, onReset, className = "", label, title }: {
  /** The width and height when a drag starts. */
  start: () => [number, number];
  onChange: (width: number, height: number) => void;
  onReset?: () => void;
  className?: string;
  label?: string;
  title?: string;
}) {
  const from = useRef<[number, number]>([0, 0]);
  const handle = useHandle({
    start: () => (from.current = start()),
    move: (dx, dy) => onChange(clamp(from.current[0] + dx, 0, Infinity), clamp(from.current[1] + dy, 0, Infinity)),
  });
  return <div className={className} role="separator" aria-label={label} title={title} {...handle} onDoubleClick={onReset} />;
}
