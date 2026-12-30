import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { shortDay } from "../format";

/*
 * Daily line for the current period, with the previous period as a dashed
 * ghost on the same day positions. Hover or arrow keys move a readout; the
 * figures are also in an offscreen table for screen readers.
 */

const PAD = { top: 12, right: 12, bottom: 26, left: 52 };

export interface TrendChartProps {
  days: string[];
  current: number[];
  previous: number[];
  previousDays: string[];
  format: (n: number) => string;
  axisFormat: (n: number) => string;
  label: string;
}

/** A round number at or above `max`, for the top gridline. */
function niceMax(max: number) {
  if (max <= 0) return 1;
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= max) return m * step;
  return 10 * step;
}

export default function TrendChart({
  days,
  current,
  previous,
  previousDays,
  format,
  axisFormat,
  label,
}: TrendChartProps) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  // Drawn at the box's own width, so axis text stays readable on a phone instead of scaling down.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(800);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setW(Math.max(280, Math.round(entry.contentRect.width))),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const H = W < 520 ? 200 : 240;
  const top = niceMax(Math.max(0, ...current, ...previous));
  const n = days.length;
  const x = (i: number) =>
    PAD.left +
    (n <= 1
      ? (W - PAD.left - PAD.right) / 2
      : (i / (n - 1)) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - v / top) * (H - PAD.top - PAD.bottom);
  const path = (values: number[]) =>
    values
      .map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
      .join("");
  const area = n ? `${path(current)}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z` : "";
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * top);
  const labelDays =
    n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : days.map((_, i) => i);

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * W;
    const i = Math.round(
      ((px - PAD.left) / (W - PAD.left - PAD.right)) * (n - 1),
    );
    setActive(Math.min(n - 1, Math.max(0, i)));
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === "ArrowRight")
      setActive((i) => Math.min(n - 1, (i ?? -1) + 1));
    else if (event.key === "ArrowLeft")
      setActive((i) => Math.max(0, (i ?? n) - 1));
    else if (event.key === "Escape") setActive(null);
    else return;
    event.preventDefault();
  };

  const left = active === null ? 0 : (x(active) / W) * 100;
  return (
    <div ref={box} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full touch-none overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-[#8bb56e]"
        role="img"
        aria-labelledby={`${id}-t`}
        tabIndex={0}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setActive(null)}
        onKeyDown={key}
        onBlur={() => setActive(null)}
      >
        <title
          id={`${id}-t`}
        >{`${label} by day. Use the arrow keys to read each day.`}</title>
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(t)}
              y2={y(t)}
              stroke="#1b261b"
              strokeOpacity={t === 0 ? 0.18 : 0.07}
            />
            <text
              x={PAD.left - 8}
              y={y(t) + 4}
              textAnchor="end"
              fontSize="11"
              fill="#4a584a"
            >
              {axisFormat(t)}
            </text>
          </g>
        ))}
        {labelDays.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={H - 6}
            textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
            fontSize="11"
            fill="#4a584a"
          >
            {shortDay(days[i])}
          </text>
        ))}
        {previous.length === n && (
          <path
            d={path(previous)}
            fill="none"
            stroke="#1b261b"
            strokeOpacity={0.28}
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />
        )}
        <path d={area} fill="#8bb56e" fillOpacity={0.14} />
        <path
          d={path(current)}
          fill="none"
          stroke="#4a7333"
          strokeWidth={2.25}
          strokeLinejoin="round"
        />
        {active !== null && (
          <g>
            <line
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke="#1b261b"
              strokeOpacity={0.25}
            />
            <circle
              cx={x(active)}
              cy={y(current[active])}
              r={4.5}
              fill="#4a7333"
              stroke="white"
              strokeWidth={2}
            />
          </g>
        )}
      </svg>
      {active !== null && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 min-w-[11rem] rounded-xl bg-white px-3 py-2 text-xs shadow-[0_10px_30px_-12px_rgba(15,22,15,0.45)] ring-1 ring-[#1b261b]/10"
          style={{
            left: `${left}%`,
            transform: `translateX(${left > 60 ? "calc(-100% - 10px)" : "10px"})`,
          }}
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#4a584a]">
            {shortDay(days[active])}
          </p>
          <p className="mt-0.5 flex justify-between gap-4 font-semibold tabular-nums text-[#1b261b]">
            <span>{label}</span>
            <span>{format(current[active])}</span>
          </p>
          {previous.length === n && (
            <p className="flex justify-between gap-4 tabular-nums text-[#4a584a]">
              <span>{shortDay(previousDays[active])}</span>
              <span>{format(previous[active])}</span>
            </p>
          )}
        </div>
      )}
      <div className="sr-only">
        <table>
          <caption>{label} by day</caption>
          <thead>
            <tr>
              <th>Day</th>
              <th>{label}</th>
              <th>Same day, previous period</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d, i) => (
              <tr key={d}>
                <td>{d}</td>
                <td>{format(current[i])}</td>
                <td>{previous[i] === undefined ? "" : format(previous[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
