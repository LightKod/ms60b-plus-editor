// One effect parameter: a pair/group of buttons for named choices, a knob for everything else.
import { useEffect, useRef, useState } from "preact/hooks";
import { parseValue, valueText, type Param } from "../effects";

type Props = { param: Param; value: number; onChange: (value: number) => void };

export function Control(props: Props) {
  const { map } = props.param;
  const named = map.maxNumerical === undefined && map.values.length <= 4;
  return named ? <Choice {...props} /> : <Knob {...props} />;
}

function Choice({ param, value, onChange }: Props) {
  return (
    <div class="control choice" role="group" aria-label={param.label}>
      <span class="control-label">{param.label}</span>
      <div class="segments">
        {param.map.values.map((_, i) =>
          <button key={i} aria-pressed={i === value} onClick={() => onChange(i)}>{valueText(param.map, i)}</button>)}
      </div>
    </div>
  );
}

const START = 135, SWEEP = 270;
const point = (degrees: number, r: number) => {
  const a = degrees * Math.PI / 180;
  return `${(32 + r * Math.cos(a)).toFixed(2)} ${(32 + r * Math.sin(a)).toFixed(2)}`;
};
const arc = (from: number, to: number) => `M ${point(from, 27)} A 27 27 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, 27)}`;

function Knob({ param, value, onChange }: Props) {
  const { map, label } = param;
  const max = map.max;
  const [typing, setTyping] = useState<string>();
  const drag = useRef<{ y: number; value: number; frame: number } | undefined>(undefined);
  const knob = useRef<HTMLDivElement>(null);
  const set = (v: number) => onChange(Math.min(max, Math.max(0, Math.round(v))));
  const latest = useRef({ value, set });
  latest.current = { value, set };

  // Scrolling only turns a knob that has focus, so it never hijacks the page.
  useEffect(() => {
    const el = knob.current!;
    const wheel = (e: WheelEvent) => {
      if (document.activeElement !== el) return;
      e.preventDefault();
      latest.current.set(latest.current.value - Math.sign(e.deltaY));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const angle = START + SWEEP * (max ? Math.min(value, max) / max : 0);
  const text = valueText(map, value);
  // Values after the numbers are note lengths, hard to hit by turning.
  const firstNote = map.maxNumerical === undefined ? -1 : map.maxNumerical + 1;
  const hasNotes = firstNote > 0 && map.values[firstNote]?.trim().startsWith("&#");

  const key = (e: KeyboardEvent) => {
    const big = Math.max(1, Math.round(max / 10));
    const next: Record<string, number> = {
      ArrowUp: value + 1, ArrowRight: value + 1, ArrowDown: value - 1, ArrowLeft: value - 1,
      PageUp: value + big, PageDown: value - big, Home: 0, End: max,
    };
    if (e.key in next) { e.preventDefault(); set(next[e.key]); }
    else if (e.key === "Enter") { e.preventDefault(); setTyping(text); }
  };
  const finish = () => {
    if (typing !== undefined && typing !== text) {
      const v = parseValue(map, typing);
      if (v !== undefined) onChange(v);
    }
    setTyping(undefined);
  };

  return (
    <div class="control">
      <span class="control-label">{label}</span>
      <div ref={knob} class="knob" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={max}
        aria-valuenow={value} aria-valuetext={text}
        title="Drag up or down. Hold Shift for fine steps. Double-click for the default."
        onKeyDown={key}
        onDblClick={() => map.default !== undefined && onChange(map.default)}
        onPointerDown={e => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, value, frame: 0 };
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d) return;
          const perPixel = e.shiftKey ? 0.2 : Math.max(max / 180, 0.05);
          d.value = Math.min(max, Math.max(0, d.value + (d.y - e.clientY) * perPixel));
          d.y = e.clientY;
          // At most one message per frame, so the pedal keeps up.
          if (!d.frame) d.frame = requestAnimationFrame(() => { d.frame = 0; latest.current.set(d.value); });
        }}
        onPointerUp={() => { drag.current = undefined; }}
        onPointerCancel={() => { drag.current = undefined; }}>
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path class="track" d={arc(START, START + SWEEP)} />
          {angle > START + 1 && <path class="fill" d={arc(START, angle)} />}
          <circle class="cap" cx="32" cy="32" r="19" />
          <path class="pointer" d={`M ${point(angle, 9)} L ${point(angle, 17)}`} />
        </svg>
      </div>
      {typing === undefined
        ? <button class="value" title="Click to type a value" aria-label={`${label}: ${text}. Type a value`} onClick={() => setTyping(text)}>{text}</button>
        : <input class="value" value={typing} aria-label={`${label} value`} ref={el => { if (el && document.activeElement !== el) { el.focus(); el.select(); } }}
            onInput={e => setTyping(e.currentTarget.value)} onBlur={finish}
            onKeyDown={e => { if (e.key === "Enter") finish(); else if (e.key === "Escape") setTyping(undefined); }} />}
      {hasNotes &&
        <select class="notes" aria-label={`${label}: follow tempo`} value={value >= firstNote ? value : ""}
          onChange={e => e.currentTarget.value && onChange(Number(e.currentTarget.value))}>
          <option value="" disabled>Follow tempo…</option>
          {map.values.slice(firstNote).map((_, i) => <option key={i} value={firstNote + i}>{valueText(map, firstNote + i)}</option>)}
        </select>}
    </div>
  );
}
