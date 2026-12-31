export type Source = "photo" | "text" | "barcode" | "saved" | "manual";
export type Food = {
  name: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fibre_g?: number;
  sugar_g?: number;
  sodium_mg?: number;
};
export type AiItem = Food & { grams: number };
export type Item = AiItem & { source: Source };
export type TotalKey = "kcal" | "protein" | "carbs" | "fat" | "fibre" | "sugar" | "sodium";
export type FoodTag = { kind: "pro" | "fib" | "sug" | "sod"; label: string };

export const NUTRIENT_GUIDES = { fibre_g: 25, sugar_g: 50, sodium_mg: 2300, water_ml: 2500 };

const round1 = (n: number) => Math.round(n * 10) / 10;

export const total = (items: Item[], key: TotalKey) => {
  const field = key === "kcal" ? "kcal" : key === "sodium" ? "sodium_mg" : (`${key}_g` as const);
  const sum = items.reduce((acc, i) => acc + (Number.isFinite(i[field]) ? Number(i[field]) : 0), 0);
  return key === "fibre" || key === "sugar" ? round1(sum) : Math.round(sum);
};

export const isNumber = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;

export function isFood(v: any): v is Food {
  return typeof v?.name === "string" && v.name.trim() !== "" && v.name.length <= 200 && isNumber(v.kcal, 5000) &&
    [v.protein_g, v.carbs_g, v.fat_g].every((n) => isNumber(n, 500)) &&
    (v.fibre_g === undefined || isNumber(v.fibre_g, 300)) &&
    (v.sugar_g === undefined || isNumber(v.sugar_g, 500)) &&
    (v.sodium_mg === undefined || isNumber(v.sodium_mg, 20000));
}

export const isAmount = (v: any): v is AiItem => isFood(v) && isNumber((v as any).grams, 5000);

export const fromPer100g = (
  grams: number,
  per100: { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fibre_g?: number; sugar_g?: number; sodium_mg?: number }
) => ({
  grams: Math.round(grams),
  kcal: Math.round((per100.kcal * grams) / 100),
  protein_g: round1((per100.protein_g * grams) / 100),
  carbs_g: round1((per100.carbs_g * grams) / 100),
  fat_g: round1((per100.fat_g * grams) / 100),
  fibre_g: round1(((per100.fibre_g ?? 0) * grams) / 100),
  sugar_g: round1(((per100.sugar_g ?? 0) * grams) / 100),
  sodium_mg: Math.round(((per100.sodium_mg ?? 0) * grams) / 100),
});

export function parseAiItems(raw: string): AiItem[] {
  const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""))?.items;
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 30) throw new Error("Invalid AI reply");
  const items = parsed.map((i: any) => ({
    ...i,
    grams: i?.grams ?? 0,
    fibre_g: i?.fibre_g ?? 0,
    sugar_g: i?.sugar_g ?? 0,
    sodium_mg: i?.sodium_mg ?? 0,
  }));
  if (!items.every(isAmount)) throw new Error("Invalid AI reply");
  if (items.some((i) => i.grams > 0 && i.protein_g + i.carbs_g + i.fat_g > i.grams * 1.15 + 5)) throw new Error("Invalid AI reply");
  return items.map(({ name, grams, kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sodium_mg }) => ({
    name,
    grams: Math.round(grams),
    kcal: Math.round(kcal),
    protein_g: round1(protein_g),
    carbs_g: round1(carbs_g),
    fat_g: round1(fat_g),
    fibre_g: round1(fibre_g ?? 0),
    sugar_g: round1(sugar_g ?? 0),
    sodium_mg: Math.round(sodium_mg ?? 0),
  }));
}

export function foodTags(items: Pick<Item, "protein_g" | "fibre_g" | "sugar_g" | "sodium_mg">[]): FoodTag[] {
  const p = items.reduce((s, i) => s + (Number.isFinite(i.protein_g) ? i.protein_g : 0), 0);
  const fib = items.reduce((s, i) => s + (Number.isFinite(i.fibre_g) ? (i.fibre_g ?? 0) : 0), 0);
  const sug = items.reduce((s, i) => s + (Number.isFinite(i.sugar_g) ? (i.sugar_g ?? 0) : 0), 0);
  const sod = items.reduce((s, i) => s + (Number.isFinite(i.sodium_mg) ? (i.sodium_mg ?? 0) : 0), 0);
  const tags: FoodTag[] = [];
  if (p >= 25) tags.push({ kind: "pro", label: "🥩 High protein" });
  if (fib >= 6) tags.push({ kind: "fib", label: "🥬 Good fibre" });
  if (sug >= 18) tags.push({ kind: "sug", label: "🍬 High sugar" });
  if (sod >= 700) tags.push({ kind: "sod", label: "🧂 High sodium" });
  return tags;
}

