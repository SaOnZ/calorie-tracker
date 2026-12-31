import { useEffect, useState } from "react";
import type { Data } from "../app.tsx";
import { api } from "../api.ts";
import { localDate, NUTRIENT_GUIDES, targetOn } from "../core.ts";
import { ACTIVITY, bmi, bmiLabel, FLOOR, plan, type Profile } from "../nutrition.ts";
import { realBurn } from "./RealBurn.tsx";

type Props = { data: Data; run: (work: () => Promise<unknown>, done?: string) => Promise<void> };
const START: Profile = { sex: "male", age: 0, height_cm: 0, activity: 1.4, deficit: 500, protein_per_kg: 1.6, pregnant: false, eating_disorder: false, medical: false, doctor_ok: false };
const SCREENING = [["pregnant", "Pregnant or breastfeeding"], ["eating_disorder", "Current or past eating disorder"], ["medical", "Diabetes medicine, kidney disease or another major illness"]] as const;

export function Targets({ data, run }: Props) {
  const today = localDate(new Date());
  const current = targetOn(data.targets, today);
  const [p, setP] = useState<Profile>(data.profile ?? START);
  const [kg, setKg] = useState(String(data.weights.at(-1)?.kg ?? ""));
  const [goal, setGoal] = useState(String(data.goal_kg ?? ""));
  // A goal saved by hand below must not be undone by the calculator above.
  useEffect(() => setGoal(String(data.goal_kg ?? "")), [data.goal_kg]);
  const set = (patch: Partial<Profile>) => setP({ ...p, ...patch });
  const weight = Number(kg), goalKg = goal ? Number(goal) : null;
  const ready = p.age >= 1 && p.height_cm >= 100 && weight >= 20;
  const formula = ready ? plan(p, weight, goalKg).tdee : 0;
  const real = ready ? realBurn(data, formula).tdee : undefined;
  const result = ready ? plan(p, weight, goalKg, real) : null;
  const value = ready ? bmi(weight, p.height_cm) : 0;
  const weeks = result && goalKg && weight > goalKg && Math.max(result.tdee, real ?? 0) > result.kcal ? Math.ceil(((weight - goalKg) * 7700) / ((Math.max(result.tdee, real ?? 0) - result.kcal) * 7)) : 0;

  const number = (label: string, value: number | undefined, change: (v: number | undefined) => void, props: React.InputHTMLAttributes<HTMLInputElement>) =>
    <label>{label}<input type="number" inputMode="decimal" step="any" defaultValue={value || ""} onChange={(e) => change(e.target.value ? Number(e.target.value) : undefined)} {...props} /></label>;

  const waterGoal = data.water_goal_ml || NUTRIENT_GUIDES.water_ml;

  return <>
    <div className="card plan-card">
      <div className="row"><b>Active daily plan</b>{current?.kcal ? <span className="tag ok">Active</span> : <span className="tag neutral">Logging only</span>}</div>
      <div style={{ fontSize: 26, fontWeight: 800, margin: "4px 0" }}>
        {current?.kcal ? <>{current.kcal} kcal <span className="tiny" style={{ fontWeight: 500 }}>/ day</span></> : "No calorie target set"}
      </div>
      {current?.kcal ? <div className="row-wrap" style={{ marginBottom: 6 }}>
        {current.protein_g != null && <span className="tag pro">Protein {current.protein_g}g</span>}
        {current.carbs_g != null && <span className="tag neutral">Carbs {current.carbs_g}g</span>}
        {current.fat_g != null && <span className="tag neutral">Fat {current.fat_g}g</span>}
      </div> : null}
      <div className="tiny">Guides: 🥬 {NUTRIENT_GUIDES.fibre_g}g fibre · 🍬 ≤{NUTRIENT_GUIDES.sugar_g}g sugar · 🧂 ≤{NUTRIENT_GUIDES.sodium_mg}mg sodium · 💧 {(waterGoal / 1000).toFixed(1)}L water</div>
    </div>

    <details className="card" open={!current?.kcal}>
      <summary>🧮 TDEE, Macro &amp; Hydration Calculator</summary>
      <form onSubmit={(e) => {
      e.preventDefault();
      if (!result) return;
      void run(async () => {
        // Only the very first weight is logged from here, so a weigh-in is never overwritten.
        if (!data.weights.length) await api("weights", "POST", { local_date: today, kg: weight });
        // 0 clears the old target when none should be given.
        const targets = result.no_target ? { target_kcal: 0, from_date: today } : { target_kcal: result.kcal, protein_g: result.protein_g, carbs_g: result.carbs_g, fat_g: result.fat_g, from_date: today };
        await api("settings", "PUT", { profile: p, goal_kg: goalKg, ...targets });
      }, result.no_target ? "Profile saved. Your calorie target is removed." : "Plan saved. Your targets are updated.");
    }}>
      <label>Sex (used by the formula)<select value={p.sex} onChange={(e) => set({ sex: e.target.value as Profile["sex"] })}><option value="male">Male</option><option value="female">Female</option></select></label>
      <div className="row">
        {number("Age", p.age, (v) => set({ age: v ?? 0 }), { required: true, min: 1, max: 120 })}
        {number("Height (cm)", p.height_cm, (v) => set({ height_cm: v ?? 0 }), { required: true, min: 100, max: 250 })}
      </div>
      <div className="row">
        <label>Weight (kg)<input type="number" inputMode="decimal" step="0.1" min="20" max="400" required value={kg} onChange={(e) => setKg(e.target.value)} /></label>
        <label>Goal (kg)<input type="number" inputMode="decimal" step="0.1" min="20" max="400" value={goal} onChange={(e) => setGoal(e.target.value)} /></label>
      </div>
      {number("Body fat % (optional, only if measured)", p.body_fat, (v) => set({ body_fat: v }), { min: 3, max: 70 })}
      <label>Activity<select value={p.activity} onChange={(e) => set({ activity: Number(e.target.value) })}>{ACTIVITY.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
      <label>Pace<select value={p.deficit} onChange={(e) => set({ deficit: Number(e.target.value) })}><option value={0}>Maintain weight</option><option value={250}>Gentle (250 kcal less)</option><option value={500}>Moderate (500 kcal less)</option><option value={750}>Faster (750 kcal less)</option></select></label>
      <label>Protein per kg<select value={p.protein_per_kg} onChange={(e) => set({ protein_per_kg: Number(e.target.value) })}>{[1.2, 1.4, 1.6, 1.8, 2].map((v) => <option key={v} value={v}>{v} g</option>)}</select></label>
      {SCREENING.map(([key, label]) => <label className="check" key={key}><input type="checkbox" checked={p[key]} onChange={(e) => set({ [key]: e.target.checked })} />{label}</label>)}
      {p.medical && <label className="check"><input type="checkbox" checked={p.doctor_ok} onChange={(e) => set({ doctor_ok: e.target.checked })} />My doctor agreed to a calorie deficit</label>}

      {result?.no_target && <p role="alert" className="error">{result.blocked} Ask your doctor or a dietitian for a target.</p>}
      {result && !result.no_target && <div role="status">
        <table><tbody>
          <tr><td>BMI ({bmiLabel(value)}, Malaysian cut-offs)</td><td>{value.toFixed(1)}</td></tr>
          <tr><td>BMR (burned at rest)</td><td>{result.bmr} kcal</td></tr>
          <tr><td>TDEE (burned per day)</td><td>{result.tdee} kcal</td></tr>
          {real && <tr><td>TDEE from your own logs</td><td>{real} kcal</td></tr>}
          <tr><td><b>Daily target</b></td><td><b>{result.kcal} kcal</b></td></tr>
          <tr><td>Protein / Carbs / Fat</td><td>{result.protein_g ?? "ask your doctor"} / {result.carbs_g} / {result.fat_g} g</td></tr>
          <tr><td>Fibre (guide only, not tracked)</td><td>{result.fibre_g} g</td></tr>
        </tbody></table>
        {result.blocked && <p className="error">{result.blocked} The target shown is maintenance.</p>}
        {result.warnings.map((w) => <p key={w} className="error">{w}</p>)}
        {weeks > 0 && <p className="mute">About {weeks} weeks to your goal. Early estimate: loss usually slows.</p>}
      </div>}
      <p className="mute">Log new weigh-ins under Progress; this form does not change them.</p>
      <p className="mute">Estimates, not medical advice. Formulas are often off by 10% or more.</p>
      <button className="btn" disabled={!result}>{result?.no_target ? "Save profile" : "Use this plan"}</button>
      </form>
    </details>

    <details className="card" key={current ? `${current.from_date}-${current.kcal}-${waterGoal}` : `none-${waterGoal}`}>
      <summary>Set targets &amp; water goal by hand</summary>
      <form onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const n = (name: string) => (form.get(name) ? Number(form.get(name)) : null);
        const low = (n("kcal") ?? 0) < FLOOR[p.sex];
        const unsafe = data.profile && data.weights.length && plan(data.profile, data.weights.at(-1)!.kg, n("goal")).blocked;
        const reasons = [low && `That is below the ${FLOOR[p.sex]} kcal minimum.`, unsafe].filter(Boolean);
        if (reasons.length && !confirm(`${reasons.join(" ")} Save this target anyway?`)) return;
        void run(() => api("settings", "PUT", { goal_kg: n("goal"), water_goal_ml: n("water"), target_kcal: n("kcal"), protein_g: n("protein"), carbs_g: n("carbs"), fat_g: n("fat"), from_date: today }), "Targets saved");
      }}>
        <label>Calories (kcal)<input name="kcal" type="number" inputMode="numeric" min="1" max="10000" required defaultValue={current?.kcal || ""} /></label>
        <div className="row">{(["protein", "carbs", "fat"] as const).map((k) => <label key={k}>{k} (g)<input name={k} type="number" inputMode="numeric" min="0" max="2000" defaultValue={current?.[`${k}_g`] ?? ""} /></label>)}</div>
        <div className="row">
          <label>Goal weight (kg)<input name="goal" type="number" inputMode="decimal" step="0.1" min="20" max="400" defaultValue={data.goal_kg ?? ""} /></label>
          <label>Water goal (ml)<input name="water" type="number" inputMode="numeric" min="500" max="10000" defaultValue={waterGoal} /></label>
        </div>
        <button className="btn">Save targets</button>
      </form>
    </details>
  </>;
}
