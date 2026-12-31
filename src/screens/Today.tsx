import { useEffect, useState } from "react";
import type { Data } from "../app.tsx";
import { api } from "../api.ts";
import type { AddMode } from "./Add.tsx";
import { FLOOR, plan } from "../nutrition.ts";
import { foodTags, localDate, macroSplit, NUTRIENT_GUIDES, streak, targetFor, targetOn, total, type Meal } from "../core.ts";

const SLOTS = [["Breakfast", "🌅"], ["Lunch", "☀️"], ["Dinner", "🌙"], ["Snack", "🍪"]] as const;

export function Today({ data, reload, onAdd, onOpen }: { data: Data; reload: () => Promise<void>; onAdd: (mode?: AddMode, slot?: Meal["type"]) => void; onOpen: (meal: Meal) => void }) {
  const today = localDate(new Date());
  const meals = data.meals.filter((m) => m.local_date === today);
  const all = meals.flatMap((m) => m.items);
  const logged = new Set(data.meals.map((m) => m.local_date));
  const target = targetFor(data.targets, today), eaten = total(all, "kcal"), left = target === null ? null : target - eaten;
  const days = streak([...logged], today);
  const split = macroSplit(all);
  const fibre = total(all, "fibre"), sugar = total(all, "sugar"), sodium = total(all, "sodium");
  const waterGoal = data.water_goal_ml || NUTRIENT_GUIDES.water_ml;
  const serverWater = data.water.find((w) => w.local_date === today)?.ml ?? 0;
  const [waterMl, setWaterMl] = useState(serverWater);
  const [waterError, setWaterError] = useState("");
  const [waterSaving, setWaterSaving] = useState(false);
  useEffect(() => setWaterMl(serverWater), [serverWater]);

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

  async function changeWater(delta: number) {
    if (waterSaving) return;
    const next = Math.max(0, Math.min(10000, waterMl + delta));
    setWaterSaving(true);
    setWaterMl(next);
    setWaterError("");
    try {
      await api("water", "POST", { local_date: today, ml: next });
      await reload();
    } catch (e) {
      setWaterMl(serverWater);
      setWaterError((e as Error).message);
    } finally {
      setWaterSaving(false);
    }
  }

  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const week = ["M", "T", "W", "T", "F", "S", "S"].map((letter, n) => {
    const d = new Date(monday);
    d.setDate(d.getDate() + n);
    return { letter, date: localDate(d) };
  });

  return <>
    <div className="row" style={{ marginBottom: 8 }}><h1>Today</h1><span className="tag" style={{ fontSize: 12, padding: "4px 10px" }}>🔥 {days} day streak</span></div>
    {unsafe && <p role="alert" className="error">{unsafe}</p>}
    <div className="hero">
      <div className="ring">
        <svg viewBox="0 0 190 190" aria-hidden="true"><circle cx="95" cy="95" r="80" stroke="#ffffff33" /><circle className="value" cx="95" cy="95" r="80" style={{ strokeDashoffset: 503 * (1 - ring) }} /></svg>
        {left === null ? <div><b>{eaten}</b>kcal eaten</div> : <div><b>{Math.abs(left)}</b>kcal {left < 0 ? "over" : "left"}<small>{eaten} of {target}</small></div>}
      </div>
      <p><b>{unsafe ? "Please check your plan." : message}</b></p>
      {(split.protein + split.carbs + split.fat) > 0 && <>
        <div className="split-bar" aria-label={`Macro split: protein ${split.protein}%, carbs ${split.carbs}%, fat ${split.fat}%`}>
          <i style={{ width: `${split.protein}%`, background: "#c4b5fd" }} />
          <i style={{ width: `${split.carbs}%`, background: "#fde68a" }} />
          <i style={{ width: `${split.fat}%`, background: "#fbcfe8" }} />
        </div>
        <div className="split-legend">
          <span>● Protein {split.protein}%</span><span>● Carbs {split.carbs}%</span><span>● Fat {split.fat}%</span>
        </div>
      </>}
      <div className="macros">{(["protein", "carbs", "fat"] as const).map((k) => {
        const val = total(all, k);
        const goal = targetOn(data.targets, today)?.[`${k}_g`];
        return <div key={k}>
          <span>{k}</span>
          <b>{val}{goal ? ` / ${goal}` : ""} g</b>
          {goal ? <small>{Math.max(0, goal - val)}g left</small> : null}
          {goal ? <span className="bar"><i style={{ width: `${Math.min(100, (val / goal) * 100)}%` }} /></span> : null}
        </div>;
      })}</div>
    </div>

    <div className="quick-row">
      {([["📷", "Photo", "photo"], ["💬", "Text", "text"], ["▮▯▮", "QR/Bar", "barcode"], ["⭐", "Saved", "saved"], ["✏️", "Manual", "manual"]] as const).map(([icon, label, mode]) =>
        <button key={mode} className="quick-btn" onClick={() => onAdd(mode)}><span aria-hidden="true">{icon}</span>{label}</button>
      )}
    </div>

    <h2><span>Beyond calories · Food health</span><span className="tiny">Daily guides</span></h2>
    <div className="card">
      <div className="nut-grid">
        <div className="nut-box">
          <div className="lbl"><span>🥬 Fibre</span><span>{Math.round((fibre / NUTRIENT_GUIDES.fibre_g) * 100)}%</span></div>
          <b>{fibre} / {NUTRIENT_GUIDES.fibre_g} g</b>
          <div className="track"><i style={{ width: `${Math.min(100, (fibre / NUTRIENT_GUIDES.fibre_g) * 100)}%`, background: "var(--fibre)" }} /></div>
        </div>
        <div className="nut-box">
          <div className="lbl"><span>🍬 Sugar</span><span className={sugar > NUTRIENT_GUIDES.sugar_g ? "warn" : ""}>{sugar > NUTRIENT_GUIDES.sugar_g ? "High" : "OK"}</span></div>
          <b>{sugar} / {NUTRIENT_GUIDES.sugar_g} g</b>
          <div className="track"><i style={{ width: `${Math.min(100, (sugar / NUTRIENT_GUIDES.sugar_g) * 100)}%`, background: "var(--sugar)" }} /></div>
        </div>
        <div className="nut-box wide">
          <div className="lbl"><span>🧂 Sodium</span><span className={sodium > NUTRIENT_GUIDES.sodium_mg ? "warn" : ""}>{sodium > NUTRIENT_GUIDES.sodium_mg ? "Over guide" : `${Math.round((sodium / NUTRIENT_GUIDES.sodium_mg) * 100)}% of guide`}</span></div>
          <b>{sodium} / {NUTRIENT_GUIDES.sodium_mg} mg</b>
          <div className="track"><i style={{ width: `${Math.min(100, (sodium / NUTRIENT_GUIDES.sodium_mg) * 100)}%`, background: sodium > NUTRIENT_GUIDES.sodium_mg ? "var(--warn)" : "var(--carb)" }} /></div>
        </div>
        <div className="nut-box water-box">
          <div>
            <div className="lbl" style={{ color: "var(--water)", fontWeight: 700 }}>💧 Water · {Math.round(waterMl / 250)} / {Math.round(waterGoal / 250)} cups</div>
            <b style={{ margin: "2px 0 0" }}>{(waterMl / 1000).toFixed(2)} / {(waterGoal / 1000).toFixed(1)} L</b>
          </div>
          <div className="water-ctrl">
            <button className="minus" disabled={waterSaving} aria-label="Remove 250 ml water" onClick={() => changeWater(-250)}>−</button>
            <button disabled={waterSaving} aria-label="Add 250 ml water" onClick={() => changeWater(250)}>+250 ml</button>
          </div>
        </div>
      </div>
      {waterError && <p role="alert" className="error">{waterError}</p>}
    </div>

    <h2><span>Meals</span><span>{meals.length} logged</span></h2>
    {SLOTS.map(([slot, icon]) => {
      const slotMeals = meals.filter((m) => m.type === slot);
      if (!slotMeals.length) {
        return <button key={slot} className="empty-slot" onClick={() => onAdd("menu", slot)}>
          <span>{icon} {slot} · Nothing yet</span>
          <span className="add-mini">+ Add</span>
        </button>;
      }
      return slotMeals.map((m) => {
        const tags = foodTags(m.items);
        return <button key={m.id} className="card" onClick={() => onOpen(m)}>
          <div className="row"><b>{icon} {m.type} <span className="tiny">· {m.eaten_at}</span></b><b>{total(m.items, "kcal")} kcal</b></div>
          <div className="mute" style={{ margin: "3px 0 5px" }}>{m.items.map((i) => i.name).join(", ")}</div>
          <div className="row-wrap">
            <span className="tiny"><b>{total(m.items, "protein")}g</b> P · <b>{total(m.items, "carbs")}g</b> C · <b>{total(m.items, "fat")}g</b> F{total(m.items, "fibre") > 0 ? ` · ${total(m.items, "fibre")}g fib` : ""}</span>
            {tags.map((t) => <span key={t.kind} className={`tag ${t.kind}`}>{t.label}</span>)}
          </div>
        </button>;
      });
    })}

    <div className="card"><b>This week</b><div className="week">
      {week.map(({ letter, date }) => <div key={date} aria-label={`${date}${logged.has(date) ? ", logged" : ""}`}><i className={logged.has(date) ? "done" : date === today ? "now" : ""}>{logged.has(date) ? "✓" : ""}</i>{letter}</div>)}
    </div></div>
  </>;
}
