import type { D1Database } from "@cloudflare/workers-types";
import { isAmount, isFood, isFoodCode, isNumber } from "../src/core.ts";
import { analyze } from "./ai.ts";
import { loggedIn, login, logout } from "./auth.ts";

export type Env = {
  DB: D1Database;
  AI: { run(model: string, input: unknown): Promise<unknown> };
  APP_TOKEN: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_THINKING?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  FALLBACK_MODEL: string;
};

const send = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => send(JSON.stringify(data), status, headers);
const bad = (error = "Invalid request") => json({ error }, 400);

// Round-tripping rejects days that do not exist, such as 30 February.
const isDate = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};
const isTime = (v: unknown) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

// Stops as soon as the limit is passed, whatever the headers claim.
async function readText(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit) return null;
  if (!request.body) return "";
  const decoder = new TextDecoder();
  let text = "", size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += chunk.length) > limit) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}
// Rebuilt field by field so nothing unexpected is stored.
function readProfile(p: any) {
  const ok = (p?.sex === "male" || p?.sex === "female") && isNumber(p.age, 120) && p.age >= 1 && isNumber(p.height_cm, 250) && p.height_cm >= 100 &&
    (p.body_fat === undefined || (isNumber(p.body_fat, 70) && p.body_fat >= 3)) && isNumber(p.activity, 2) && p.activity >= 1.4 &&
    isNumber(p.deficit, 750) && isNumber(p.protein_per_kg, 2) && p.protein_per_kg >= 1.2 &&
    ["pregnant", "eating_disorder", "medical", "doctor_ok"].every((k) => typeof p[k] === "boolean");
  if (!ok) return null;
  const { sex, age, height_cm, body_fat, activity, deficit, protein_per_kg, pregnant, eating_disorder, medical, doctor_ok } = p;
  return { sex, age, height_cm, body_fat, activity, deficit, protein_per_kg, pregnant, eating_disorder, medical, doctor_ok };
}
const SOURCES = ["photo", "text", "barcode", "saved", "manual"];
const isMeal = (m: any) =>
  typeof m?.id === "string" && m.id.length > 0 && m.id.length <= 64 && isDate(m.local_date) && isTime(m.eaten_at) &&
  ["Breakfast", "Lunch", "Dinner", "Snack"].includes(m.type) && Array.isArray(m.items) && m.items.length > 0 && m.items.length <= 100 &&
  m.items.every((i: any) => isAmount(i) && SOURCES.includes((i as any).source));

const rows = async (env: Env, sql: string) => (await env.DB.prepare(sql).all<any>()).results;

// The database builds each meal as JSON, so the Worker only joins strings (free plan: 10 ms CPU).
const MEALS = `SELECT json_object('id', m.id, 'local_date', m.local_date, 'eaten_at', m.eaten_at, 'type', m.type, 'items',
  json((SELECT json_group_array(json_object(
    'name', name, 'grams', grams,
    'kcal', COALESCE(kcal, ROUND(kcal_100g * grams / 100.0, 1)),
    'protein_g', COALESCE(protein_g, ROUND(protein_100g * grams / 100.0, 1)),
    'carbs_g', COALESCE(carbs_g, ROUND(carbs_100g * grams / 100.0, 1)),
    'fat_g', COALESCE(fat_g, ROUND(fat_100g * grams / 100.0, 1)),
    'fibre_g', fibre_g, 'sugar_g', sugar_g, 'sodium_mg', sodium_mg,
    'source', source))
   FROM (SELECT * FROM items WHERE meal_id = m.id ORDER BY id)))) AS meal
  FROM meals m ORDER BY m.local_date DESC, m.eaten_at`;
const meals = async (env: Env) => `[${(await rows(env, MEALS)).map((r) => r.meal).join(",")}]`;

const FOODS_SQL = `SELECT id, name, barcode,
  COALESCE(kcal, ROUND(kcal_100g * default_grams / 100.0, 1)) AS kcal,
  COALESCE(protein_g, ROUND(protein_100g * default_grams / 100.0, 1)) AS protein_g,
  COALESCE(carbs_g, ROUND(carbs_100g * default_grams / 100.0, 1)) AS carbs_g,
  COALESCE(fat_g, ROUND(fat_100g * default_grams / 100.0, 1)) AS fat_g,
  fibre_g, sugar_g, sodium_mg,
  default_grams AS grams
  FROM foods ORDER BY name`;

