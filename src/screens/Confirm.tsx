import { useEffect, useState } from "react";
import type { Data, Draft, DraftItem } from "../app.tsx";
import { api } from "../api.ts";
import { foodTags, isAmount, targetFor, total, type Meal } from "../core.ts";

const round1 = (n: number) => Math.round(n * 10) / 10;

type Props = { draft: Draft; data: Data; onChange: React.Dispatch<React.SetStateAction<Draft | null>>; onAdd: () => void; onDiscard: () => void; onSaved: () => Promise<void>; onFoods: () => Promise<void> };

const PROVIDER_NAMES: Record<string, string> = { gemini: "Gemini", groq: "Groq", "workers-ai": "Workers AI" };
const food = (i: DraftItem) => ({
  name: i.name,
  barcode: i.barcode ?? null,
  kcal: i.kcal,
  protein_g: i.protein_g,
  carbs_g: i.carbs_g,
  fat_g: i.fat_g,
  fibre_g: i.fibre_g ?? 0,
  sugar_g: i.sugar_g ?? 0,
  sodium_mg: i.sodium_mg ?? 0,
  grams: i.grams,
});
const NUTRIENTS = [
  ["protein_g", "Protein (g)", 500, true],
  ["carbs_g", "Carbs (g)", 500, true],
  ["fat_g", "Fat (g)", 500, true],
  ["fibre_g", "Fibre (g)", 300, false],
  ["sugar_g", "Sugar (g)", 500, false],
  ["sodium_mg", "Sodium (mg)", 20000, false],
] as const;

function NumInput({
  label,
  value,
  max,
  className,
  required = true,
  placeholder,
  onValue,
}: {
  label: string;
  value: number;
  max: number;
  className?: string;
  required?: boolean;
  placeholder?: string;
  onValue: (n: number) => void;
}) {
  const [text, setText] = useState(Number.isFinite(value) ? String(value) : "");
  useEffect(() => {
    const parsed = text === "" ? NaN : Number(text);
    const same = (Number.isNaN(parsed) && Number.isNaN(value)) || parsed === value;
    if (!same) setText(Number.isFinite(value) ? String(value) : "");
  }, [value]);
  return (
    <input
      className={className}
      aria-label={label}
      type="number"
      inputMode="decimal"
      step="any"
      min="0"
      max={max}
      required={required}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        onValue(raw === "" ? NaN : Number(raw));
      }}
    />
  );
}

