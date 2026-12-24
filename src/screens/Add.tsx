import { useEffect, useRef, useState } from "react";
import type { Data } from "../app.tsx";
import { api, lookupBarcode } from "../api.ts";
import { decodeBarcode } from "../barcode.ts";
import { total, type AiItem, type Item, type Source } from "../core.ts";
import { shrinkPhoto } from "../photo.ts";

type Mode = "menu" | "photo" | "text" | "barcode" | "notfound" | "saved" | "manual";
type Props = { data: Data; onItems: (items: (Item & { barcode?: string })[], meta?: { provider?: string; fallback?: boolean }) => void; onBack: () => void };

export function AddFlow({ data, onItems, onBack }: Props) {
  const [mode, setMode] = useState<Mode>("menu");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [words, setWords] = useState(""); // kept so a failed photo or text request loses nothing
  const [code, setCode] = useState("");
  const [isQrOnly, setIsQrOnly] = useState(false);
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
    const { name, kcal_100g, protein_100g, carbs_100g, fat_100g } = product;
    onItems([{ name, kcal_100g, protein_100g, carbs_100g, fat_100g, grams: saved?.default_grams ?? 100, source: "barcode", barcode: saved?.barcode ?? gtin ?? key }]);
  });

  if (busy) return <><button className="link" onClick={onBack}>‹ Cancel</button><div className="photo">⏳</div><p className="mute center" role="status">{busy}</p></>;

  const header = (title: string) => <><button className="link" onClick={back}>‹ Back</button><h1>{title}</h1>{error && <p role="alert" className="error">{error}</p>}</>;
  const picker = (label: string, work: (file: File) => Promise<void>) => <label className="btn">{label}<input className="hidden" type="file" accept="image/*" onChange={withFile(work)} /></label>;

  if (mode === "photo")
    return <>{header("Photo")}<div className="photo">🍛</div>
      <label>Note (optional)<input value={words} onChange={(e) => setWords(e.target.value)} placeholder="e.g. half portion, no rice" /></label>
      {picker("📷 Take or choose photo", async (file) => analyze("photo", { image: await shrinkPhoto(file), text: words }))}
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
      {data.foods.map((f) => <button key={f.id} className="card" onClick={() => onItems([{ ...f, grams: f.default_grams, source: "saved", barcode: f.barcode ?? undefined }])}>
        <div className="row"><b>{f.name}</b><span>{total([{ ...f, grams: f.default_grams, source: "saved" }], "kcal")} kcal</span></div><div className="mute">{f.default_grams} g</div></button>)}
      {recent.length > 0 && <h2>Repeat a recent meal</h2>}
      {recent.map((m) => <button key={m.id} className="card" onClick={() => onItems(m.items.map((i) => ({ ...i, source: "saved" })))}>
        <div className="row"><b>{m.type} · {m.local_date.slice(5)}</b><span>{total(m.items, "kcal")} kcal</span></div><div className="mute">{m.items.map((i) => i.name).join(", ")}</div></button>)}</>;
  }

  if (mode === "manual")
    return <>{header("Manual")}
      <form onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const n = (key: string) => Number(form.get(key) || 0);
        onItems([{ name: String(form.get("name")), grams: n("grams"), kcal_100g: n("kcal"), protein_100g: n("protein"), carbs_100g: n("carbs"), fat_100g: n("fat"), source: "manual", barcode: code || undefined }]);
      }}>
        <div className="card">
          <label>Name<input name="name" required maxLength={200} defaultValue={words.slice(0, 200)} /></label>
          <label>Grams<input name="grams" type="number" inputMode="decimal" step="any" min="0" max="3000" required /></label>
          <label>kcal per 100 g<input name="kcal" type="number" inputMode="decimal" step="any" min="0" max="900" required /></label>
          <div className="row">{["protein", "carbs", "fat"].map((k) => <label key={k}>{k} /100 g<input name={k} type="number" inputMode="decimal" step="any" min="0" max="100" /></label>)}</div>
        </div>
        <button className="btn">Add to meal</button>
      </form></>;

  return <>{header("Add food")}<div className="grid">
    {([["📷", "Photo", "photo"], ["💬", "Text", "text"], ["▮▯▮", "Barcode / QR", "barcode"], ["⭐", "Saved", "saved"], ["✏️", "Manual", "manual"]] as const).map(([icon, label, next]) =>
      <button key={next} className="card tile" onClick={() => { setCode(""); setIsQrOnly(false); go(next); }}><span aria-hidden="true">{icon}</span>{label}</button>)}
  </div></>;
}
