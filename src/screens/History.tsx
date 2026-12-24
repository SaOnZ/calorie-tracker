import { useState } from "react";
import type { Data } from "../app.tsx";
import { api } from "../api.ts";
import { targetFor, total, type Meal } from "../core.ts";

const label = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export function History({ data, reload, onOpen }: { data: Data; reload: () => Promise<void>; onOpen: (meal: Meal) => void }) {
  const [open, setOpen] = useState("");
  const [error, setError] = useState("");
  const byDate: Record<string, Meal[]> = {};
  for (const meal of data.meals) (byDate[meal.local_date] ??= []).push(meal);
  const days = Object.entries(byDate);

  async function remove(meal: Meal) {
    if (!confirm(`Delete this ${meal.type.toLowerCase()}?`)) return;
    try { await api(`meals/${meal.id}`, "DELETE"); setError(""); await reload(); }
    catch (e) { setError(`Not deleted. ${(e as Error).message}`); }
  }

  return <>
    <h1>History</h1>
    {error && <p role="alert" className="error">{error}</p>}
    {!days.length && <p className="mute">Your logged days show up here.</p>}
    {days.map(([date, meals]) => {
      const kcal = total(meals.flatMap((m) => m.items), "kcal"), target = targetFor(data.targets, date);
      return <div key={date}>
        <button className="card" aria-expanded={open === date} onClick={() => setOpen(open === date ? "" : date)}>
          <div className="row"><b>{label(date)}</b><span className={target && kcal > target ? "warn" : ""}>{kcal}{target ? ` / ${target}` : " kcal"}{target && kcal > target ? " ▲" : ""}</span></div>
          {target && <div className="bar"><i style={{ width: `${Math.min(100, (kcal / target) * 100)}%` }} /></div>}
        </button>
        {open === date && meals.map((m) => <div key={m.id} className="card nested">
          <div className="row"><b>{m.type} · {m.eaten_at}</b><b>{total(m.items, "kcal")} kcal</b></div>
          <div className="mute">{m.items.map((i) => i.name).join(", ")}</div>
          <div className="row"><button className="link" onClick={() => onOpen(m)}>Edit</button><button className="link" onClick={() => remove(m)}>Delete</button></div>
        </div>)}
      </div>;
    })}
  </>;
}