export function macroSplit(items: Item[]): { protein: number; carbs: number; fat: number } {
  const pCal = total(items, "protein") * 4;
  const cCal = total(items, "carbs") * 4;
  const fCal = total(items, "fat") * 9;
  const sum = pCal + cCal + fCal;
  if (!sum) return { protein: 0, carbs: 0, fat: 0 };
  return {
    protein: Math.round((pCal / sum) * 100),
    carbs: Math.round((cCal / sum) * 100),
    fat: Math.round((fCal / sum) * 100),
  };
}

export function topFoods(meals: Meal[], limit = 4) {
  const map = new Map<string, { name: string; count: number; kcal: number; protein: number; fibre: number; sugar: number }>();
  for (const meal of meals) {
    for (const item of meal.items) {
      const key = item.name.trim().toLowerCase();
      if (!key) continue;
      const cur = map.get(key) ?? { name: item.name.trim(), count: 0, kcal: 0, protein: 0, fibre: 0, sugar: 0 };
      cur.count += 1;
      cur.kcal += Number.isFinite(item.kcal) ? item.kcal : 0;
      cur.protein += Number.isFinite(item.protein_g) ? item.protein_g : 0;
      cur.fibre += Number.isFinite(item.fibre_g) ? (item.fibre_g ?? 0) : 0;
      cur.sugar += Number.isFinite(item.sugar_g) ? (item.sugar_g ?? 0) : 0;
      map.set(key, cur);
    }
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count || b.kcal / b.count - a.kcal / a.count)
    .slice(0, limit)
    .map((f) => ({
      name: f.name,
      count: f.count,
      avgKcal: Math.round(f.kcal / f.count),
      avgProtein: Math.round(f.protein / f.count),
      avgFibre: round1(f.fibre / f.count),
      avgSugar: round1(f.sugar / f.count),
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

const clampNum = (v: unknown, max: number) => {
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 ? Math.min(max, x) : 0;
};

const offSodiumMg = (n: any, suffix: "serving" | "100g") => {
  const s = Number(n?.[`sodium_${suffix}`]);
  if (Number.isFinite(s) && s >= 0) return Math.min(20000, Math.round(s * 1000));
  const salt = Number(n?.[`salt_${suffix}`]);
  if (Number.isFinite(salt) && salt >= 0) return Math.min(20000, Math.round(salt * 400));
  return 0;
};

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
      protein_g: round1(clampNum(n.proteins_serving, 500)),
      carbs_g: round1(clampNum(n.carbohydrates_serving, 500)),
      fat_g: round1(clampNum(n.fat_serving, 500)),
      fibre_g: round1(clampNum(n.fiber_serving, 300)),
      sugar_g: round1(clampNum(n.sugars_serving, 500)),
      sodium_mg: offSodiumMg(n, "serving"),
    };
    return isAmount(item) ? item : null;
  }

  if (isNumber(n?.["energy-kcal_100g"], 900)) {
    const per100 = {
      kcal: n["energy-kcal_100g"],
      protein_g: clampNum(n.proteins_100g, 100),
      carbs_g: clampNum(n.carbohydrates_100g, 100),
      fat_g: clampNum(n.fat_100g, 100),
      fibre_g: clampNum(n.fiber_100g, 100),
      sugar_g: clampNum(n.sugars_100g, 100),
      sodium_mg: offSodiumMg(n, "100g"),
    };
    const item = servingQty > 0
      ? { name, ...fromPer100g(servingQty, per100) }
      : {
          name,
          grams: 100,
          kcal: Math.round(per100.kcal),
          protein_g: round1(per100.protein_g),
          carbs_g: round1(per100.carbs_g),
          fat_g: round1(per100.fat_g),
          fibre_g: round1(per100.fibre_g),
          sugar_g: round1(per100.sugar_g),
          sodium_mg: per100.sodium_mg,
        };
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