async function saveMeal(env: Env, m: any) {
  await env.DB.batch([
    env.DB.prepare("INSERT OR REPLACE INTO meals (id, local_date, eaten_at, type) VALUES (?, ?, ?, ?)").bind(m.id, m.local_date, m.eaten_at, m.type),
    env.DB.prepare("DELETE FROM items WHERE meal_id = ?").bind(m.id),
    ...m.items.map((i: any) =>
      env.DB.prepare("INSERT INTO items (meal_id, name, grams, kcal_100g, protein_100g, carbs_100g, fat_100g, kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sodium_mg, source) VALUES (?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(m.id, i.name, i.grams, i.kcal, i.protein_g, i.carbs_g, i.fat_g, i.fibre_g ?? 0, i.sugar_g ?? 0, i.sodium_mg ?? 0, i.source)),
  ]);
}

const settings = async (env: Env) => ({
  profile: JSON.parse((await rows(env, "SELECT json FROM profile WHERE id = 1"))[0]?.json ?? "null"),
  goal_kg: (await rows(env, "SELECT value FROM settings WHERE key = 'goal_kg'"))[0]?.value ?? null,
  water_goal_ml: (await rows(env, "SELECT value FROM settings WHERE key = 'water_goal_ml'"))[0]?.value ?? 2500,
  targets: await rows(env, "SELECT from_date, kcal, protein_g, carbs_g, fat_g FROM targets ORDER BY from_date"),
});

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const [, , resource, id] = url.pathname.split("/");
  const method = request.method;
  const origin = request.headers.get("origin");
  if (method !== "GET" && origin && origin !== url.origin) return json({ error: "Forbidden" }, 403);

  const isLogin = resource === "login" && method === "POST";
  if (!isLogin && !(await loggedIn(env, request))) return json({ error: "Please log in" }, 401);

  let body: any = {};
  if (method === "POST" || method === "PUT") {
    const text = await readText(request, isLogin ? 1_000 : 3_000_000);
    if (text === null) return json({ error: "Too large" }, 413);
    try { body = text ? JSON.parse(text) : {}; } catch { return bad(); }
    if (typeof body !== "object" || body === null) return bad();
  }

  if (isLogin) {
    const result = await login(env, request.headers.get("cf-connecting-ip") ?? "unknown", body.token);
    if (result.status === 429) return json({ error: "Too many wrong attempts. Try again later." }, 429);
    if (!result.cookie) return json({ error: "Wrong token" }, 401);
    return json({ ok: true }, 200, { "set-cookie": result.cookie });
  }

  switch (`${method} ${resource}${id ? "/:id" : ""}`) {
    case "POST logout":
      return json({ ok: true }, 200, { "set-cookie": await logout(env, request) });
    case "POST analyze": {
      const image = typeof body.image === "string" && body.image.startsWith("data:image/") ? body.image : undefined;
      const text = typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
      const mode = body.mode === "label" ? "label" : "meal";
      if (!image && !text) return bad("Send a photo or a description");
      try { return json(await analyze(env, image, text, mode)); }
      catch (error) {
        console.error("Fallback AI failed:", String(error));
        return json({ error: "AI is unavailable. Enter the food by hand." }, 502);
      }
    }
    case "GET meals":
      return send(await meals(env));
    case "POST meals":
    case "PUT meals/:id": {
      const meal = id ? { ...body, id } : body;
      if (!isMeal(meal)) return bad();
      await saveMeal(env, meal);
      return json({ ok: true });
    }
    case "DELETE meals/:id":
      await env.DB.batch([env.DB.prepare("DELETE FROM items WHERE meal_id = ?").bind(id), env.DB.prepare("DELETE FROM meals WHERE id = ?").bind(id)]);
      return json({ ok: true });
    case "GET foods":
      return json(await rows(env, FOODS_SQL));
    case "POST foods":
    case "PUT foods/:id": {
      const barcode = isFoodCode(body.barcode) ? body.barcode.trim() : null;
      const grams = body.grams === undefined ? 0 : body.grams;
      if (!isFood(body) || !isNumber(grams, 5000)) return bad();
      const f: any = body;
      const values = [f.name, barcode, grams, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.fibre_g ?? 0, f.sugar_g ?? 0, f.sodium_mg ?? 0];
      if (id) await env.DB.prepare("UPDATE foods SET name=?, barcode=?, kcal_100g=0, protein_100g=0, carbs_100g=0, fat_100g=0, default_grams=?, kcal=?, protein_g=?, carbs_g=?, fat_g=?, fibre_g=?, sugar_g=?, sodium_mg=? WHERE id=?").bind(...values, Number(id)).run();
      else await env.DB.prepare("INSERT OR REPLACE INTO foods (name, barcode, kcal_100g, protein_100g, carbs_100g, fat_100g, default_grams, kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sodium_mg) VALUES (?, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?)").bind(...values).run();
      return json({ ok: true });
    }
    case "DELETE foods/:id":
      await env.DB.prepare("DELETE FROM foods WHERE id = ?").bind(Number(id)).run();
      return json({ ok: true });
    case "GET water":
      return json(await rows(env, "SELECT local_date, ml FROM water ORDER BY local_date"));
    case "POST water":
      if (!isDate(body.local_date) || !isNumber(body.ml, 10000)) return bad();
      await env.DB.prepare("INSERT OR REPLACE INTO water (local_date, ml) VALUES (?, ?)").bind(body.local_date, Math.round(body.ml)).run();
      return json({ ok: true });
    case "GET weights":
      return json(await rows(env, "SELECT * FROM weights ORDER BY local_date"));
    case "POST weights":
      if (!isDate(body.local_date) || !isNumber(body.kg, 400) || body.kg < 20) return bad();
      await env.DB.prepare("INSERT OR REPLACE INTO weights (local_date, kg) VALUES (?, ?)").bind(body.local_date, body.kg).run();
      return json({ ok: true });
    case "DELETE weights/:id":
      if (!isDate(id)) return bad();
      await env.DB.prepare("DELETE FROM weights WHERE local_date = ?").bind(id).run();
      return json({ ok: true });
    case "GET settings":
      return json(await settings(env));
    case "PUT settings": {
      const profile = body.profile === undefined ? undefined : readProfile(body.profile);
      if (profile === null) return bad("Check the calculator values");
      if (profile) await env.DB.prepare("INSERT OR REPLACE INTO profile (id, json) VALUES (1, ?)").bind(JSON.stringify(profile)).run();
      if (body.goal_kg === null) await env.DB.prepare("DELETE FROM settings WHERE key = 'goal_kg'").run();
      if (isNumber(body.goal_kg, 400)) await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('goal_kg', ?)").bind(body.goal_kg).run();
      if (isNumber(body.water_goal_ml, 10000) && body.water_goal_ml >= 500) await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('water_goal_ml', ?)").bind(Math.round(body.water_goal_ml)).run();
      if (isNumber(body.target_kcal, 10000) && isDate(body.from_date))
        await env.DB.prepare("INSERT OR REPLACE INTO targets (from_date, kcal, protein_g, carbs_g, fat_g) VALUES (?, ?, ?, ?, ?)")
          .bind(body.from_date, Math.round(body.target_kcal), ...[body.protein_g, body.carbs_g, body.fat_g].map((g) => (isNumber(g, 2000) ? Math.round(g) : null))).run();
      return json(await settings(env));
    }
    case "GET export":
      const rest = JSON.stringify({ foods: await rows(env, FOODS_SQL), weights: await rows(env, "SELECT * FROM weights"), water: await rows(env, "SELECT local_date, ml FROM water ORDER BY local_date"), settings: await settings(env) });
      return send(`{"meals":${await meals(env)},${rest.slice(1)}`);
  }
  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(request: Request, env: Env) {
    try { return await route(request, env); }
    catch (error) {
      console.error(error);
      return json({ error: "Server error" }, 500);
    }
  },
};
