import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index.ts";

// Just enough of D1 on top of real SQLite.
function d1() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").sort()) db.exec(readFileSync(`migrations/${file}`, "utf8"));
  const prepare = (sql: string, args: any[] = []) => ({
    bind: (...a: any[]) => prepare(sql, a),
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return { prepare, batch: async (list: any[]) => { for (const s of list) await s.run(); } };
}

const reply = (content: string, status = 200) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
const geminiReply = (parts: object[], status = 200) => new Response(JSON.stringify({ candidates: [{ content: { parts } }] }), { status });
const good = JSON.stringify({ items: [{ name: "Rice", grams: 180, kcal: 234, protein_g: 5.4, carbs_g: 50.4, fat_g: 0, fibre_g: 1, sugar_g: 0, sodium_mg: 10 }] });
const meal = { id: "m1", local_date: "2026-12-24", eaten_at: "19:30", type: "Dinner", items: [{ name: "Rice", grams: 180, kcal: 234, protein_g: 5.4, carbs_g: 50.4, fat_g: 0, fibre_g: 1, sugar_g: 0, sodium_mg: 10, source: "photo" }] };

let env: any;
let session: string;
beforeEach(async () => {
  env = { APP_TOKEN: "secret", GROQ_API_KEY: "k", GROQ_MODEL: "g", FALLBACK_MODEL: "f", DB: d1(), AI: { run: vi.fn(async () => ({ response: good })) } };
  session = (await login("secret")).headers.get("set-cookie")!.split(";")[0];
});
afterEach(() => vi.unstubAllGlobals());

const call = (path: string, method = "GET", body?: unknown, cookie = session, headers: Record<string, string> = {}) =>
  worker.fetch(new Request("https://x.dev" + path, { method, headers: { cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env);
const login = (token: string, ip = "1.1.1.1") => worker.fetch(new Request("https://x.dev/api/login", { method: "POST", headers: { "cf-connecting-ip": ip }, body: JSON.stringify({ token }) }), env);

describe("auth", () => {
  it("blocks requests without a real session, including the token used as a cookie", async () => {
    for (const cookie of ["", "session=wrong", "session=secret", "session=%"]) expect((await call("/api/export", "GET", undefined, cookie)).status).toBe(401);
  });
  it("logs in with the token only and sets a random session cookie", async () => {
    expect((await login("bad")).status).toBe(401);
    const ok = await login("secret");
    expect(ok.headers.get("set-cookie")).toMatch(/^session=[0-9a-f]{64}; .*HttpOnly.*Secure.*SameSite=Strict/);
  });
  it("ends the session on logout and when the token changes", async () => {
    await call("/api/logout", "POST");
    expect((await call("/api/meals")).status).toBe(401);
    session = (await login("secret")).headers.get("set-cookie")!.split(";")[0];
    env.APP_TOKEN = "rotated";
    expect((await call("/api/meals")).status).toBe(401);
  });
  it("locks out an address after 5 wrong tokens, but not others", async () => {
    for (let i = 0; i < 5; i++) expect((await login("bad", "6.6.6.6")).status).toBe(401);
    expect((await login("secret", "6.6.6.6")).status).toBe(429);
    expect((await login("secret", "7.7.7.7")).status).toBe(200);
    expect((await call("/api/meals")).status).toBe(200);
  });
  it("treats one IPv6 /64 as one address", async () => {
    for (let i = 0; i < 5; i++) await login("bad", `2001:db8:1:2::${i + 1}`);
    expect((await login("secret", "2001:db8:1:2:aaaa:bbbb:cccc:dddd")).status).toBe(429);
    expect((await login("secret", "2001:db8:1:3::1")).status).toBe(200);
  });
  it("writes nothing for a refused attempt", async () => {
    for (let i = 0; i < 5; i++) await login("bad", "6.6.6.6");
    const writes: string[] = [];
    const prepare = env.DB.prepare;
    env.DB.prepare = (sql: string) => { if (/^(INSERT|DELETE)/.test(sql) && !sql.includes("at < ?")) writes.push(sql); return prepare(sql); };
    expect((await login("bad", "6.6.6.6")).status).toBe(429);
    expect(writes).toEqual([]);
  });
  it("stops reading an oversized login without a length header", async () => {
    let sent = 0;
    const body = new ReadableStream({ pull(c) { if (sent++ > 100) return c.close(); c.enqueue(new Uint8Array(1000)); } });
    const res = await worker.fetch(new Request("https://x.dev/api/login", { method: "POST", body, duplex: "half" } as RequestInit), env);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(10);
  });
  it("does not let strangers block a network that has logged in before", async () => {
    for (let i = 0; i < 50; i++) await login("bad", `10.0.0.${i}`);
    expect((await login("secret", "1.1.1.1")).status).toBe(200);
    expect((await login("secret", "9.9.9.9")).status).toBe(429);
  });
  it("caps wrong tokens across all addresses", async () => {
    for (let i = 0; i < 50; i++) await login("bad", `10.0.0.${i}`);
    expect((await login("bad", "10.0.1.1")).status).toBe(429);
  });
  it("refuses changes from another site", async () => {
    expect((await call("/api/meals", "POST", meal, session, { origin: "https://evil.example" })).status).toBe(403);
  });
  it("does not read the body before checking the session", async () => {
    expect((await call("/api/meals", "POST", "x".repeat(3_100_000), "")).status).toBe(401);
  });
});

describe("analyze", () => {
  it("uses Groq first", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(good)));
    expect(await (await call("/api/analyze", "POST", { text: "rice" })).json()).toMatchObject({ provider: "groq", items: [{ name: "Rice" }] });
  });
  it.each([reply("", 429), reply("not json")])("falls back when Groq fails", async (res) => {
    vi.stubGlobal("fetch", vi.fn(async () => res));
    expect(await (await call("/api/analyze", "POST", { text: "rice" })).json()).toMatchObject({ provider: "workers-ai" });
  });
  it("says why the main AI was skipped", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply("model not found", 404)));
    expect(await (await call("/api/analyze", "POST", { text: "rice" })).json()).toMatchObject({ fallback_reason: "Error: Groq 404" });
  });
  it("returns 502 when both fail and 400 for no input", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply("", 500)));
    env.AI.run = vi.fn(async () => { throw new Error("quota"); });
    expect((await call("/api/analyze", "POST", { text: "rice" })).status).toBe(502);
    expect((await call("/api/analyze", "POST", {})).status).toBe(400);
  });
  it("uses Gemini first when configured, sends image inlineData, structured schema, and skips thought parts", async () => {
    env.GEMINI_API_KEY = "gem-key";
    env.GEMINI_MODEL = "gemini-3.8-flash";
    env.GEMINI_THINKING = "LOW";
    const fetchMock = vi.fn(async () => geminiReply([{ thought: true, text: "thinking..." }, { text: good }]));
    vi.stubGlobal("fetch", fetchMock);
    const out = await (await call("/api/analyze", "POST", { text: "rice", image: "data:image/jpeg;base64,YWJj" })).json();
    expect(out).toMatchObject({ provider: "gemini", items: [{ name: "Rice" }] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(url).not.toContain("key=");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("gem-key");
    const sent = JSON.parse(String(init.body));
    expect(sent.contents[0].parts).toEqual([{ text: "rice" }, { inlineData: { mimeType: "image/jpeg", data: "YWJj" } }]);
    expect(sent.generationConfig.responseMimeType).toBe("application/json");
    expect(sent.generationConfig.responseSchema).toMatchObject({ type: "OBJECT", required: ["items"] });
    expect(sent.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
  });
  it("uses the nutrition-label prompt when mode is label", async () => {
    env.GEMINI_API_KEY = "gem-key";
    env.GEMINI_MODEL = "gemini-3.8-flash";
    const fetchMock = vi.fn(async () => geminiReply([{ text: good }]));
    vi.stubGlobal("fetch", fetchMock);
    await call("/api/analyze", "POST", { text: "Read this.", mode: "label" });
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent.systemInstruction.parts[0].text).toContain("nutrition facts labels");
    expect(sent.systemInstruction.parts[0].text).toContain("4.184");
  });
  it("falls back across comma-separated Gemini models before Groq", async () => {
    env.GEMINI_API_KEY = "gem-key";
    env.GEMINI_MODEL = "gemini-primary, gemini-backup";
    const fetchMock = vi.fn(async (url: string) => url.includes("gemini-primary") ? geminiReply([], 503) : geminiReply([{ text: good }]));
    vi.stubGlobal("fetch", fetchMock);
    expect(await (await call("/api/analyze", "POST", { text: "rice" })).json()).toMatchObject({ provider: "gemini", items: [{ name: "Rice" }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String((fetchMock.mock.calls[1] as unknown as [string])[0])).toContain("gemini-backup:generateContent");
  });
  it("falls back from Gemini to Groq when Gemini fails", async () => {
    env.GEMINI_API_KEY = "gem-key";
    env.GEMINI_MODEL = "gemini-3.8-flash";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("googleapis") ? geminiReply([], 429) : reply(good)));
    expect(await (await call("/api/analyze", "POST", { text: "rice" })).json()).toMatchObject({ provider: "groq", fallback_reason: "Error: Gemini 429" });
  });
  it("falls back from Gemini directly to Workers AI when Groq is omitted", async () => {
    env.GEMINI_API_KEY = "gem-key";
    env.GEMINI_MODEL = "gemini-3.8-flash";
    delete env.GROQ_API_KEY;
    const fetchMock = vi.fn(async () => geminiReply([], 503));
    vi.stubGlobal("fetch", fetchMock);
    expect(await (await call("/api/analyze", "POST", { text: "rice" })).json()).toMatchObject({ provider: "workers-ai", fallback_reason: "Error: Gemini 503" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("falls back from Gemini to Groq to Workers AI and records both reasons", async () => {
    env.GEMINI_API_KEY = "gem-key";
    env.GEMINI_MODEL = "gemini-3.8-flash";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("googleapis") ? geminiReply([], 429) : reply("", 500)));
    expect(await (await call("/api/analyze", "POST", { text: "rice" })).json()).toMatchObject({ provider: "workers-ai", fallback_reason: "Error: Gemini 429; Error: Groq 500" });
  });
});

describe("data", () => {
  it("saves a meal once even when posted twice, then deletes it", async () => {
    await call("/api/meals", "POST", meal);
    await call("/api/meals", "POST", meal);
    const list: any = await (await call("/api/meals")).json();
    expect(list).toHaveLength(1);
    expect(list[0].items).toHaveLength(1);
    await call("/api/meals/m1", "DELETE");
    expect(await (await call("/api/meals")).json()).toEqual([]);
  });
  it("rejects an invalid item", async () => expect((await call("/api/meals", "POST", { ...meal, items: [{ ...meal.items[0], grams: -5 }] })).status).toBe(400));
  it("stores macro targets and the calculator profile, and rejects bad ones", async () => {
    const profile = { sex: "male", age: 30, height_cm: 170, activity: 1.4, deficit: 500, protein_per_kg: 1.6, pregnant: false, eating_disorder: false, medical: false, doctor_ok: false };
    const out: any = await (await call("/api/settings", "PUT", { profile, target_kcal: 1905, protein_g: 116, carbs_g: 241, fat_g: 53, from_date: "2026-12-24" })).json();
    expect(out.profile).toEqual(profile);
    expect(out.targets[0]).toEqual({ from_date: "2026-12-24", kcal: 1905, protein_g: 116, carbs_g: 241, fat_g: 53 });
    expect((await call("/api/settings", "PUT", { profile: { ...profile, age: "x" } })).status).toBe(400);
  });
  it("can record that there is no target", async () => {
    const out: any = await (await call("/api/settings", "PUT", { target_kcal: 0, from_date: "2026-12-24" })).json();
    expect(out.targets).toEqual([{ from_date: "2026-12-24", kcal: 0, protein_g: null, carbs_g: null, fat_g: null }]);
  });
  it("deletes a weigh-in", async () => {
    await call("/api/weights", "POST", { local_date: "2026-12-20", kg: 87 });
    await call("/api/weights/2026-12-20", "DELETE");
    expect(await (await call("/api/weights")).json()).toEqual([]);
  });
  it("lists meals newest day first with items in the order added", async () => {
    const two = [meal.items[0], { ...meal.items[0], name: 'Egg "kampung"' }];
    await call("/api/meals", "POST", { ...meal, id: "old", local_date: "2026-12-01" });
    await call("/api/meals", "POST", { ...meal, id: "new", items: two });
    const list: any = await (await call("/api/meals")).json();
    expect(list.map((m: any) => m.id)).toEqual(["new", "old"]);
    expect(list[0].items).toEqual(two);
  });
  it("clears the goal weight", async () => {
    await call("/api/settings", "PUT", { goal_kg: 72 });
    expect(await (await call("/api/settings", "PUT", { goal_kg: null })).json()).toMatchObject({ goal_kg: null });
  });
  it.each([{ local_date: "2026-99-99" }, { eaten_at: "99:99" }, { eaten_at: ["19:30"] }, { local_date: "2026-02-30" }])("rejects %o", async (patch) => {
    expect((await call("/api/meals", "POST", { ...meal, ...patch })).status).toBe(400);
  });
  it("stores a QR code string in barcode and rejects control chars or oversized codes", async () => {
    await call("/api/foods", "POST", { name: "Oat Milk", barcode: "https://brand.my/products/oat-milk", kcal: 115, protein_g: 2.5, carbs_g: 17.5, fat_g: 3.8, grams: 250 });
    await call("/api/foods", "POST", { name: "Bad Code", barcode: "evil\x00code", kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, grams: 100 });
    await call("/api/foods", "POST", { name: "Too Long", barcode: "x".repeat(201), kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, grams: 100 });
    const foods: any[] = await (await call("/api/foods")).json();
    expect(foods.find((f) => f.name === "Oat Milk").barcode).toBe("https://brand.my/products/oat-milk");
    expect(foods.find((f) => f.name === "Bad Code").barcode).toBeNull();
    expect(foods.find((f) => f.name === "Too Long").barcode).toBeNull();
  });
  it("logs and retrieves daily water intake and updates water_goal_ml", async () => {
    expect((await call("/api/water", "POST", { local_date: "2026-12-31", ml: 1500 })).status).toBe(200);
    expect((await call("/api/water", "POST", { local_date: "2026-12-31", ml: 1750 })).status).toBe(200);
    expect((await call("/api/water", "POST", { local_date: "2026-99-99", ml: 500 })).status).toBe(400);
    expect((await call("/api/water", "POST", { local_date: "2026-12-31", ml: -100 })).status).toBe(400);
    expect(await (await call("/api/water")).json()).toEqual([{ local_date: "2026-12-31", ml: 1750 }]);
    const s: any = await (await call("/api/settings", "PUT", { water_goal_ml: 3000 })).json();
    expect(s.water_goal_ml).toBe(3000);
  });
  it("migrates legacy per-100g items and foods to overall totals and food health defaults", async () => {
    const legacy = new DatabaseSync(":memory:");
    for (const file of readdirSync("migrations").sort()) {
      if (file < "0005") legacy.exec(readFileSync(`migrations/${file}`, "utf8"));
    }
    legacy.exec(`
      INSERT INTO meals (id, local_date, eaten_at, type) VALUES ('old', '2026-12-20', '12:00', 'Lunch');
      INSERT INTO items (meal_id, name, grams, kcal_100g, protein_100g, carbs_100g, fat_100g, source) VALUES ('old', 'Rice', 200, 130, 2.7, 28, 0.3, 'photo');
      INSERT INTO foods (name, barcode, kcal_100g, protein_100g, carbs_100g, fat_100g, default_grams) VALUES ('Bread', '123', 284, 8, 50, 4, 60);
    `);
    legacy.exec(readFileSync("migrations/0005_overall_totals.sql", "utf8"));
    legacy.exec(readFileSync("migrations/0006_food_health.sql", "utf8"));
    const itemRow: any = legacy.prepare("SELECT kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sodium_mg FROM items WHERE meal_id = 'old'").get();
    const foodRow: any = legacy.prepare("SELECT kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sodium_mg FROM foods WHERE name = 'Bread'").get();
    expect(itemRow).toEqual({ kcal: 260, protein_g: 5.4, carbs_g: 56, fat_g: 0.6, fibre_g: 0, sugar_g: 0, sodium_mg: 0 });
    expect(foodRow).toEqual({ kcal: 170.4, protein_g: 4.8, carbs_g: 30, fat_g: 2.4, fibre_g: 0, sugar_g: 0, sodium_mg: 0 });
  });
  it("keeps foods, weights, water, settings and exports them", async () => {
    await call("/api/foods", "POST", { name: "Bread", barcode: "123", kcal: 170, protein_g: 4.8, carbs_g: 30, fat_g: 2.4, fibre_g: 4.5, sugar_g: 2, sodium_mg: 230, grams: 60 });
    await call("/api/weights", "POST", { local_date: "2026-12-24", kg: 78.2 });
    await call("/api/water", "POST", { local_date: "2026-12-24", ml: 2000 });
    await call("/api/settings", "PUT", { goal_kg: 72, target_kcal: 2000, from_date: "2026-12-24" });
    const out: any = await (await call("/api/export")).json();
    expect(out.foods[0]).toMatchObject({ barcode: "123", kcal: 170, grams: 60, fibre_g: 4.5, sugar_g: 2, sodium_mg: 230 });
    expect(out.weights[0].kg).toBe(78.2);
    expect(out.water[0]).toEqual({ local_date: "2026-12-24", ml: 2000 });
    expect(out.settings).toEqual({ goal_kg: 72, water_goal_ml: 2500, profile: null, targets: [{ from_date: "2026-12-24", kcal: 2000, protein_g: null, carbs_g: null, fat_g: null }] });
  });
});
