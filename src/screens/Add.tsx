import { useEffect, useRef, useState } from "react";
import type { Data } from "../app.tsx";
import { api, lookupBarcode } from "../api.ts";
import { decodeBarcode } from "../barcode.ts";
import { fromPer100g, total, type AiItem, type Item, type Source } from "../core.ts";
import { shrinkPhoto } from "../photo.ts";

type Mode = "menu" | "photo" | "text" | "barcode" | "notfound" | "saved" | "manual";
type Props = { data: Data; onItems: (items: (Item & { barcode?: string })[], meta?: { provider?: string; fallback?: boolean }) => void; onBack: () => void };

export function AddFlow({ data, onItems, onBack }: Props) {
  const [mode, setMode] = useState<Mode>("menu");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [words, setWords] = useState(""); // kept so a failed photo or text request loses nothing
  const [photo, setPhoto] = useState("");
  const [code, setCode] = useState("");
  const [isQrOnly, setIsQrOnly] = useState(false);
  const [manualUnit, setManualUnit] = useState<"overall" | "per100g">("overall");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const go = (next: Mode) => { setError(""); setMode(next); };
  const back = () => (mode === "menu" ? onBack() : go("menu"));

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label);
    setError("");
    try { await work(); }
    catch (e) { if (alive.current) setError((e as Error).message); }
    finally { if (alive.current) setBusy(""); }
  }

  async function analyze(source: Source, input: { image?: string; text?: string }, barcode?: string, mode: "meal" | "label" = "meal") {
    const { items, provider, fallback_reason } = await api<{ items: AiItem[]; provider?: string; fallback_reason?: string }>("analyze", "POST", { ...input, mode });
    // A nutrition label describes one product.
    if (alive.current) onItems((barcode ? items.slice(0, 1) : items).map((i) => ({ ...i, source, barcode })), { provider, fallback: Boolean(fallback_reason) });
  }

  const withFile = (work: (file: File) => Promise<void>) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void run("Working…", () => work(file));
  };

  const find = (key: string, gtin?: string) => run("Looking up…", async () => {
    const saved = data.foods.find((f) => f.barcode === key || (gtin && f.barcode === gtin));
    const product = saved ?? (gtin ? await lookupBarcode(gtin) : null);
    if (!alive.current) return;
    if (!product) { setCode(key); setIsQrOnly(!gtin); return go("notfound"); }
    const { name, kcal, protein_g, carbs_g, fat_g, grams } = product;
    onItems([{ name, kcal, protein_g, carbs_g, fat_g, grams, source: "barcode", barcode: saved?.barcode ?? gtin ?? key }]);
  });

  if (busy) return <><button className="link" onClick={onBack}>‹ Cancel</button><div className="photo">⏳</div><p className="mute center" role="status">{busy}</p></>;

  const header = (title: string) => <><button className="link" onClick={back}>‹ Back</button><h1>{title}</h1>{error && <p role="alert" className="error">{error}</p>}</>;
  const picker = (label: string, work: (file: File) => Promise<void>, className = "btn") => <label className={className}>{label}<input className="hidden" type="file" accept="image/*" onChange={withFile(work)} /></label>;
  const loadPhoto = async (file: File) => {
    const dataUrl = await shrinkPhoto(file);
    if (alive.current) setPhoto(dataUrl);
  };

  if (mode === "photo")
    return <>{header("Photo")}
      {photo ? <>
        <div className="photo preview"><img src={photo} alt="Meal preview" /></div>
        <label>Note (optional)<input value={words} onChange={(e) => setWords(e.target.value)} placeholder="e.g. half portion, no rice, kurang manis" /></label>
        <button className="btn" onClick={() => run("Estimating…", () => analyze("photo", { image: photo, text: words }))}>Estimate</button>
        {picker("📷 Retake / choose another", loadPhoto, "btn alt")}
      </> : <>
        <div className="photo">🍛</div>
        {picker("📷 Take or choose photo", loadPhoto)}
      </>}
      {error && <button className="btn alt" onClick={() => go("manual")}>Enter by hand</button>}</>;

  if (mode === "text")
    return <>{header("Describe it")}
      <label>What did you eat?<textarea rows={3} value={words} onChange={(e) => setWords(e.target.value)} placeholder="nasi lemak with fried chicken and teh tarik" /></label>
      <button className="btn" disabled={!words.trim()} onClick={() => run("Estimating…", () => analyze("text", { text: words }))}>Estimate</button>
      {error && <button className="btn alt" onClick={() => go("manual")}>Enter by hand</button>}</>;

  if (mode === "barcode")
    return <>{header("Barcode or QR")}<div className="photo">▮▯▮▮▯▮</div>
      {picker("📷 Photograph barcode or QR", async (file) => {
        const scanned = await decodeBarcode(file);
        if (!scanned) throw new Error("No barcode or QR code found. Move closer, or type the digits.");
        await find(scanned.key, scanned.gtin);
      })}
      <form onSubmit={(e) => { e.preventDefault(); const digits = code.trim(); void find(digits, digits); }}>
        <label>Or type the barcode digits<input inputMode="numeric" pattern="\d{3,14}" required value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <button className="btn alt">Look up</button>
      </form>
      <p className="mute">Barcode data from <a href="https://openfoodfacts.org">Open Food Facts</a>. Supports GS1 and packaging QR codes.</p></>;

  if (mode === "notfound") {
    const shownCode = code.length > 80 ? `${code.slice(0, 80)}…` : code;
    return <>{header("Not found")}<div className="card">
        {isQrOnly
          ? <>This QR code has no product barcode. Add the food once from its nutrition label or by hand, and the next scan of this QR code will find it.<div className="mute" style={{ overflowWrap: "anywhere", marginTop: 6 }}>{shownCode}</div></>
          : <>{shownCode} is not in the database. Add it once and the next scan will find it.</>}
      </div>
      {picker("📷 Photograph nutrition label", async (file) => analyze("photo", { image: await shrinkPhoto(file, 1600), text: "Read this nutrition label." }, code, "label"))}
      <button className="btn alt" onClick={() => go("manual")}>Type values</button></>;
  }

  if (mode === "saved") {
    const recent = data.meals.slice(0, 5);
    return <>{header("Saved")}
      {!data.foods.length && !recent.length && <p className="mute">Nothing yet. Tap “Save as food” on a meal item.</p>}
      {data.foods.map((f) => <button key={f.id} className="card" onClick={() => onItems([{ name: f.name, kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g, grams: f.grams, source: "saved", barcode: f.barcode ?? undefined }])}>
        <div className="row"><b>{f.name}</b><span>{Math.round(f.kcal)} kcal</span></div>
        <div className="mute">{f.protein_g}g P · {f.carbs_g}g C · {f.fat_g}g F{f.grams > 0 ? ` · ${f.grams} g` : ""}</div></button>)}
      {recent.length > 0 && <h2>Repeat a recent meal</h2>}
      {recent.map((m) => <button key={m.id} className="card" onClick={() => onItems(m.items.map((i) => ({ ...i, source: "saved" })))}>
        <div className="row"><b>{m.type} · {m.local_date.slice(5)}</b><span>{total(m.items, "kcal")} kcal</span></div><div className="mute">{m.items.map((i) => i.name).join(", ")}</div></button>)}</>;
  }

  if (mode === "manual")
    return <>{header("Manual")}
      <div className="seg">
        <button type="button" className={manualUnit === "overall" ? "on" : ""} onClick={() => setManualUnit("overall")}>Overall</button>
        <button type="button" className={manualUnit === "per100g" ? "on" : ""} onClick={() => setManualUnit("per100g")}>Per 100 g</button>
      </div>
      <form key={manualUnit} onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const n = (key: string) => Number(form.get(key) || 0);
        const name = String(form.get("name"));
        const entry = manualUnit === "per100g"
          ? fromPer100g(n("grams"), { kcal: n("kcal"), protein_g: n("protein"), carbs_g: n("carbs"), fat_g: n("fat") })
          : { grams: n("grams"), kcal: n("kcal"), protein_g: n("protein"), carbs_g: n("carbs"), fat_g: n("fat") };
        onItems([{ name, ...entry, source: "manual", barcode: code || undefined }]);
      }}>
        <div className="card">
          <label>Name<input name="name" required maxLength={200} defaultValue={words.slice(0, 200)} /></label>
          {manualUnit === "overall" ? <>
            <label>Calories (kcal)<input name="kcal" type="number" inputMode="decimal" step="any" min="0" max="5000" required /></label>
            <div className="row">{["protein", "carbs", "fat"].map((k) => <label key={k}>{k} (g)<input name={k} type="number" inputMode="decimal" step="any" min="0" max="500" /></label>)}</div>
            <label>Grams (optional)<input name="grams" type="number" inputMode="decimal" step="any" min="0" max="5000" /></label>
          </> : <>
            <label>Grams eaten<input name="grams" type="number" inputMode="decimal" step="any" min="0" max="5000" required /></label>
            <label>kcal per 100 g<input name="kcal" type="number" inputMode="decimal" step="any" min="0" max="900" required /></label>
            <div className="row">{["protein", "carbs", "fat"].map((k) => <label key={k}>{k} /100 g<input name={k} type="number" inputMode="decimal" step="any" min="0" max="100" /></label>)}</div>
          </>}
        </div>
        <button className="btn">Add to meal</button>
      </form></>;

  return <>{header("Add food")}<div className="grid">
    {([["📷", "Photo", "photo"], ["💬", "Text", "text"], ["▮▯▮", "Barcode / QR", "barcode"], ["⭐", "Saved", "saved"], ["✏️", "Manual", "manual"]] as const).map(([icon, label, next]) =>
      <button key={next} className="card tile" onClick={() => { setCode(""); setIsQrOnly(false); setPhoto(""); go(next); }}><span aria-hidden="true">{icon}</span>{label}</button>)}
  </div></>;
}
