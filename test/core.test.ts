import { describe, expect, it } from "vitest";
import { foodTags, fromPer100g, isFoodCode, localDate, macroSplit, parseAiItems, parseOffProduct, parseScannedCode, streak, targetFor, topFoods, total, type Item, type Meal } from "../src/core.ts";

const item = (o: Partial<Item> = {}) => ({ name: "Rice", grams: 200, kcal: 260, protein_g: 6, carbs_g: 56, fat_g: 0, source: "manual" as const, ...o });
const ai = (o: object) => JSON.stringify({ items: [{ ...item(), ...o }] });

describe("core", () => {
  it("ignores an empty field in totals", () => expect(total([item(), item({ kcal: NaN })], "kcal")).toBe(260));
  it("totals overall item values directly", () => {
    expect(total([item(), item({ kcal: 140, protein_g: 12, carbs_g: 4, fat_g: 8 })], "kcal")).toBe(400);
    expect(total([item(), item({ kcal: 140, protein_g: 12, carbs_g: 4, fat_g: 8 })], "protein")).toBe(18);
  });
  it("converts per 100 g values cleanly with fromPer100g", () => {
    expect(fromPer100g(150, { kcal: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3, fibre_g: 2, sugar_g: 1, sodium_mg: 120 })).toEqual({
      grams: 150,
      kcal: 195,
      protein_g: 4.1,
      carbs_g: 42,
      fat_g: 0.5,
      fibre_g: 3,
      sugar_g: 1.5,
      sodium_mg: 180,
    });
  });
  it("accepts a valid AI reply, with or without a code fence or grams", () => {
    expect(parseAiItems(ai({}))[0].name).toBe("Rice");
    expect(parseAiItems("```json\n" + ai({}) + "\n```")).toHaveLength(1);
    expect(parseAiItems(JSON.stringify({ items: [{ name: "Milo", kcal: 180, protein_g: 6, carbs_g: 26, fat_g: 5 }] }))[0]).toEqual({
      name: "Milo",
      grams: 0,
      kcal: 180,
      protein_g: 6,
      carbs_g: 26,
      fat_g: 5,
      fibre_g: 0,
      sugar_g: 0,
      sodium_mg: 0,
    });
  });
  it("rounds AI numbers cleanly", () => {
    expect(parseAiItems(ai({ grams: 180.6, kcal: 234.4, protein_g: 5.74, carbs_g: 50.16, fat_g: 0.65, fibre_g: 3.14, sugar_g: 8.66, sodium_mg: 420.7 }))[0]).toEqual({
      name: "Rice",
      grams: 181,
      kcal: 234,
      protein_g: 5.7,
      carbs_g: 50.2,
      fat_g: 0.7,
      fibre_g: 3.1,
      sugar_g: 8.7,
      sodium_mg: 421,
    });
  });
  it("computes food quality tags, macro splits, and top foods", () => {
    const mealItems = [
      item({ name: "Chicken", kcal: 250, protein_g: 42, carbs_g: 0, fat_g: 8, fibre_g: 0, sugar_g: 0, sodium_mg: 400 }),
      item({ name: "Oats", kcal: 290, protein_g: 10, carbs_g: 42, fat_g: 8, fibre_g: 8.5, sugar_g: 20, sodium_mg: 350 }),
    ];
    expect(total(mealItems, "fibre")).toBe(8.5);
    expect(total(mealItems, "sugar")).toBe(20);
    expect(total(mealItems, "sodium")).toBe(750);
    expect(foodTags(mealItems).map((t) => t.kind)).toEqual(["pro", "fib", "sug", "sod"]);
    expect(macroSplit([])).toEqual({ protein: 0, carbs: 0, fat: 0 });
    expect(macroSplit([item({ kcal: 400, protein_g: 25, carbs_g: 50, fat_g: 11 })])).toEqual({ protein: 25, carbs: 50, fat: 25 });
    const meals: Meal[] = [
      { id: "1", local_date: "2026-12-30", eaten_at: "08:00", type: "Breakfast", items: [mealItems[1]] },
      { id: "2", local_date: "2026-12-31", eaten_at: "08:00", type: "Breakfast", items: [mealItems[1], mealItems[0]] },
    ];
    expect(topFoods(meals, 2).map((f) => [f.name, f.count])).toEqual([["Oats", 2], ["Chicken", 1]]);
  });
  it.each([
    "nope",
    '{"items":[]}',
    ai({ grams: -1 }),
    ai({ kcal: 6000 }),
    ai({ kcal: "260" }),
    ai({ name: "" }),
    ai({ grams: 100, protein_g: 50, carbs_g: 50, fat_g: 25 }),
  ])("rejects %s", (raw) => expect(() => parseAiItems(raw)).toThrow());
  it("reads an Open Food Facts product preferring per-serving, then per-100g scaled by serving_quantity, then 100 g", () => {
    expect(parseOffProduct({
      product: {
        product_name: "Yogurt",
        serving_quantity: 125,
        nutriments: { "energy-kcal_serving": 110, proteins_serving: 5, carbohydrates_serving: 14, fat_serving: 3, fiber_serving: 1.5, sugars_serving: 12, sodium_serving: 0.08, "energy-kcal_100g": 88 },
      },
    })).toEqual({ name: "Yogurt", grams: 125, kcal: 110, protein_g: 5, carbs_g: 14, fat_g: 3, fibre_g: 1.5, sugar_g: 12, sodium_mg: 80 });

    expect(parseOffProduct({
      product: {
        product_name: "Bread",
        serving_quantity: 60,
        nutriments: { "energy-kcal_100g": 284, proteins_100g: 8, carbohydrates_100g: 50, fat_100g: 4, fiber_100g: 6, sugars_100g: 4, salt_100g: 1 },
      },
    })).toEqual({ name: "Bread", grams: 60, kcal: 170, protein_g: 4.8, carbs_g: 30, fat_g: 2.4, fibre_g: 3.6, sugar_g: 2.4, sodium_mg: 240 });

    expect(parseOffProduct({
      product: {
        product_name: "Bread",
        nutriments: { "energy-kcal_100g": 284 },
      },
    })).toEqual({ name: "Bread", grams: 100, kcal: 284, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0, sugar_g: 0, sodium_mg: 0 });

    expect(parseOffProduct({ product: { product_name: "X", nutriments: {} } })).toBeNull();
    expect(parseOffProduct({})).toBeNull();
  });
  it("parses retail barcodes, GS1 QR codes, and non-GTIN QR codes", () => {
    expect(parseScannedCode("9556001234567")).toEqual({ key: "9556001234567", gtin: "9556001234567" });
    expect(parseScannedCode("https://id.gs1.org/01/09556001234567/10/ABC")).toEqual({ key: "9556001234567", gtin: "9556001234567" });
    expect(parseScannedCode("https://example.my/p/gtin/09556001234567?x=1")).toEqual({ key: "9556001234567", gtin: "9556001234567" });
    expect(parseScannedCode("https://example.my/p?gtin=9556001234567")).toEqual({ key: "9556001234567", gtin: "9556001234567" });
    expect(parseScannedCode("(01)09556001234567(17)271231")).toEqual({ key: "9556001234567", gtin: "9556001234567" });
    expect(parseScannedCode("]Q30109556001234567")).toEqual({ key: "9556001234567", gtin: "9556001234567" });
    expect(parseScannedCode("https://brand.my/products/oat-milk")).toEqual({ key: "https://brand.my/products/oat-milk" });
    expect(parseScannedCode("   ")).toBeNull();
    expect(parseScannedCode("\x00\x01\n")).toBeNull();
    expect(parseScannedCode("abc\x00def")).toEqual({ key: "abcdef" });
  });
  it("validates stored food codes", () => {
    expect(isFoodCode("9556001234567")).toBe(true);
    expect(isFoodCode("https://brand.my/products/oat-milk")).toBe(true);
    expect(isFoodCode("")).toBe(false);
    expect(isFoodCode("bad\x00code")).toBe(false);
    expect(isFoodCode("a".repeat(201))).toBe(false);
  });
  it("uses the local date near midnight", () => expect(localDate(new Date(2026, 11, 24, 23, 59))).toBe("2026-12-24"));
  it("counts a streak ending today or yesterday", () => {
    expect(streak(["2026-12-22", "2026-12-23"], "2026-12-24")).toBe(2);
    expect(streak(["2026-12-23", "2026-12-24", "2026-12-24"], "2026-12-24")).toBe(2);
    expect(streak(["2026-12-21"], "2026-12-24")).toBe(0);
  });
  it("uses the target that applied on that day", () => {
    const targets = [{ from_date: "2026-12-10", kcal: 2100 }, { from_date: "2026-12-20", kcal: 1900 }];
    expect(["2026-12-01", "2026-12-19", "2026-12-20"].map((d) => targetFor(targets, d))).toEqual([2100, 2100, 1900]);
    expect(targetFor([], "2026-12-20")).toBeNull();
    expect(targetFor([...targets, { from_date: "2026-12-22", kcal: 0 }], "2026-12-23")).toBeNull();
  });
});
