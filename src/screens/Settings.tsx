import { useState } from "react";
import type { Data, SavedFood } from "../app.tsx";
import { api } from "../api.ts";
import { localDate } from "../core.ts";
import { Targets } from "./Targets.tsx";

export function Settings({ data, reload, onLogout }: { data: Data; reload: () => Promise<void>; onLogout: () => void }) {
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(0);
  const [query, setQuery] = useState("");

  async function run(work: () => Promise<unknown>, done = "") {
    try { await work(); await reload(); setMessage(done); }
    catch (e) { setMessage((e as Error).message); }
  }

  const exportData = () => run(async () => {
    const file = new File([JSON.stringify(await api("export"), null, 2)], `calories-${localDate(new Date())}.json`, { type: "application/json" });
    // iPhone home-screen apps handle the share sheet far better than a download link.
    if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch((e) => { if (e.name !== "AbortError") throw e; });
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
    URL.revokeObjectURL(url);
  });

  const saveFood = (food: SavedFood, form: FormData) =>
    run(async () => {
      const n = (key: string) => Number(form.get(key) || 0);
      await api(`foods/${food.id}`, "PUT", {
        ...food,
        name: form.get("name"),
        kcal: n("kcal"),
        protein_g: n("protein"),
        carbs_g: n("carbs"),
        fat_g: n("fat"),
        fibre_g: n("fibre"),
        sugar_g: n("sugar"),
        sodium_mg: n("sodium"),
        grams: n("grams"),
      });
      setEditing(0);
    }, "Food updated");

  const q = query.trim().toLowerCase();
  const filteredFoods = q ? data.foods.filter((f) => f.name.toLowerCase().includes(q)) : data.foods;

  return <>
    <h1>Settings</h1>
    <Targets data={data} run={run} />
    {message && <p role="status" className="mute">{message}</p>}
    <h2><span>Saved foods ({data.foods.length})</span><span className="tiny">Barcode / QR</span></h2>
    {data.foods.length > 0 && <label style={{ marginTop: 0 }}><input placeholder="Search saved foods…" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}
    {!data.foods.length && <p className="mute">None yet.</p>}
    {filteredFoods.map((f) => editing === f.id
      ? <form key={f.id} className="card" onSubmit={(e) => { e.preventDefault(); void saveFood(f, new FormData(e.currentTarget)); }}>
          <label>Name<input name="name" required maxLength={200} defaultValue={f.name} /></label>
          <label>Calories (kcal)<input name="kcal" type="number" step="any" min="0" max="5000" required defaultValue={f.kcal} /></label>
          <div className="row">
            <label>protein (g)<input name="protein" type="number" step="any" min="0" max="500" defaultValue={f.protein_g} /></label>
            <label>carbs (g)<input name="carbs" type="number" step="any" min="0" max="500" defaultValue={f.carbs_g} /></label>
            <label>fat (g)<input name="fat" type="number" step="any" min="0" max="500" defaultValue={f.fat_g} /></label>
          </div>
          <div className="row">
            <label>fibre (g)<input name="fibre" type="number" step="any" min="0" max="300" defaultValue={f.fibre_g ?? 0} /></label>
            <label>sugar (g)<input name="sugar" type="number" step="any" min="0" max="500" defaultValue={f.sugar_g ?? 0} /></label>
            <label>sodium (mg)<input name="sodium" type="number" step="any" min="0" max="20000" defaultValue={f.sodium_mg ?? 0} /></label>
          </div>
          <label>Serving grams (optional)<input name="grams" type="number" step="any" min="0" max="5000" defaultValue={f.grams || ""} /></label>
          <button className="btn">Save food</button>
        </form>
      : <div key={f.id} className="card">
          <div className="row"><b>{f.name}</b><span className="tiny"><b>{Math.round(f.kcal)} kcal</b></span></div>
          <div className="tiny" style={{ margin: "2px 0 4px" }}>{f.protein_g}g P · {f.carbs_g}g C · {f.fat_g}g F{(f.fibre_g ?? 0) > 0 ? ` · ${f.fibre_g}g fib` : ""}{f.barcode ? ` · ${/^\d+$/.test(f.barcode) ? f.barcode : "Saved QR"}` : ""}</div>
          <div className="row"><button className="link" onClick={() => setEditing(f.id)}>Edit</button><button className="link warn" onClick={() => confirm(`Delete ${f.name}?`) && run(() => api(`foods/${f.id}`, "DELETE"))}>Delete</button></div>
        </div>)}
    <button className="btn alt" onClick={exportData}>Export data (JSON)</button>
    <button className="btn alt" onClick={async () => { try { await api("logout", "POST"); onLogout(); } catch (e) { setMessage((e as Error).message); } }}>Log out</button>
  </>;
}
