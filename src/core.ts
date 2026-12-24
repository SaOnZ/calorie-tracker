export type Source = "photo" | "text" | "barcode" | "saved" | "manual";
export type Food = { name: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
export type AiItem = Food & { grams: number };
export type Item = AiItem & { source: Source };

export const total = (items: Item[], key: "kcal" | "protein" | "carbs" | "fat") => {
  const field = key === "kcal" ? "kcal" : (`${key}_g` as const);
  return Math.round(items.reduce((sum, i) => sum + (Number.isFinite(i[field]) ? i[field] : 0), 0));
};

export const isNumber = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;

export function isFood(v: any): v is Food {
  return typeof v?.name === "string" && v.name.trim() !== "" && v.name.length <= 200 && isNumber(v.kcal, 5000) &&
    [v.protein_g, v.carbs_g, v.fat_g].every((n) => isNumber(n, 500));
}

export const isAmount = (v: any): v is AiItem => isFood(v) && isNumber((v as any).grams, 5000);

const round1 = (n: number) => Math.round(n * 10) / 10;

export const fromPer100g = (grams: number, per100: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }) => ({
  grams: Math.round(grams),
  kcal: Math.round((per100.kcal * grams) / 100),
  protein_g: round1((per100.protein_g * grams) / 100),
  carbs_g: round1((per100.carbs_g * grams) / 100),
  fat_g: round1((per100.fat_g * grams) / 100),
});

export function parseAiItems(raw: string): AiItem[] {
  const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""))?.items;
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 30) throw new Error("Invalid AI reply");
  const items = parsed.map((i: any) => ({ ...i, grams: i?.grams ?? 0 }));
  if (!items.every(isAmount)) throw new Error("Invalid AI reply");
  if (items.some((i) => i.grams > 0 && i.protein_g + i.carbs_g + i.fat_g > i.grams * 1.15 + 5)) throw new Error("Invalid AI reply");
  return items.map(({ name, grams, kcal, protein_g, carbs_g, fat_g }) => ({
    name,
    grams: Math.round(grams),
    kcal: Math.round(kcal),
    protein_g: round1(protein_g),
    carbs_g: round1(carbs_g),
    fat_g: round1(fat_g),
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

export function parseOffProduct(json: unknown): AiItem | null {
  const product = (json as any)?.product;
  const n = product?.nutriments;
  const name = String(product?.product_name || "Unnamed product").slice(0, 200);
  const rawServing = Number(product?.serving_quantity);
  const servingQty = Number.isFinite(rawServing) && rawServing > 0 && rawServing <= 5000 ? Math.round(rawServing) : 0;

  if (isNumber(n?.["energy-kcal_serving"], 5000)) {
    const item = {
      name,
      grams: servingQty,
      kcal: Math.round(n["energy-kcal_serving"]),
      protein_g: round1(n.proteins_serving ?? 0),
      carbs_g: round1(n.carbohydrates_serving ?? 0),
      fat_g: round1(n.fat_serving ?? 0),
    };
    return isAmount(item) ? item : null;
  }

  if (isNumber(n?.["energy-kcal_100g"], 900)) {
    const per100 = {
      kcal: n["energy-kcal_100g"],
      protein_g: n.proteins_100g ?? 0,
      carbs_g: n.carbohydrates_100g ?? 0,
      fat_g: n.fat_100g ?? 0,
    };
    const item = servingQty > 0
      ? { name, ...fromPer100g(servingQty, per100) }
      : { name, grams: 100, kcal: Math.round(per100.kcal), protein_g: round1(per100.protein_g), carbs_g: round1(per100.carbs_g), fat_g: round1(per100.fat_g) };
    return isAmount(item) ? item : null;
  }

  return null;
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
