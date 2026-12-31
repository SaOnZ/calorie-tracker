import { useState } from "react";
import { cheer, type Data } from "../app.tsx";
import { api } from "../api.ts";
import { CalorieChart, WeightChart } from "../charts.tsx";
import { localDate, macroSplit, NUTRIENT_GUIDES, streak, targetFor, targetOn, topFoods, total } from "../core.ts";
import { RealBurn } from "./RealBurn.tsx";

const dateDaysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDate(d);
};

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
  const waterGoal = data.water_goal_ml || NUTRIENT_GUIDES.water_ml;

  const bars = Array.from({ length: range }, (_, n) => {
    const date = dateDaysAgo(range - 1 - n);
    return { date, kcal: total(data.meals.filter((m) => m.local_date === date).flatMap((m) => m.items), "kcal"), target: targetFor(data.targets, date) };
  });

  // 7-day nutrition balance
  const last7 = Array.from({ length: 7 }, (_, n) => dateDaysAgo(6 - n));
  const last7Set = new Set(last7);
  const last7Meals = data.meals.filter((m) => last7Set.has(m.local_date));
  const last7Items = last7Meals.flatMap((m) => m.items);
  const loggedDays7 = new Set(last7Meals.map((m) => m.local_date)).size || 1;
  const avgSplit = macroSplit(last7Items);
  const avgP = Math.round(total(last7Items, "protein") / loggedDays7);
  const avgC = Math.round(total(last7Items, "carbs") / loggedDays7);
  const avgF = Math.round(total(last7Items, "fat") / loggedDays7);
  const avgFib = Math.round((total(last7Items, "fibre") / loggedDays7) * 10) / 10;
  const avgSug = Math.round(total(last7Items, "sugar") / loggedDays7);
  const avgSod = Math.round(total(last7Items, "sodium") / loggedDays7);
  const water7 = data.water.filter((w) => last7Set.has(w.local_date) && w.ml > 0);
  const avgWater = water7.length ? Math.round(water7.reduce((s, w) => s + w.ml, 0) / water7.length) : 0;

  // Meal timing split across last 7 days
  const slotTotals = (["Breakfast", "Lunch", "Dinner", "Snack"] as const).map((slot) => ({
    slot,
    kcal: total(last7Meals.filter((m) => m.type === slot).flatMap((m) => m.items), "kcal"),
  }));
  const slotSum = slotTotals.reduce((s, x) => s + x.kcal, 0) || 1;
  const slotColors: Record<string, string> = { Breakfast: "#f59e0b", Lunch: "#7c3aed", Dinner: "#db2777", Snack: "#0d9488" };

  // Top foods across last 14 days
  const last14Set = new Set(Array.from({ length: 14 }, (_, n) => dateDaysAgo(13 - n)));
  const top = topFoods(data.meals.filter((m) => last14Set.has(m.local_date)), 4);

  // Positive consistency badges (never rewards eating less)
  const hydratedDays = data.water.filter((w) => w.ml >= waterGoal).length;
  const mealDates = [...new Set(data.meals.map((m) => m.local_date))];
  const proteinDays = mealDates.filter((date) => {
    const goalP = targetOn(data.targets, date)?.protein_g;
    if (!goalP) return false;
    return total(data.meals.filter((m) => m.local_date === date).flatMap((m) => m.items), "protein") >= goalP;
  }).length;

  const badges: [string, string, boolean][] = [
    ["🔥", "7-day streak", days >= 7],
    ["🥩", "Protein ×5", proteinDays >= 5],
    ["⚖️", "8 weigh-ins", weights.length >= 8],
    ["💧", "Hydrated ×7", hydratedDays >= 7],
    ["📸", "50 photo logs", photos >= 50],
    ["🎯", "Goal weight", !!goal && !!now && now <= goal],
  ];

  return <>
    <h1>Insights</h1>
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
        <table><tbody>{[...weights].reverse().map((w) => <tr key={w.local_date}><td>{w.local_date}: {w.kg} kg</td><td>
          <button className="link" onClick={async () => {
            if (!confirm(`Delete the weigh-in for ${w.local_date}?`)) return;
            try { await api(`weights/${w.local_date}`, "DELETE"); setError(""); await reload(); }
            catch (e) { setError((e as Error).message); }
          }}>Delete</button></td></tr>)}</tbody></table>
      </details>}
    </div>

    <h2><span>Food &amp; nutrition balance</span><span>7-day avg</span></h2>
    {last7Meals.length > 0 ? <>
      <div className="card">
        <b>Weekly macro &amp; nutrient balance</b>
        <div className="split-bar" style={{ background: "var(--line)", height: 10, margin: "8px 0" }}>
          <i style={{ width: `${avgSplit.protein}%`, background: "var(--pro)" }} />
          <i style={{ width: `${avgSplit.carbs}%`, background: "var(--carb)" }} />
          <i style={{ width: `${avgSplit.fat}%`, background: "var(--fat)" }} />
        </div>
        <div className="row-wrap" style={{ marginBottom: 8 }}>
          <span className="tag pro">Protein {avgSplit.protein}% · {avgP}g/day</span>
          <span className="tag neutral">Carbs {avgSplit.carbs}% · {avgC}g</span>
          <span className="tag sug">Fat {avgSplit.fat}% · {avgF}g</span>
        </div>
        <table><tbody>
          <tr><td>🥬 Avg Fibre (guide {NUTRIENT_GUIDES.fibre_g} g)</td><td className={avgFib >= NUTRIENT_GUIDES.fibre_g ? "ok" : ""}>{avgFib} g</td></tr>
          <tr><td>🍬 Avg Sugar (guide ≤{NUTRIENT_GUIDES.sugar_g} g)</td><td className={avgSug > NUTRIENT_GUIDES.sugar_g ? "warn" : "ok"}>{avgSug} g</td></tr>
          <tr><td>🧂 Avg Sodium (guide ≤{NUTRIENT_GUIDES.sodium_mg} mg)</td><td className={avgSod > NUTRIENT_GUIDES.sodium_mg ? "warn" : "ok"}>{avgSod} mg</td></tr>
          <tr><td>💧 Avg Water (goal {(waterGoal / 1000).toFixed(1)} L)</td><td style={{ color: "var(--water)" }}>{avgWater ? `${(avgWater / 1000).toFixed(2)} L` : "not logged"}</td></tr>
        </tbody></table>
      </div>

      <div className="card">
        <b>Meal timing split (calories by slot)</b>
        <div className="split-bar" style={{ background: "var(--line)", height: 12, margin: "8px 0" }}>
          {slotTotals.map((s) => <i key={s.slot} style={{ width: `${(s.kcal / slotSum) * 100}%`, background: slotColors[s.slot] }} />)}
        </div>
        <div className="row-wrap tiny">
          {slotTotals.map((s) => <span key={s.slot}>{s.slot} {Math.round((s.kcal / slotSum) * 100)}%</span>)}
        </div>
      </div>
    </> : <div className="card mute">Log meals to see your 7-day nutrition balance and meal timing split.</div>}

    {top.length > 0 && <div className="card">
      <b>Top foods (last 14 days)</b>
      <table><tbody>
        {top.map((f) => <tr key={f.name}>
          <td>{f.name} <span className="tiny">({f.count}×)</span></td>
          <td className="tiny">{f.avgKcal} kcal · {f.avgProtein}g P{f.avgFibre > 0 ? ` · ${f.avgFibre}g fib` : ""}{f.avgSugar >= 12 ? ` · ${f.avgSugar}g sug` : ""}</td>
        </tr>)}
      </tbody></table>
    </div>}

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
    <h2><span>Badges</span><span>Consistency only</span></h2>
    <div className="badges">{badges.map(([icon, label, on]) => <div key={label} className={on ? "" : "locked"}><span aria-hidden="true">{icon}</span>{label}{on ? "" : " 🔒"}</div>)}</div>
  </>;
}
