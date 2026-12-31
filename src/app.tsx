import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api.ts";
import { localDate, mealType, type Food, type Item, type Meal, type Target } from "./core.ts";
import type { Profile } from "./nutrition.ts";
import { AddFlow, type AddMode } from "./screens/Add.tsx";
import { Confirm } from "./screens/Confirm.tsx";
import { History } from "./screens/History.tsx";
import { Login } from "./screens/Login.tsx";
import { Progress } from "./screens/Progress.tsx";
import { Settings } from "./screens/Settings.tsx";
import { Today } from "./screens/Today.tsx";

export type SavedFood = Food & { id: number; barcode: string | null; grams: number };
export type Weight = { local_date: string; kg: number };
export type Water = { local_date: string; ml: number };
export type Data = { meals: Meal[]; foods: SavedFood[]; weights: Weight[]; water: Water[]; goal_kg: number | null; water_goal_ml: number; targets: Target[]; profile: Profile | null };
export type NutritionBase = { grams: number; kcal: number; protein_g: number; carbs_g: number; fat_g: number; fibre_g: number; sugar_g: number; sodium_mg: number };
export type DraftItem = Item & { key: string; barcode?: string; kept?: boolean; base?: NutritionBase };
export type Draft = Omit<Meal, "items"> & { items: DraftItem[]; aiProvider?: string; aiFallback?: boolean };

export const draftItem = (item: Item & { barcode?: string }): DraftItem => ({
  ...item,
  fibre_g: item.fibre_g ?? 0,
  sugar_g: item.sugar_g ?? 0,
  sodium_mg: item.sodium_mg ?? 0,
  key: crypto.randomUUID(),
  base: item.grams > 0 ? {
    grams: item.grams,
    kcal: item.kcal,
    protein_g: item.protein_g,
    carbs_g: item.carbs_g,
    fat_g: item.fat_g,
    fibre_g: item.fibre_g ?? 0,
    sugar_g: item.sugar_g ?? 0,
    sodium_mg: item.sodium_mg ?? 0,
  } : undefined,
});

export function newDraft(slot?: Meal["type"]): Draft {
  const now = new Date();
  return { id: crypto.randomUUID(), local_date: localDate(now), eaten_at: now.toTimeString().slice(0, 5), type: slot ?? mealType(now.getHours()), items: [] };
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

export function App() {
  const [tab, setTab] = useState<"today" | "progress" | "history" | "settings">("today");
  const [data, setData] = useState<Data | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [adding, setAdding] = useState<{ mode: AddMode; slot?: Meal["type"] } | null>(null);

  const latest = useRef(0);

  async function load() {
    const request = ++latest.current;
    try {
      const [meals, foods, weights, water, settings] = await Promise.all([
        api<Meal[]>("meals"),
        api<SavedFood[]>("foods"),
        api<Weight[]>("weights"),
        api<Water[]>("water"),
        api<Pick<Data, "goal_kg" | "water_goal_ml" | "targets" | "profile">>("settings"),
      ]);
      if (request !== latest.current) return; // a newer load is on its way
      setData({ meals, foods, weights, water, ...settings, water_goal_ml: settings.water_goal_ml || 2500 });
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
  const repeatMeal = (meal: Meal) => setDraft({ ...newDraft(meal.type), items: meal.items.map((i) => draftItem({ ...i, source: "saved" })) });
  const openAdd = (mode: AddMode = "menu", slot?: Meal["type"]) => setAdding({ mode, slot });
  const closeDraft = () => { setDraft(null); setAdding(null); };

  if (adding)
    return <main><AddFlow data={data} initialMode={adding.mode} onBack={() => setAdding(null)} onItems={(items, meta) => {
      setDraft((current) => {
        const base = current ?? newDraft(adding.slot);
        const ai = meta?.provider ? { aiProvider: meta.provider, aiFallback: meta.fallback } : {};
        return { ...base, ...ai, items: [...base.items, ...items.map(draftItem)] };
      });
      setAdding(null);
    }} /></main>;

  if (draft)
    return <main><Confirm draft={draft} data={data} onChange={setDraft} onAdd={() => openAdd("menu")} onDiscard={closeDraft} onFoods={load}
      onSaved={async () => { await load(); closeDraft(); setTab("today"); cheer("Meal logged! 🔥 Streak safe"); }} /></main>;

  return (
    <>
      <main key={tab}>
        {error && <p role="alert" className="error">{error}</p>}
        {tab === "today" && <Today data={data} reload={load} onAdd={openAdd} onOpen={openMeal} />}
        {tab === "progress" && <Progress data={data} reload={load} />}
        {tab === "history" && <History data={data} reload={load} onOpen={openMeal} onRepeat={repeatMeal} />}
        {tab === "settings" && <Settings data={data} reload={load} onLogout={() => { setData(null); setNeedsLogin(true); }} />}
      </main>
      <nav>
        <button className={tab === "today" ? "on" : ""} aria-current={tab === "today"} onClick={() => setTab("today")}><span aria-hidden="true">🏠</span>Today</button>
        <button className={tab === "progress" ? "on" : ""} aria-current={tab === "progress"} onClick={() => setTab("progress")}><span aria-hidden="true">📈</span>Insights</button>
        <button className="fab" aria-label="Add food" onClick={() => openAdd("menu")}>+</button>
        <button className={tab === "history" ? "on" : ""} aria-current={tab === "history"} onClick={() => setTab("history")}><span aria-hidden="true">🗓</span>History</button>
        <button className={tab === "settings" ? "on" : ""} aria-current={tab === "settings"} onClick={() => setTab("settings")}><span aria-hidden="true">⚙️</span>Settings</button>
      </nav>
    </>
  );
}
