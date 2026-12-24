import { useState } from "react";
import type { Data, Draft, DraftItem } from "../app.tsx";
import { api } from "../api.ts";
import { isAmount, total, type Meal } from "../core.ts";

// An emptied field is not zero.
const number = (value: string) => (value === "" ? NaN : Number(value));

type Props = { draft: Draft; data: Data; onChange: React.Dispatch<React.SetStateAction<Draft | null>>; onAdd: () => void; onDiscard: () => void; onSaved: () => Promise<void>; onFoods: () => Promise<void> };

const PROVIDER_NAMES: Record<string, string> = { gemini: "Gemini", groq: "Groq", "workers-ai": "Workers AI" };
const food = (i: DraftItem) => ({ name: i.name, barcode: i.barcode ?? null, kcal_100g: i.kcal_100g, protein_100g: i.protein_100g, carbs_100g: i.carbs_100g, fat_100g: i.fat_100g, default_grams: i.grams });
const NUMBERS = [["kcal_100g", "kcal", 900], ["protein_100g", "protein", 100], ["carbs_100g", "carbs", 100], ["fat_100g", "fat", 100]] as const;

export function Confirm({ draft, data, onChange, onAdd, onDiscard, onSaved, onFoods }: Props) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // Always change the latest draft: a slow request must not put back an older copy.
  const change = (patch: (d: Draft) => Partial<Draft>) => onChange((d) => d && { ...d, ...patch(d) });
  const edit = (key: string, patch: Partial<DraftItem>) => change((d) => ({ items: d.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) }));
  const valid = draft.items.length > 0 && draft.items.every(isAmount);

  async function save() {
    setSending(true);
    setError("");
    try {
      await api("meals", "POST", { id: draft.id, local_date: draft.local_date, eaten_at: draft.eaten_at, type: draft.type, items: draft.items.map(({ key, barcode, kept, ...item }) => item) });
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
      <p className="mute">
        {draft.aiProvider
          ? `Estimated by ${PROVIDER_NAMES[draft.aiProvider] ?? draft.aiProvider}${draft.aiFallback ? " (backup)" : ""}. Check the grams before saving.`
          : "AI estimates. Check the grams before saving."}
      </p>
    )}
    {draft.items.map((i) => <div className="card" key={i.key}>
      <div className="row">
        <input aria-label="Food name" value={i.name} maxLength={200} onChange={(e) => edit(i.key, { name: e.target.value })} />
        <input className="grams" aria-label="Grams" type="number" inputMode="decimal" step="any" min="0" max="3000" required defaultValue={Number.isFinite(i.grams) ? i.grams : ""} onChange={(e) => edit(i.key, { grams: number(e.target.value) })} />g
      </div>
      <div className="row mute"><span>{i.source} · {i.kcal_100g} kcal/100 g</span><b>{total([i], "kcal")} kcal</b></div>
      <details><summary className="mute">Edit values per 100 g</summary><div className="row">
        {NUMBERS.map(([field, label, max]) => <label key={field}>{label}<input type="number" inputMode="decimal" step="any" min="0" max={max} required defaultValue={Number.isFinite(i[field]) ? i[field] : ""} onChange={(e) => edit(i.key, { [field]: number(e.target.value) })} /></label>)}
      </div></details>
      <div className="row">
        <button className="link" disabled={i.kept || !isAmount(i)} onClick={async () => {
          edit(i.key, { kept: true });
          try { await api("foods", "POST", food(i)); await onFoods(); }
          catch (e) { edit(i.key, { kept: false }); setError((e as Error).message); }
        }}>{i.kept ? "★ Saved" : "☆ Save as food"}</button>
        <button className="link" onClick={() => change((d) => ({ items: d.items.filter((x) => x.key !== i.key) }))}>Remove</button>
      </div>
    </div>)}
    <button className="btn alt" onClick={onAdd}>+ Add item</button>
    <div className="card row"><b>Total</b><b>{total(draft.items, "kcal")} kcal</b></div>
    {error && <p role="alert" className="error">{error}</p>}
    {draft.items.length > 0 && !valid && <p role="alert" className="error">Check the highlighted values. Each item needs a name and sensible numbers.</p>}
    <button className="btn" disabled={!valid || sending} onClick={save}>{sending ? "Saving…" : "Save meal"}</button>
  </fieldset>;
}
