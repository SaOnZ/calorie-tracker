import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index.ts";

// Just enough of D1 on top of real SQLite.
function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  const prepare = (sql: string, args: any[] = []) => ({
    bind: (...a: any[]) => prepare(sql, a),
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return { prepare, batch: async (list: any[]) => { for (const s of list) await s.run(); } };
}

const reply = (content: string, status = 200) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
const good = JSON.stringify({ items: [{ name: "Rice", grams: 180, kcal_100g: 130, protein_100g: 3, carbs_100g: 28, fat_100g: 0 }] });
const meal = { id: "m1", local_date: "2026-12-24", eaten_at: "19:30", type: "Dinner", items: [{ name: "Rice", grams: 180, kcal_100g: 130, protein_100g: 3, carbs_100g: 28, fat_100g: 0, source: "photo" }] };

let env: any;
beforeEach(() => { env = { APP_TOKEN: "secret", GROQ_API_KEY: "k", GROQ_MODEL: "g", FALLBACK_MODEL: "f", DB: d1(), AI: { run: vi.fn(async () => ({ response: good })) } }; });
afterEach(() => vi.unstubAllGlobals());

const call = (path: string, method = "GET", body?: unknown, cookie = "session=secret") =>
  worker.fetch(new Request("https://x.dev" + path, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) }), env);

describe("auth", () => {
  it("blocks requests without the right cookie", async () => {
    expect((await call("/api/meals", "GET", undefined, "")).status).toBe(401);
    expect((await call("/api/export", "GET", undefined, "session=wrong")).status).toBe(401);
  });
  it("logs in with the token only", async () => {
    expect((await call("/api/login", "POST", { token: "bad" }, "")).status).toBe(401);
    const ok = await call("/api/login", "POST", { token: "secret" }, "");
    expect(ok.headers.get("set-cookie")).toMatch(/session=secret; .*HttpOnly.*Secure.*SameSite=Strict/);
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
    expect(await (await call("/api/analyze", "POST", { text: "rice" })).json()).toMatchObject({ fallback_reason: expect.stringContaining("Groq 404") });
  });
  it("returns 502 when both fail and 400 for no input", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply("", 500)));
    env.AI.run = vi.fn(async () => { throw new Error("quota"); });
    expect((await call("/api/analyze", "POST", { text: "rice" })).status).toBe(502);
    expect((await call("/api/analyze", "POST", {})).status).toBe(400);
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
  it("clears the goal weight", async () => {
    await call("/api/settings", "PUT", { goal_kg: 72 });
    expect(await (await call("/api/settings", "PUT", { goal_kg: null })).json()).toMatchObject({ goal_kg: null });
  });
  it("keeps foods, weights, settings and exports them", async () => {
    await call("/api/foods", "POST", { name: "Bread", barcode: "123", kcal_100g: 284, protein_100g: 8, carbs_100g: 50, fat_100g: 4, default_grams: 60 });
    await call("/api/weights", "POST", { local_date: "2026-12-24", kg: 78.2 });
    await call("/api/settings", "PUT", { goal_kg: 72, target_kcal: 2000, from_date: "2026-12-24" });
    const out: any = await (await call("/api/export")).json();
    expect(out.foods[0].barcode).toBe("123");
    expect(out.weights[0].kg).toBe(78.2);
    expect(out.settings).toEqual({ goal_kg: 72, targets: [{ from_date: "2026-12-24", kcal: 2000 }] });
  });
});
