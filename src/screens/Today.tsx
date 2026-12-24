import { useEffect, useState } from "react";
import type { Data } from "../app.tsx";
import { FLOOR, plan } from "../nutrition.ts";
import { localDate, streak, targetFor, targetOn, total, type Meal } from "../core.ts";

const ICONS = { Breakfast: "🌅", Lunch: "☀️", Dinner: "🌙", Snack: "🍪" };

export function Today({ data, onAdd, onOpen }: { data: Data; onAdd: () => void; onOpen: (meal: Meal) => void }) {
  const today = localDate(new Date());
  const meals = data.meals.filter((m) => m.local_date === today);
  const all = meals.flatMap((m) => m.items);
  const logged = new Set(data.meals.map((m) => m.local_date));
  const target = targetFor(data.targets, today), eaten = total(all, "kcal"), left = target === null ? null : target - eaten;
  const days = streak([...logged], today);
  const message = left === null ? "Logging only. No calorie target is set." : left < 0 ? "Over today. One day does not undo your progress." : meals.length ? "Logged and on track. Nice work!" : "Log a meal to keep your streak going 🔥";

  // Weight changes after the plan was made, so check the safety rules again.
  const kg = data.weights.at(-1)?.kg;
  const check = data.profile && kg ? plan(data.profile, kg, data.goal_kg) : null;
  const floor = FLOOR[data.profile?.sex ?? "female"];
  const reached = !!data.goal_kg && !!kg && kg <= data.goal_kg;
  const unsafe = target === null ? null
    : check?.no_target ? (target < check.tdee ? `${check.blocked} Check with your doctor that this target is right for you.` : null)
    // A small person can burn less than the floor, so maintenance itself is not flagged.
    : target < Math.min(floor, check ? check.tdee - 100 : floor) ? `Your target is below the ${floor} kcal minimum. Update your plan in Settings.`
    : check && (check.blocked || reached) && target < check.tdee - 100 ? `${check.blocked ?? "You reached your goal weight."} Update your plan in Settings.` // small weigh-in changes are not a deficit
    : null;

  const [ring, setRing] = useState(0);
  useEffect(() => { const t = setTimeout(() => setRing(target ? Math.min(1, eaten / target) : 0), 50); return () => clearTimeout(t); }, [eaten, target]);

  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const week = ["M", "T", "W", "T", "F", "S", "S"].map((letter, n) => {
    const d = new Date(monday);
    d.setDate(d.getDate() + n);
    return { letter, date: localDate(d) };
  });

  return <>
    <div className="row"><h1>Today</h1><b>🔥 {days} day streak</b></div>
    {unsafe && <p role="alert" className="error">{unsafe}</p>}
    <div className="hero">
      <div className="ring">
        <svg viewBox="0 0 190 190" aria-hidden="true"><circle cx="95" cy="95" r="80" stroke="#ffffff33" /><circle className="value" cx="95" cy="95" r="80" style={{ strokeDashoffset: 503 * (1 - ring) }} /></svg>
        {left === null ? <div><b>{eaten}</b>kcal eaten</div> : <div><b>{Math.abs(left)}</b>kcal {left < 0 ? "over" : "left"}<small>{eaten} of {target}</small></div>}
      </div>
      <p><b>{unsafe ? "Please check your plan." : message}</b></p>
      <div className="macros">{(["protein", "carbs", "fat"] as const).map((k) => {
        const goal = targetOn(data.targets, today)?.[`${k}_g`];
        return <div key={k}><b>{total(all, k)}{goal ? ` / ${goal}` : ""} g</b>{k}{goal ? <span className="bar"><i style={{ width: `${Math.min(100, (total(all, k) / goal) * 100)}%` }} /></span> : null}</div>;
      })}</div>
    </div>
    <div className="card"><b>This week</b><div className="week">
      {week.map(({ letter, date }) => <div key={date} aria-label={`${date}${logged.has(date) ? ", logged" : ""}`}><i className={logged.has(date) ? "done" : date === today ? "now" : ""}>{logged.has(date) ? "✓" : ""}</i>{letter}</div>)}
    </div></div>
    <button className="btn" onClick={onAdd}>+ Add food</button>
    <h2>Meals</h2>
    {!meals.length && <p className="mute">No meals yet today.</p>}
    {meals.map((m) => <button key={m.id} className="card" onClick={() => onOpen(m)}>
      <div className="row"><b>{ICONS[m.type]} {m.type}</b><b>{total(m.items, "kcal")} kcal</b></div>
      <div className="mute">{m.eaten_at} · {m.items.map((i) => i.name).join(", ")}</div>
    </button>)}
  </>;
}
