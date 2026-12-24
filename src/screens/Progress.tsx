import { useState } from "react";
import { cheer, type Data } from "../app.tsx";
import { api } from "../api.ts";
import { CalorieChart, WeightChart } from "../charts.tsx";
import { localDate, streak, targetFor, total } from "../core.ts";
import { RealBurn } from "./RealBurn.tsx";

export function Progress({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const [range, setRange] = useState(7);
  const [weightTip, setWeightTip] = useState("Tap a point");
  const [calorieTip, setCalorieTip] = useState("Tap a bar");
  const [error, setError] = useState("");
  const { weights, goal_kg: goal } = data;
  const first = weights[0]?.kg, now = weights.at(-1)?.kg;
  const lost = first && now ? first - now : 0;
  const percent = first && now && goal && first > goal ? Math.max(0, Math.min(100, (lost / (first - goal)) * 100)) : 0;
  const days = streak(data.meals.map((m) => m.local_date), localDate(new Date()));
  const photos = data.meals.filter((m) => m.items.some((i) => i.source === "photo")).length;

  const bars = Array.from({ length: range }, (_, n) => {
    const d = new Date();
    d.setDate(d.getDate() - (range - 1 - n));
    const date = localDate(d);
    return { date, kcal: total(data.meals.filter((m) => m.local_date === date).flatMap((m) => m.items), "kcal"), target: targetFor(data.targets, date) };
  });

  const badges: [string, string, boolean][] = [
    ["🔥", "7-day streak", days >= 7], ["📸", "50 photo logs", photos >= 50], ["⚖️", "8 weigh-ins", weights.length >= 8],
    ["🏅", "First 2 kg", lost >= 2], ["💪", "30-day streak", days >= 30], ["🎯", "Goal weight", !!goal && !!now && now <= goal],
  ];

  return <>
    <h1>Progress</h1>
    <div className="hero">
      {!weights.length ? <p><b>Log your first weigh-in to start your trend.</b></p> : <>
        <b className="big">{lost >= 0 ? "−" : "+"}{Math.abs(lost).toFixed(1)} kg</b>
        <div>since you started{goal && now ? ` · ${Math.max(0, now - goal).toFixed(1)} kg to ${goal} kg` : ""}</div>
        {goal ? <><div className="bar"><i style={{ width: `${percent}%` }} /></div><small>{Math.round(percent)}% of the way</small></> : <small>Set a goal weight in Settings.</small>}
      </>}
    </div>
    <div className="card">
      <b>Weight (kg)</b>
      {weights.length > 0 && <><div className="tip" role="status">{weightTip}</div><WeightChart weights={weights} goal={goal} pick={setWeightTip} /></>}
      <form className="row wrap" onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        try {
          const entry = new FormData(form);
          await api("weights", "POST", { local_date: String(entry.get("date") || localDate(new Date())), kg: Number(entry.get("kg")) });
          form.reset();
          setError("");
          await reload();
          cheer("Weigh-in saved 💪");
        } catch (err) { setError((err as Error).message); }
      }}>
        <input name="kg" type="number" inputMode="decimal" step="0.1" min="20" max="400" required placeholder="Today's weight" aria-label="Today's weight in kg" />
        <button className="btn small">Log</button>
        <label className="wide">Date (leave empty for today)<input name="date" type="date" max={localDate(new Date())} /></label>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
      {weights.length > 0 && <details><summary className="mute">Correct or delete a weigh-in</summary>
        <p className="mute">To correct one, log it again with the same date.</p>
        <table><tbody>{weights.slice(-30).reverse().map((w) => <tr key={w.local_date}><td>{w.local_date}: {w.kg} kg</td><td>
          <button className="link" onClick={async () => {
            if (!confirm(`Delete the weigh-in for ${w.local_date}?`)) return;
            try { await api(`weights/${w.local_date}`, "DELETE"); setError(""); await reload(); }
            catch (e) { setError((e as Error).message); }
          }}>Delete</button></td></tr>)}</tbody></table>
      </details>}
    </div>
    <div className="card">
      <b>Calories vs target</b>
      <div className="seg">{[7, 14].map((n) => <button key={n} className={n === range ? "on" : ""} aria-pressed={n === range} onClick={() => setRange(n)}>{n} days</button>)}</div>
      <div className="tip" role="status">{calorieTip}</div>
      <CalorieChart bars={bars} pick={setCalorieTip} />
      <details><summary className="mute">Show as table</summary><table><tbody>
        {bars.map((b) => <tr key={b.date}><td>{b.date}</td><td>{b.kcal}{b.target ? ` / ${b.target}` : ""} kcal{b.target && b.kcal > b.target ? " (over)" : ""}</td></tr>)}
      </tbody></table></details>
    </div>
    <RealBurn data={data} />
    <h2>Badges</h2>
    <div className="badges">{badges.map(([icon, label, on]) => <div key={label} className={on ? "" : "locked"}><span aria-hidden="true">{icon}</span>{label}{on ? "" : " 🔒"}</div>)}</div>
  </>;
}