export function Confirm({ draft, data, onChange, onAdd, onDiscard, onSaved, onFoods }: Props) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // Always change the latest draft: a slow request must not put back an older copy.
  const change = (patch: (d: Draft) => Partial<Draft>) => onChange((d) => d && { ...d, ...patch(d) });
  const edit = (key: string, patch: Partial<DraftItem>) => change((d) => ({ items: d.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) }));
  const editNutrition = (i: DraftItem, patch: Partial<Pick<DraftItem, "kcal" | "protein_g" | "carbs_g" | "fat_g" | "fibre_g" | "sugar_g" | "sodium_mg">>) => {
    const next = { ...i, ...patch };
    const base = next.grams > 0 ? {
      grams: next.grams,
      kcal: next.kcal,
      protein_g: next.protein_g,
      carbs_g: next.carbs_g,
      fat_g: next.fat_g,
      fibre_g: next.fibre_g ?? 0,
      sugar_g: next.sugar_g ?? 0,
      sodium_mg: next.sodium_mg ?? 0,
    } : undefined;
    edit(i.key, { ...patch, base });
  };
  const editGrams = (i: DraftItem, g: number) => {
    if (!Number.isFinite(g) || g === 0) return edit(i.key, { grams: 0 });
    if (i.base && i.base.grams > 0) {
      const ratio = g / i.base.grams;
      return edit(i.key, {
        grams: g,
        kcal: Math.round(i.base.kcal * ratio),
        protein_g: round1(i.base.protein_g * ratio),
        carbs_g: round1(i.base.carbs_g * ratio),
        fat_g: round1(i.base.fat_g * ratio),
        fibre_g: round1(i.base.fibre_g * ratio),
        sugar_g: round1(i.base.sugar_g * ratio),
        sodium_mg: Math.round(i.base.sodium_mg * ratio),
      });
    }
    edit(i.key, { grams: g });
  };
  const valid = draft.items.length > 0 && draft.items.every(isAmount);

  const dayTarget = targetFor(data.targets, draft.local_date);
  const existingKcal = total(data.meals.filter((m) => m.local_date === draft.local_date && m.id !== draft.id).flatMap((m) => m.items), "kcal");
  const mealKcal = total(draft.items, "kcal");
  const afterKcal = existingKcal + mealKcal;
  const afterLeft = dayTarget === null ? null : dayTarget - afterKcal;

  async function save() {
    setSending(true);
    setError("");
    try {
      await api("meals", "POST", { id: draft.id, local_date: draft.local_date, eaten_at: draft.eaten_at, type: draft.type, items: draft.items.map(({ key, barcode, kept, base, ...item }) => ({ ...item, fibre_g: item.fibre_g ?? 0, sugar_g: item.sugar_g ?? 0, sodium_mg: item.sodium_mg ?? 0 })) });
      // Remember barcode products so the next scan finds them.
      // The meal is already saved, so a failure here must not report otherwise.
      for (const item of draft.items) if (item.barcode && !data.foods.some((f) => f.barcode === item.barcode)) await api("foods", "POST", food(item)).catch(console.error);
      await onSaved();
    } catch (e) {
      setError(`Not saved. ${(e as Error).message}`);
      setSending(false);
    }
  }

  return <fieldset disabled={sending}>
    <button className="link" onClick={() => confirm("Discard this meal's changes?") && onDiscard()}>‹ Discard</button>
    <h1>Check meal</h1>
    <div className="steps">
      <div className="done">✓ Captured</div>
      <div className="on">2. Review &amp; save</div>
    </div>
    <div className="card">
      <div className="row">
        <select aria-label="Meal type" value={draft.type} onChange={(e) => change(() => ({ type: e.target.value as Meal["type"] }))}>
          {["Breakfast", "Lunch", "Dinner", "Snack"].map((t) => <option key={t}>{t}</option>)}
        </select>
        <input type="time" aria-label="Time" value={draft.eaten_at} onChange={(e) => e.target.value && change(() => ({ eaten_at: e.target.value.slice(0, 5) }))} />
      </div>
      <label>Date<input type="date" value={draft.local_date} onChange={(e) => e.target.value && change(() => ({ local_date: e.target.value }))} /></label>
    </div>
    {draft.items.some((i) => i.source === "photo" || i.source === "text") && (
      <p className="mute" style={{ marginBottom: 8 }}>
        {draft.aiProvider
          ? `Estimated by ${PROVIDER_NAMES[draft.aiProvider] ?? draft.aiProvider}${draft.aiFallback ? " (backup)" : ""}. Check the calories and macros before saving.`
          : "AI estimates. Check the calories and macros before saving."}
      </p>
    )}
    {draft.items.map((i) => {
      const tags = foodTags([i]);
      return <div className="card" key={i.key}>
        <div className="row">
          <input aria-label="Food name" value={i.name} maxLength={200} onChange={(e) => edit(i.key, { name: e.target.value })} />
          <NumInput className="grams" label="Calories (kcal)" value={i.kcal} max={5000} onValue={(kcal) => editNutrition(i, { kcal })} />kcal
        </div>
        <div className="row-wrap tiny" style={{ marginTop: 6 }}>
          <span><b>{i.protein_g}g</b> P · <b>{i.carbs_g}g</b> C · <b>{i.fat_g}g</b> F</span>
          <span>· 🥬 {i.fibre_g ?? 0}g · 🍬 {i.sugar_g ?? 0}g · 🧂 {i.sodium_mg ?? 0}mg{i.grams > 0 ? ` · ${i.grams}g` : ""}</span>
        </div>
        {tags.length > 0 && <div className="row-wrap" style={{ marginTop: 6 }}>{tags.map((t) => <span key={t.kind} className={`tag ${t.kind}`}>{t.label}</span>)}</div>}
        <details style={{ marginTop: 6 }}>
          <summary className="mute">Edit macros, nutrients{i.grams > 0 ? " & grams" : " or grams"}</summary>
          <div className="nut-grid" style={{ marginTop: 6 }}>
            {NUTRIENTS.map(([field, label, max, required]) => (
              <label key={field} style={{ margin: 0 }}>{label}
                <NumInput label={label} value={i[field] ?? 0} max={max} required={required} onValue={(val) => editNutrition(i, { [field]: !required && Number.isNaN(val) ? 0 : val })} />
              </label>
            ))}
            <label style={{ margin: 0, gridColumn: "1 / -1" }}>Grams (optional{i.base ? ", scales totals" : ""})
              <NumInput label="Grams" value={i.grams === 0 ? NaN : i.grams} max={5000} required={false} placeholder="optional" onValue={(g) => editGrams(i, g)} />
            </label>
          </div>
        </details>
        <div className="row" style={{ marginTop: 4 }}>
          <button className="link" disabled={i.kept || !isAmount(i)} onClick={async () => {
            edit(i.key, { kept: true });
            try { await api("foods", "POST", food(i)); await onFoods(); }
            catch (e) { edit(i.key, { kept: false }); setError((e as Error).message); }
          }}>{i.kept ? "★ Saved" : "☆ Save as food"}</button>
          <button className="link warn" onClick={() => change((d) => ({ items: d.items.filter((x) => x.key !== i.key) }))}>Remove</button>
        </div>
      </div>;
    })}
    <button className="btn alt" onClick={onAdd}>+ Add item</button>
    <div className="card impact-card">
      <div className="row"><b>Meal impact</b><b>{mealKcal} kcal</b></div>
      <div className="row-wrap" style={{ margin: "6px 0" }}>
        <span className="tag pro">P {total(draft.items, "protein")}g</span>
        <span className="tag neutral">C {total(draft.items, "carbs")}g</span>
        <span className="tag neutral">F {total(draft.items, "fat")}g</span>
        <span className="tag fib">Fib {total(draft.items, "fibre")}g</span>
        <span className="tag sug">Sug {total(draft.items, "sugar")}g</span>
        <span className="tag sod">Na {total(draft.items, "sodium")}mg</span>
      </div>
      {afterLeft !== null && (
        <div className={`tiny ${afterLeft < 0 ? "warn" : "ok"}`} style={{ fontWeight: 700 }}>
          After saving: {afterKcal} / {dayTarget} kcal ({afterLeft < 0 ? `${Math.abs(afterLeft)} over` : `${afterLeft} left`})
        </div>
      )}
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {draft.items.length > 0 && !valid && <p role="alert" className="error">Check the highlighted values. Each item needs a name and sensible numbers.</p>}
    <button className="btn" disabled={!valid || sending} onClick={save}>{sending ? "Saving…" : "Save meal"}</button>
  </fieldset>;
}
