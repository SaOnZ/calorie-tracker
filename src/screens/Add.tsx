import { useEffect, useRef, useState } from "react";
import type { Data } from "../app.tsx";
import { api, lookupBarcode } from "../api.ts";
import { decodeBarcode } from "../barcode.ts";
import { fromPer100g, total, type AiItem, type Item, type Source } from "../core.ts";
import { shrinkPhoto } from "../photo.ts";

export type AddMode = "menu" | "photo" | "text" | "barcode" | "notfound" | "saved" | "manual";
type Props = {
  data: Data;
  initialMode?: AddMode;
  onItems: (items: (Item & { barcode?: string })[], meta?: { provider?: string; fallback?: boolean }) => void;
  onBack: () => void;
};

const NOTE_CHIPS = ["Half rice", "Kurang manis", "No kuah", "Shared ×½", "Air-fried", "No sambal"];
const TEXT_CHIPS = ["2 roti canai with dhal & teh o kosong", "Steamed chicken rice + extra veg", "Milo ais kurang manis"];

export function AddFlow({ data, initialMode = "menu", onItems, onBack }: Props) {
  const [mode, setMode] = useState<AddMode>(initialMode);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [words, setWords] = useState(""); // kept so a failed photo or text request loses nothing
  const [photo, setPhoto] = useState("");
  const [code, setCode] = useState("");
  const [isQrOnly, setIsQrOnly] = useState(false);
  const [savedQuery, setSavedQuery] = useState("");
  const [manualUnit, setManualUnit] = useState<"overall" | "per100g">("overall");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const go = (next: AddMode) => { setError(""); setMode(next); };
  const back = () => (mode === "menu" || mode === initialMode ? onBack() : go("menu"));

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
    const { name, kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sodium_mg, grams } = product;
    onItems([{ name, kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sodium_mg, grams, source: "barcode", barcode: saved?.barcode ?? gtin ?? key }]);
  });

  const addChip = (chip: string) => {
    const cur = words.trim();
    if (cur.toLowerCase().includes(chip.toLowerCase())) return;
    setWords(cur ? `${cur}, ${chip}` : chip);
  };

  if (busy) return <><button className="link" onClick={onBack}>‹ Cancel</button><div className="photo">⏳</div><p className="mute center" role="status">{busy}</p></>;

  const header = (title: string) => <><button className="link" onClick={back}>‹ Back</button><h1>{title}</h1>{error && <p role="alert" className="error">{error}</p>}</>;
  const picker = (label: string, work: (file: File) => Promise<void>, className = "btn") => <label className={className}>{label}<input className="hidden" type="file" accept="image/*" onChange={withFile(work)} /></label>;
  const loadPhoto = async (file: File) => {
    const dataUrl = await shrinkPhoto(file);
    if (alive.current) setPhoto(dataUrl);
  };

  if (mode === "photo")
    return <>{header("Photo")}
      <div className="steps">
        <div className={photo ? "done" : "on"}>{photo ? "✓ Photo" : "1. Take photo"}</div>
        <div className={photo ? "on" : ""}>2. Add note</div>
        <div>3. Review</div>
      </div>
      {photo ? <>
        <div className="photo preview"><img src={photo} alt="Meal preview" /></div>
        <label>Note (optional)<input value={words} onChange={(e) => setWords(e.target.value)} placeholder="e.g. half portion, no rice, kurang manis" /></label>
        <div className="tiny">Quick chips:</div>
        <div className="chips">
          {NOTE_CHIPS.map((c) => <button type="button" key={c} className={`chip ${words.toLowerCase().includes(c.toLowerCase()) ? "on" : ""}`} onClick={() => addChip(c)}>+ {c}</button>)}
        </div>
        <button className="btn" onClick={() => run("Estimating…", () => analyze("photo", { image: photo, text: words }))}>Estimate</button>
        {picker("📷 Retake / choose another", loadPhoto, "btn alt")}
      </> : <>
        <div className="photo">🍛</div>
        {picker("📷 Take or choose photo", loadPhoto)}
        <p className="tiny center">After picking a photo, you can add notes like “half rice” or “kurang manis” before AI scans it.</p>
      </>}
      {error && <button className="btn alt" onClick={() => go("manual")}>Enter by hand</button>}</>;

  if (mode === "text")
    return <>{header("Describe it")}
      <label>What did you eat?<textarea rows={3} value={words} onChange={(e) => setWords(e.target.value)} placeholder="nasi lemak with fried chicken and teh tarik" /></label>
      <div className="tiny">Quick examples:</div>
      <div className="chips">{TEXT_CHIPS.map((c) => <button type="button" key={c} className="chip" onClick={() => setWords(c)}>{c}</button>)}</div>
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
    const q = savedQuery.trim().toLowerCase();
    const filteredFoods = q ? data.foods.filter((f) => f.name.toLowerCase().includes(q)) : data.foods;
    const recent = data.meals.slice(0, 5);
    return <>{header("Saved")}
      {data.foods.length > 0 && <label style={{ marginTop: 0 }}><input placeholder="Search saved foods…" value={savedQuery} onChange={(e) => setSavedQuery(e.target.value)} /></label>}
      {!data.foods.length && !recent.length && <p className="mute">Nothing yet. Tap “Save as food” on a meal item.</p>}
      {filteredFoods.map((f) => <button key={f.id} className="card" onClick={() => onItems([{ name: f.name, kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g, fibre_g: f.fibre_g ?? 0, sugar_g: f.sugar_g ?? 0, sodium_mg: f.sodium_mg ?? 0, grams: f.grams, source: "saved", barcode: f.barcode ?? undefined }])}>
        <div className="row"><b>{f.name}</b><span>{Math.round(f.kcal)} kcal</span></div>
        <div className="tiny">{f.protein_g}g P · {f.carbs_g}g C · {f.fat_g}g F{(f.fibre_g ?? 0) > 0 ? ` · ${f.fibre_g}g fib` : ""}{f.grams > 0 ? ` · ${f.grams} g` : ""}</div>
        {f.barcode && <span className="tag" style={{ marginTop: 5 }}>{/^\d+$/.test(f.barcode) ? `Barcode ${f.barcode}` : "Saved QR"}</span>}
      </button>)}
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
          ? fromPer100g(n("grams"), { kcal: n("kcal"), protein_g: n("protein"), carbs_g: n("carbs"), fat_g: n("fat"), fibre_g: n("fibre"), sugar_g: n("sugar"), sodium_mg: n("sodium") })
          : { grams: n("grams"), kcal: n("kcal"), protein_g: n("protein"), carbs_g: n("carbs"), fat_g: n("fat"), fibre_g: n("fibre"), sugar_g: n("sugar"), sodium_mg: n("sodium") };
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
          <details style={{ marginTop: 6 }}>
            <summary className="mute">Optional: fibre, sugar &amp; sodium</summary>
            <div className="row">
              <label>fibre {manualUnit === "per100g" ? "/100 g" : "(g)"}<input name="fibre" type="number" inputMode="decimal" step="any" min="0" max={manualUnit === "per100g" ? 100 : 300} /></label>
              <label>sugar {manualUnit === "per100g" ? "/100 g" : "(g)"}<input name="sugar" type="number" inputMode="decimal" step="any" min="0" max={manualUnit === "per100g" ? 100 : 500} /></label>
              <label>sodium {manualUnit === "per100g" ? "mg/100g" : "(mg)"}<input name="sodium" type="number" inputMode="decimal" step="any" min="0" max={20000} /></label>
            </div>
          </details>
        </div>
        <button className="btn">Add to meal</button>
      </form></>;

  return <>{header("Add food")}<div className="grid">
    {([["📷", "Photo", "photo"], ["💬", "Text", "text"], ["▮▯▮", "Barcode / QR", "barcode"], ["⭐", "Saved", "saved"], ["✏️", "Manual", "manual"]] as const).map(([icon, label, next]) =>
      <button key={next} className="card tile" onClick={() => { setCode(""); setIsQrOnly(false); setPhoto(""); go(next); }}><span aria-hidden="true">{icon}</span>{label}</button>)}
  </div></>;
}
