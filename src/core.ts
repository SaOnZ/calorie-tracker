export type Source = "photo" | "text" | "barcode" | "saved" | "manual";
export type Food = { name: string; kcal_100g: number; protein_100g: number; carbs_100g: number; fat_100g: number };
export type Item = Food & { grams: number; source: Source };
export type AiItem = Food & { grams: number };

export const total = (items: Item[], key: "kcal" | "protein" | "carbs" | "fat") =>
  Math.round(items.reduce((sum, i) => sum + ((i[`${key}_100g`] * i.grams) / 100 || 0), 0));

export const isNumber = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;

export function isFood(v: any): v is Food {
  return typeof v?.name === "string" && v.name.trim() !== "" && v.name.length <= 200 && isNumber(v.kcal_100g, 900) &&
    [v.protein_100g, v.carbs_100g, v.fat_100g].every((n) => isNumber(n, 100));
}

export const isAmount = (v: any): v is AiItem => isFood(v) && isNumber((v as any).grams, 3000);

const round1 = (n: number) => Math.round(n * 10) / 10;

export function parseAiItems(raw: string): AiItem[] {
  const items = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""))?.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 30 || !items.every(isAmount)) throw new Error("Invalid AI reply");
  if (items.some((i) => i.protein_100g + i.carbs_100g + i.fat_100g > 105)) throw new Error("Invalid AI reply");
  return items.map(({ name, grams, kcal_100g, protein_100g, carbs_100g, fat_100g }) => ({
    name,
    grams: Math.round(grams),
    kcal_100g: Math.round(kcal_100g),
    protein_100g: round1(protein_100g),
    carbs_100g: round1(carbs_100g),
    fat_100g: round1(fat_100g),
  }));
}

export type ScannedCode = { key: string; gtin?: string };

export const isFoodCode = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.trim().length <= 200 && !/[\x00-\x1f\x7f]/.test(v.trim());

const normGtin = (d: string) => (d.length === 14 && d.startsWith("0") ? d.slice(1) : d);

export function parseScannedCode(raw: string): ScannedCode | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{3,14}$/.test(trimmed)) return { key: trimmed, gtin: trimmed };
  const gs1Url =
    trimmed.match(/\/01\/(\d{8,14})(?:\/|\?|$)/) ??
    trimmed.match(/\/gtin\/(\d{8,14})(?:\/|\?|$)/i) ??
    trimmed.match(/[?&]gtin=(\d{8,14})(?:&|$)/i);
  if (gs1Url) {
    const gtin = normGtin(gs1Url[1]);
    return { key: gtin, gtin };
  }
  const gs1Str =
    trimmed.match(/^\(01\)(\d{8,14})/) ??
    trimmed.match(/^(?:\][A-Za-z]\d|\x1d)?01(\d{14})(?:$|\D)/);
  if (gs1Str) {
    const gtin = normGtin(gs1Str[1]);
    return { key: gtin, gtin };
  }
  const cleaned = raw.replace(/[\x00-\x1f\x7f]+/g, "").trim().slice(0, 200);
  return cleaned ? { key: cleaned } : null;
}

export function parseOffProduct(json: unknown): Food | null {
  const product = (json as any)?.product;
  const n = product?.nutriments;
  const food = {
    name: String(product?.product_name || "Unnamed product").slice(0, 200),
    kcal_100g: n?.["energy-kcal_100g"],
    protein_100g: n?.proteins_100g ?? 0,
    carbs_100g: n?.carbohydrates_100g ?? 0,
    fat_100g: n?.fat_100g ?? 0,
  };
  return isFood(food) ? food : null;
}

export const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function streak(dates: string[], today: string): number {
  const logged = new Set(dates);
  const day = new Date(today + "T12:00:00");
  if (!logged.has(today)) day.setDate(day.getDate() - 1);
  let count = 0;
  for (; logged.has(localDate(day)); day.setDate(day.getDate() - 1)) count++;
  return count;
}

export type Meal = { id: string; local_date: string; eaten_at: string; type: "Breakfast" | "Lunch" | "Dinner" | "Snack"; items: Item[] };
export type Target = { from_date: string; kcal: number; protein_g?: number | null; carbs_g?: number | null; fat_g?: number | null };

// The target that applied on a day; days before the first target use the first one.
export const targetOn = (targets: Target[], date: string): Target | undefined => targets.findLast((t) => t.from_date <= date) ?? targets[0];
// null means no target: none set yet, or stored as 0 because none should be given.
export const targetFor = (targets: Target[], date: string) => targetOn(targets, date)?.kcal || null;

export const mealType = (hour: number): Meal["type"] => (hour < 11 ? "Breakfast" : hour < 16 ? "Lunch" : hour < 22 ? "Dinner" : "Snack");
