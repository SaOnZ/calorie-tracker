import { useState } from "react";
import type { Data, Draft, DraftItem } from "../app.tsx";
import { api } from "../api.ts";
import { isAmount, total, type Meal } from "../core.ts";

type Props = { draft: Draft; data: Data; onChange: (draft: Draft) => void; onAdd: () => void; onDiscard: () => void; onSaved: () => Promise<void>; onFoods: () => Promise<void> };

const food = (i: DraftItem) => ({ name: i.name, barcode: i.barcode ?? null, kcal_100g: i.kcal_100g, protein_100g: i.protein_100g, carbs_100g: i.carbs_100g, fat_100g: i.fat_100g, default_grams: i.grams });
const NUMBERS = [["kcal_100g", "kcal", 900], ["protein_100g", "protein", 100], ["carbs_100g", "carbs", 100], ["fat_100g", "fat", 100]] as const;

export function Confirm({ draft, data, onChange, onAdd, onDiscard, onSaved, onFoods }: Props) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [kept, setKept] = useState<string[]>([]);
  const edit = (key: string, patch: Partial<DraftItem>) => onChange({ ...draft, items: draft.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });
  const valid = draft.items.length > 0 && draft.items.every(isAmount);

  async function save() {
    setSending(true);
    setError("");
    try {
      await api("meals", "POST", { ...draft, items: draft.items.map(({ key, barcode, ...item }) => item) });
      // Remember barcode products so the next scan finds them.
      for (const item of draft.items) if (item.barcode && !data.foods.some((f) => f.barcode === item.barcode)) await api("foods", "POST", food(item));
      await onSaved();
    } catch (e) {
      setError(`Not saved. ${(e as Error).message}`);
      setSending(false);
    }
  }

  return <>
    <button className="link" onClick={() => confirm("Discard this meal's changes?") && onDiscard()}>‹ Discard</button>
    <h1>Check meal</h1>
    <div className="card">
      <div className="row">
        <select aria-label="Meal type" value={draft.type} onChange={(e) => onChange({ ...draft, type: e.target.value as Meal["type"] })}>
          {["Breakfast", "Lunch", "Dinner", "Snack"].map((t) => <option key={t}>{t}</option>)}
        </select>
        <input type="time" aria-label="Time" value={draft.eaten_at} onChange={(e) => e.target.value && onChange({ ...draft, eaten_at: e.target.value.slice(0, 5) })} />
      </div>
      <label>Date<input type="date" value={draft.local_date} onChange={(e) => e.target.value && onChange({ ...draft, local_date: e.target.value })} /></label>
    </div>
    {draft.items.some((i) => i.source === "photo" || i.source === "text") && <p className="mute">AI estimates. Check the grams before saving.</p>}
    {draft.items.map((i) => <div className="card" key={i.key}>
      <div className="row">
        <input aria-label="Food name" value={i.name} maxLength={200} onChange={(e) => edit(i.key, { name: e.target.value })} />
        <input className="grams" aria-label="Grams" type="number" inputMode="decimal" step="any" min="0" max="3000" defaultValue={i.grams} onChange={(e) => edit(i.key, { grams: Number(e.target.value) })} />g
      </div>
      <div className="row mute"><span>{i.source} · {i.kcal_100g} kcal/100 g</span><b>{total([i], "kcal")} kcal</b></div>
      <details><summary className="mute">Edit values per 100 g</summary><div className="row">
        {NUMBERS.map(([field, label, max]) => <label key={field}>{label}<input type="number" inputMode="decimal" step="any" min="0" max={max} defaultValue={i[field]} onChange={(e) => edit(i.key, { [field]: Number(e.target.value) })} /></label>)}
      </div></details>
      <div className="row">
        <button className="link" disabled={kept.includes(i.key)} onClick={async () => {
          try { await api("foods", "POST", food(i)); setKept((k) => [...k, i.key]); await onFoods(); }
          catch (e) { setError((e as Error).message); }
        }}>{kept.includes(i.key) ? "★ Saved" : "☆ Save as food"}</button>
        <button className="link" onClick={() => onChange({ ...draft, items: draft.items.filter((x) => x.key !== i.key) })}>Remove</button>
      </div>
    </div>)}
    <button className="btn alt" onClick={onAdd}>+ Add item</button>
    <div className="card row"><b>Total</b><b>{total(draft.items, "kcal")} kcal</b></div>
    {error && <p role="alert" className="error">{error}</p>}
    {draft.items.length > 0 && !valid && <p role="alert" className="error">Check the highlighted values. Each item needs a name and sensible numbers.</p>}
    <button className="btn" disabled={!valid || sending} onClick={save}>{sending ? "Saving…" : "Save meal"}</button>
  </>;
}
