// Temporary iPhone diagnostics page. The real screens replace it once these checks pass on the phone.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { api, lookupBarcode } from "./api.ts";
import { decodeBarcode } from "./barcode.ts";
import { localDate } from "./core.ts";
import { shrinkPhoto } from "./photo.ts";

function App() {
  const [log, setLog] = useState<string[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const say = (line: string) => setLog((old) => [line, ...old]);
  const run = (name: string, work: () => Promise<unknown>) => async () => {
    say(`${name}: working…`);
    try { say(`${name}: OK ${JSON.stringify(await work())}`); }
    catch (error) { say(`${name}: FAILED ${String(error)}`); }
  };
  const pick = (name: string, work: (file: File) => Promise<unknown>) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void run(name, () => work(file))();
  };

  return (
    <main style={{ font: "16px system-ui", padding: "calc(16px + env(safe-area-inset-top)) 16px", wordBreak: "break-word" }}>
      <h1>iPhone checks</h1>
      <form onSubmit={(e) => { e.preventDefault(); const token = new FormData(e.currentTarget).get("token"); void run("1. Login", () => api("login", "POST", { token }))(); }}>
        <input name="token" type="password" placeholder="Access token" aria-label="Access token" /> <button>Log in</button>
      </form>
      <p><label>2. Food photo <input type="file" accept="image/*" onChange={pick("2. Photo AI", async (file) => {
        const reply = await api<{ items: any[]; provider: string }>("analyze", "POST", { image: await shrinkPhoto(file) });
        setItems(reply.items);
        return reply;
      })} /></label></p>
      <p><label>3. Barcode photo <input type="file" accept="image/*" onChange={pick("3. Barcode", async (file) => {
        const code = await decodeBarcode(file);
        return { code, product: code ? await lookupBarcode(code) : null };
      })} /></label></p>
      <p><button disabled={!items.length} onClick={run("4. Save", async () => {
        const now = new Date();
        await api("meals", "POST", { id: crypto.randomUUID(), local_date: localDate(now), eaten_at: now.toTimeString().slice(0, 5), type: "Snack", items: items.map((i) => ({ ...i, source: "photo" })) });
        return { meals_saved: (await api<any[]>("meals")).length };
      })}>4. Save the photo result</button></p>
      {log.map((line, i) => <pre key={log.length - i} style={{ whiteSpace: "pre-wrap" }}>{line}</pre>)}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
