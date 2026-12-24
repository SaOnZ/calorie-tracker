import { useState } from "react";
import type { Data, SavedFood } from "../app.tsx";
import { api } from "../api.ts";
import { localDate, targetFor } from "../core.ts";

export function Settings({ data, reload, onLogout }: { data: Data; reload: () => Promise<void>; onLogout: () => void }) {
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(0);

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
      await api(`foods/${food.id}`, "PUT", { ...food, name: form.get("name"), kcal_100g: Number(form.get("kcal")), default_grams: Number(form.get("grams")) });
      setEditing(0);
    }, "Food updated");

  return <>
    <h1>Settings</h1>
    <form className="card" onSubmit={(e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      void run(() => api("settings", "PUT", { target_kcal: Number(form.get("target")), from_date: localDate(new Date()), goal_kg: form.get("goal") ? Number(form.get("goal")) : undefined }), "Saved");
    }}>
      <label>Daily target (kcal)<input name="target" type="number" inputMode="numeric" min="1" max="10000" required defaultValue={targetFor(data.targets, localDate(new Date()))} /></label>
      <label>Goal weight (kg)<input name="goal" type="number" inputMode="decimal" step="0.1" min="20" max="400" defaultValue={data.goal_kg ?? ""} /></label>
      <button className="btn">Save</button>
    </form>
    {message && <p role="status" className="mute">{message}</p>}
    <h2>Saved foods</h2>
    {!data.foods.length && <p className="mute">None yet.</p>}
    {data.foods.map((f) => editing === f.id
      ? <form key={f.id} className="card" onSubmit={(e) => { e.preventDefault(); void saveFood(f, new FormData(e.currentTarget)); }}>
          <label>Name<input name="name" required maxLength={200} defaultValue={f.name} /></label>
          <label>kcal per 100 g<input name="kcal" type="number" step="any" min="0" max="900" required defaultValue={f.kcal_100g} /></label>
          <label>Usual grams<input name="grams" type="number" step="any" min="0" max="3000" required defaultValue={f.default_grams} /></label>
          <button className="btn">Save food</button>
        </form>
      : <div key={f.id} className="card row"><span>{f.name}</span><span>
          <button className="link" onClick={() => setEditing(f.id)}>Edit</button>{" "}
          <button className="link" onClick={() => confirm(`Delete ${f.name}?`) && run(() => api(`foods/${f.id}`, "DELETE"))}>Delete</button></span></div>)}
    <button className="btn alt" onClick={exportData}>Export data (JSON)</button>
    <button className="btn alt" onClick={async () => { try { await api("logout", "POST"); onLogout(); } catch (e) { setMessage((e as Error).message); } }}>Log out</button>
  </>;
}
