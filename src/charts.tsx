import type { Weight } from "./app.tsx";

type Bar = { date: string; kcal: number; target: number | null };
const day = (date: string) => Number(date.slice(8));

// Invisible hit area, larger than the mark, for touch, mouse and keyboard.
const Hit = ({ x, w, text, pick }: { x: number; w: number; text: string; pick: (t: string) => void }) =>
  <rect x={x} y={0} width={w} height={130} fill="transparent" tabIndex={0} role="img" aria-label={text} onClick={() => pick(text)} onPointerEnter={() => pick(text)} onFocus={() => pick(text)} />;

export function WeightChart({ weights, goal, pick }: { weights: Weight[]; goal: number | null; pick: (t: string) => void }) {
  const values = [...weights.map((w) => w.kg), ...(goal ? [goal] : [])];
  const lo = Math.floor(Math.min(...values)) - 1, hi = Math.ceil(Math.max(...values)) + 1;
  const x = (n: number) => 30 + n * (286 / Math.max(1, weights.length - 1));
  const y = (v: number) => 10 + ((hi - v) / (hi - lo)) * 110;
  const width = Math.min(28, 286 / weights.length);
  return (
    <svg className="chart" viewBox="0 0 330 140">
      {[lo, Math.round((lo + hi) / 2), hi].map((v) => <g key={v}><line x1="30" x2="320" y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x="0" y={y(v) + 3}>{v}</text></g>)}
      {goal && <><line x1="30" x2="320" y1={y(goal)} y2={y(goal)} stroke="var(--mute)" strokeDasharray="4 4" /><text x="320" y={y(goal) - 4} textAnchor="end">goal {goal}</text></>}
      <polyline points={weights.map((w, n) => `${x(n)},${y(w.kg)}`).join(" ")} fill="none" stroke="var(--weight)" strokeWidth="2" />
      {weights.map((w, n) => <g key={w.local_date}><circle cx={x(n)} cy={y(w.kg)} r="4" fill="var(--weight)" stroke="var(--card)" strokeWidth="2" /><Hit x={x(n) - width / 2} w={width} text={`${w.local_date}: ${w.kg} kg`} pick={pick} /></g>)}
    </svg>
  );
}

export function CalorieChart({ bars, pick }: { bars: Bar[]; pick: (t: string) => void }) {
  const max = Math.max(...bars.map((b) => Math.max(b.kcal, b.target ?? 0)), 1) * 1.1;
  const w = 290 / bars.length, y = (v: number) => 120 - (v / max) * 110;
  return <>
    <svg className="chart" viewBox="0 0 330 140">
      {bars.map((b, n) => {
        const x = 30 + n * w + 1, bw = w - 2, top = y(b.kcal), r = Math.min(4, (120 - top) / 2), over = b.target !== null && b.kcal > b.target;
        return <g key={b.date}>
          {b.kcal > 0 && <path d={`M${x} 120V${top + r}q0-${r} ${r}-${r}h${bw - 2 * r}q${r} 0 ${r} ${r}V120z`} fill={over ? "var(--warn)" : "var(--acc)"} />}
          {over && <text x={x + bw / 2} y={top - 3} textAnchor="middle">▲</text>}
          <text x={x + bw / 2} y="134" textAnchor="middle">{day(b.date)}</text>
          {b.target && <line x1={x - 1} x2={x + bw + 1} y1={y(b.target)} y2={y(b.target)} stroke="var(--ink)" strokeDasharray="4 3" />}
          <Hit x={x} w={bw} text={`${b.date}: ${b.kcal ? `${b.kcal} kcal${over ? ", over" : ""}` : "nothing logged"} ${b.target ? `(target ${b.target})` : "(no target)"}`} pick={pick} />
        </g>;
      })}
      {bars.at(-1)!.target && <text x="0" y={y(bars.at(-1)!.target!) + 3}>{bars.at(-1)!.target}</text>}
    </svg>
    <div className="mute">Dashed line is your target. ▲ marks a day over it.</div>
  </>;
}
