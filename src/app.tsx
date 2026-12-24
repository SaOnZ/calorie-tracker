import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api.ts";
import { localDate, mealType, type Food, type Item, type Meal, type Target } from "./core.ts";
import type { Profile } from "./nutrition.ts";
import { AddFlow } from "./screens/Add.tsx";
import { Confirm } from "./screens/Confirm.tsx";
import { History } from "./screens/History.tsx";
import { Login } from "./screens/Login.tsx";
import { Progress } from "./screens/Progress.tsx";
import { Settings } from "./screens/Settings.tsx";
import { Today } from "./screens/Today.tsx";

export type SavedFood = Food & { id: number; barcode: string | null; grams: number };
export type Weight = { local_date: string; kg: number };
export type Data = { meals: Meal[]; foods: SavedFood[]; weights: Weight[]; goal_kg: number | null; targets: Target[]; profile: Profile | null };
export type NutritionBase = { grams: number; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
export type DraftItem = Item & { key: string; barcode?: string; kept?: boolean; base?: NutritionBase };
export type Draft = Omit<Meal, "items"> & { items: DraftItem[]; aiProvider?: string; aiFallback?: boolean };

export const draftItem = (item: Item & { barcode?: string }): DraftItem => ({
  ...item,
  key: crypto.randomUUID(),
  base: item.grams > 0 ? { grams: item.grams, kcal: item.kcal, protein_g: item.protein_g, carbs_g: item.carbs_g, fat_g: item.fat_g } : undefined,
});

export function newDraft(): Draft {
  const now = new Date();
  return { id: crypto.randomUUID(), local_date: localDate(now), eaten_at: now.toTimeString().slice(0, 5), type: mealType(now.getHours()), items: [] };
}

export function cheer(message: string) {
  const toast = Object.assign(document.createElement("div"), { className: "toast", textContent: message });
  toast.setAttribute("role", "status");
  document.body.append(toast);
  setTimeout(() => toast.remove(), 2200);
  for (let n = 0; n < 60; n++) {
    const bit = Object.assign(document.createElement("i"), { className: "confetti" });
    bit.style.cssText = `left:${Math.random() * 100}vw;background:hsl(${Math.random() * 360} 90% 60%);animation-delay:${Math.random() * 0.4}s`;
    document.body.append(bit);
    setTimeout(() => bit.remove(), 2400);
  }
}

const TABS = [["today", "🏠", "Today"], ["progress", "📈", "Progress"], ["history", "🗓", "History"], ["settings", "⚙️", "Settings"]] as const;

export function App() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("today");
  const [data, setData] = useState<Data | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [adding, setAdding] = useState(false);

  const latest = useRef(0);

  async function load() {
    const request = ++latest.current;
    try {
      const [meals, foods, weights, settings] = await Promise.all([
        api<Meal[]>("meals"), api<SavedFood[]>("foods"), api<Weight[]>("weights"), api<Pick<Data, "goal_kg" | "targets" | "profile">>("settings"),
      ]);
      if (request !== latest.current) return; // a newer load is on its way
      setData({ meals, foods, weights, ...settings });
      setNeedsLogin(false);
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setNeedsLogin(true);
      else setError(`Could not load your data. ${(e as Error).message}`);
    }
  }
  useEffect(() => {
    void load();
    // A home-screen app can sleep overnight, so refresh when it comes back.
    const resume = () => { if (document.visibilityState === "visible") void load(); };
    const loggedOut = () => setNeedsLogin(true);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("logged-out", loggedOut);
    return () => { document.removeEventListener("visibilitychange", resume); window.removeEventListener("logged-out", loggedOut); };
  }, []);

  if (needsLogin) return <main><Login onDone={load} /></main>;
  if (!data) return <main>{error ? <><p role="alert" className="error">{error}</p><button className="btn" onClick={load}>Try again</button></> : <p className="mute">Loading…</p>}</main>;

  const openMeal = (meal: Meal) => setDraft({ ...meal, items: meal.items.map(draftItem) });
  const add = () => setAdding(true);
  const closeDraft = () => { setDraft(null); setAdding(false); };

  if (adding)
    return <main><AddFlow data={data} onBack={() => setAdding(false)} onItems={(items, meta) => {
      setDraft((current) => {
        const base = current ?? newDraft();
        const ai = meta?.provider ? { aiProvider: meta.provider, aiFallback: meta.fallback } : {};
        return { ...base, ...ai, items: [...base.items, ...items.map(draftItem)] };
      });
      setAdding(false);
    }} /></main>;

  if (draft)
    return <main><Confirm draft={draft} data={data} onChange={setDraft} onAdd={add} onDiscard={closeDraft} onFoods={load}
      onSaved={async () => { await load(); closeDraft(); setTab("today"); cheer("Meal logged! 🔥 Streak safe"); }} /></main>;

  return (
    <>
      <main key={tab}>
        {error && <p role="alert" className="error">{error}</p>}
        {tab === "today" && <Today data={data} onAdd={add} onOpen={openMeal} />}
        {tab === "progress" && <Progress data={data} reload={load} />}
        {tab === "history" && <History data={data} reload={load} onOpen={openMeal} />}
        {tab === "settings" && <Settings data={data} reload={load} onLogout={() => { setData(null); setNeedsLogin(true); }} />}
      </main>
      <nav>{TABS.map(([id, icon, label]) => <button key={id} className={tab === id ? "on" : ""} aria-current={tab === id} onClick={() => setTab(id)}><span aria-hidden="true">{icon}</span>{label}</button>)}</nav>
    </>
  );
}
