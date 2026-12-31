import { useState } from "react";
import type { Data } from "../app.tsx";
import { api } from "../api.ts";
import { foodTags, targetFor, total, type Meal } from "../core.ts";

const label = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export function History({ data, reload, onOpen, onRepeat }: { data: Data; reload: () => Promise<void>; onOpen: (meal: Meal) => void; onRepeat: (meal: Meal) => void }) {
  const [open, setOpen] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const q = query.trim().toLowerCase();
  const byDate: Record<string, Meal[]> = {};
  for (const meal of data.meals) {
    if (q && !meal.items.some((i) => i.name.toLowerCase().includes(q))) continue;
    (byDate[meal.local_date] ??= []).push(meal);
  }
  const days = Object.entries(byDate);

  async function remove(meal: Meal) {
    if (!confirm(`Delete this ${meal.type.toLowerCase()}?`)) return;
    try { await api(`meals/${meal.id}`, "DELETE"); setError(""); await reload(); }
    catch (e) { setError(`Not deleted. ${(e as Error).message}`); }
  }

  return <>
    <h1>History</h1>
    {data.meals.length > 0 && <label style={{ marginTop: 0 }}><input placeholder="Search meals (e.g. nasi, oats, chicken)…" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}
    {error && <p role="alert" className="error">{error}</p>}
    {!data.meals.length && <p className="mute">Your logged days show up here.</p>}
    {data.meals.length > 0 && !days.length && <p className="mute">No meals matching “{query}”.</p>}
    {days.map(([date, meals]) => {
      const all = meals.flatMap((m) => m.items);
      const kcal = total(all, "kcal"), target = targetFor(data.targets, date);
      const waterMl = data.water.find((w) => w.local_date === date)?.ml ?? 0;
      const expanded = open === date || !!q;
      return <div key={date}>
        <button className="card" aria-expanded={expanded} onClick={() => setOpen(open === date ? "" : date)}>
          <div className="row"><b>{label(date)}</b><span className={target && kcal > target ? "warn" : ""}>{kcal}{target ? ` / ${target}` : " kcal"}{target && kcal > target ? " ▲" : ""}</span></div>
          {target && <div className="bar"><i style={{ width: `${Math.min(100, (kcal / target) * 100)}%` }} /></div>}
          <div className="row-wrap tiny">
            <span>{total(all, "protein")}g P · {total(all, "carbs")}g C · {total(all, "fat")}g F</span>
            {(total(all, "fibre") > 0 || total(all, "sodium") > 0 || waterMl > 0) && (
              <span>· 🥬 {total(all, "fibre")}g · 🧂 {total(all, "sodium")}mg{waterMl > 0 ? ` · 💧 ${(waterMl / 1000).toFixed(1)}L` : ""}</span>
            )}
          </div>
        </button>
        {expanded && meals.map((m) => {
          const tags = foodTags(m.items);
          return <div key={m.id} className="card nested">
            <div className="row"><b>{m.type} · {m.eaten_at}</b><b>{total(m.items, "kcal")} kcal</b></div>
            <div className="mute" style={{ margin: "2px 0 4px" }}>{m.items.map((i) => i.name).join(", ")}</div>
            {tags.length > 0 && <div className="row-wrap" style={{ marginBottom: 4 }}>{tags.map((t) => <span key={t.kind} className={`tag ${t.kind}`}>{t.label}</span>)}</div>}
            <div className="row">
              <button className="link" onClick={() => onRepeat(m)}>↻ Repeat today</button>
              <span><button className="link" onClick={() => onOpen(m)}>Edit</button>{" "}<button className="link warn" onClick={() => remove(m)}>Delete</button></span>
            </div>
          </div>;
        })}
      </div>;
    })}
  </>;
}
