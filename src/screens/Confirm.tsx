import { useEffect, useState } from "react";
import type { Data, Draft, DraftItem } from "../app.tsx";
import { api } from "../api.ts";
import { isAmount, total, type Meal } from "../core.ts";

const round1 = (n: number) => Math.round(n * 10) / 10;

type Props = { draft: Draft; data: Data; onChange: React.Dispatch<React.SetStateAction<Draft | null>>; onAdd: () => void; onDiscard: () => void; onSaved: () => Promise<void>; onFoods: () => Promise<void> };

const PROVIDER_NAMES: Record<string, string> = { gemini: "Gemini", groq: "Groq", "workers-ai": "Workers AI" };
const food = (i: DraftItem) => ({ name: i.name, barcode: i.barcode ?? null, kcal: i.kcal, protein_g: i.protein_g, carbs_g: i.carbs_g, fat_g: i.fat_g, grams: i.grams });
const MACROS = [["protein_g", "protein (g)"], ["carbs_g", "carbs (g)"], ["fat_g", "fat (g)"]] as const;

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
  const editNutrition = (i: DraftItem, patch: Partial<Pick<DraftItem, "kcal" | "protein_g" | "carbs_g" | "fat_g">>) => {
    const next = { ...i, ...patch };
    const base = next.grams > 0 ? { grams: next.grams, kcal: next.kcal, protein_g: next.protein_g, carbs_g: next.carbs_g, fat_g: next.fat_g } : undefined;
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
      });
    }
    edit(i.key, { grams: g });
  };
  const valid = draft.items.length > 0 && draft.items.every(isAmount);

  async function save() {
    setSending(true);
    setError("");
    try {
      await api("meals", "POST", { id: draft.id, local_date: draft.local_date, eaten_at: draft.eaten_at, type: draft.type, items: draft.items.map(({ key, barcode, kept, base, ...item }) => item) });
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
          ? `Estimated by ${PROVIDER_NAMES[draft.aiProvider] ?? draft.aiProvider}${draft.aiFallback ? " (backup)" : ""}. Check the calories and macros before saving.`
          : "AI estimates. Check the calories and macros before saving."}
      </p>
    )}
    {draft.items.map((i) => <div className="card" key={i.key}>
      <div className="row">
        <input aria-label="Food name" value={i.name} maxLength={200} onChange={(e) => edit(i.key, { name: e.target.value })} />
        <NumInput className="grams" label="Calories (kcal)" value={i.kcal} max={5000} onValue={(kcal) => editNutrition(i, { kcal })} />kcal
      </div>
      <div className="row mute">
        <span>{i.source}{i.grams > 0 ? ` · ${i.grams} g` : ""}</span>
        <span>{i.protein_g}g P · {i.carbs_g}g C · {i.fat_g}g F</span>
      </div>
      <details>
        <summary className="mute">Edit macros{i.grams > 0 ? " & grams" : " or grams"}</summary>
        <div className="row">
          {MACROS.map(([field, label]) => (
            <label key={field}>{label}<NumInput label={label} value={i[field]} max={500} onValue={(val) => editNutrition(i, { [field]: val })} /></label>
          ))}
        </div>
        <label>Grams (optional{i.base ? ", scales totals" : ""})
          <NumInput label="Grams" value={i.grams === 0 ? NaN : i.grams} max={5000} required={false} placeholder="optional" onValue={(g) => editGrams(i, g)} />
        </label>
      </details>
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
