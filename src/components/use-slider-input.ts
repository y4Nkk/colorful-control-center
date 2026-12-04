import { useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from "react";
import { magnetAt } from "../lib/range-magnet";

interface SliderInput {
  min: number;
  max: number;
  step: number;
  value: number | null;
  magnetInterval?: number;
  vertical?: boolean;
  disabled: boolean;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  onCancel?: () => void;
}

interface Drag {
  pointerId: number;
  grabOffset: number;
  start: number | null;
  value: number | null;
  lastPosition?: number;
  magnet?: number;
}

type Gesture = Drag | "keyboard" | null;

const RANGE_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

function handleRangeKey(event: KeyboardEvent<HTMLInputElement>, gesture: Gesture, { disabled, value, min, max, onChange }: SliderInput) {
  if (!RANGE_KEYS.has(event.key)) return false;
  if (disabled || (gesture && gesture !== "keyboard")) {
    event.preventDefault();
    return false;
  }
  if (value === null) {
    event.preventDefault();
    onChange(event.key === "End" ? max : min);
  }
  return true;
}

function sampleDrag(drag: Drag, positionPx: number, start: number, length: number, { min, max, step, magnetInterval }: SliderInput) {
  const pixelsPerUnit = length / (max - min);
  const raw = min + (positionPx - drag.grabOffset - start) / pixelsPerUnit;
  drag.magnet = magnetInterval ? magnetAt(raw, pixelsPerUnit, drag.magnet, min, max, magnetInterval) : undefined;
  // Match the native range input's grid, including a fractional minimum.
  const position = Math.max(min, Math.min(max, drag.magnet ?? raw));
  const value = min + Math.round((position - min) / step) * step;
  return Math.max(min, Math.min(max, Number(value.toPrecision(15))));
}

function startDrag(pointerId: number, positionPx: number, start: number | null, startPx: number, length: number, thumb: number, min: number, max: number): Drag {
  if (start === null) return { pointerId, grabOffset: 0, start, value: start };
  const delta = positionPx - (startPx + (start - min) / (max - min) * length);
  const grabbed = Math.abs(delta) <= thumb / 2;
  return { pointerId, grabOffset: grabbed ? delta : 0, start, value: start, lastPosition: grabbed ? positionPx : undefined };
}

export function useSliderInput(options: SliderInput) {
  const { min, max, value, disabled, vertical, onChange, onCommit, onCancel } = options;
  const axis = vertical ? "clientY" : "clientX", edge = vertical ? "top" : "left", size = vertical ? "height" : "width";
  const input = useRef<HTMLInputElement>(null);
  const rail = useRef<HTMLSpanElement>(null);
  const gesture = useRef<Gesture>(null);
  const [dragging, setDragging] = useState(false);

  function cancel() {
    const active = gesture.current;
    if (!active) return;
    gesture.current = null;
    if (active !== "keyboard") setDragging(false);
    onCancel?.();
  }

  function update(drag: Drag, positionPx: number) {
    if (drag.lastPosition === positionPx) return;
    drag.lastPosition = positionPx;
    const bounds = rail.current?.getBoundingClientRect();
    if (!bounds?.[size] || max <= min) return;
    const next = sampleDrag(drag, positionPx, bounds[edge], bounds[size], options);
    if (next === drag.value) return;
    drag.value = next;
    onChange(next);
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    const field = input.current;
    const bounds = rail.current?.getBoundingClientRect();
    if (disabled || !event.isPrimary || event.button !== 0 || gesture.current || !field || !bounds?.[size] || max <= min) return;
    event.preventDefault();
    field.focus({ preventScroll: true });
    const thumb = field.getBoundingClientRect()[size] - bounds[size];
    const start = value === null ? null : field.valueAsNumber;
    const drag = startDrag(event.pointerId, event[axis], start, bounds[edge], bounds[size], thumb, min, max);
    gesture.current = drag;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    update(drag, event[axis]);
  }

  function handlePointer(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag === "keyboard" || drag.pointerId !== event.pointerId) return;
    if (disabled || event.type === "pointercancel" || event.type === "lostpointercapture") return cancel();
    update(drag, event[axis]);
    if (event.type !== "pointerup") return;
    gesture.current = null;
    setDragging(false);
    if (drag.value !== null && drag.value !== drag.start) onCommit?.(drag.value);
    else onCancel?.();
  }

  return {
    input, rail, dragging,
    pointer: { onPointerDown: begin, onPointerMove: handlePointer, onPointerUp: handlePointer,
      onPointerCancel: handlePointer, onLostPointerCapture: handlePointer },
    keyboard: {
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        if (disabled) return;
        (gesture.current === null ? onCommit ?? onChange : onChange)(event.currentTarget.valueAsNumber);
      },
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Escape") cancel();
        if (handleRangeKey(event, gesture.current, options) && onCommit) gesture.current = "keyboard";
      },
      onKeyUp: (event: KeyboardEvent<HTMLInputElement>) => {
        if (gesture.current !== "keyboard" || !RANGE_KEYS.has(event.key)) return;
        if (disabled) cancel();
        else {
          gesture.current = null;
          onCommit?.(event.currentTarget.valueAsNumber);
        }
      },
      onBlur: cancel,
    },
  };
}
