import { describe, expect, it } from "vitest";
import { localDate, parseAiItems, parseOffProduct, streak, targetFor, total, type Item } from "../src/core.ts";

const item = (o: Partial<Item> = {}) => ({ name: "Rice", grams: 200, kcal_100g: 130, protein_100g: 3, carbs_100g: 28, fat_100g: 0, source: "manual" as const, ...o });
const ai = (o: object) => JSON.stringify({ items: [{ ...item(), ...o }] });

describe("core", () => {
  it("ignores an empty field in totals", () => expect(total([item(), item({ grams: NaN })], "kcal")).toBe(260));
  it("totals per 100 g values", () => expect(total([item()], "kcal")).toBe(260));
  it("accepts a valid AI reply, with or without a code fence", () => {
    expect(parseAiItems(ai({}))[0].name).toBe("Rice");
    expect(parseAiItems("```json\n" + ai({}) + "\n```")).toHaveLength(1);
  });
  it("rounds AI numbers cleanly", () => {
    expect(parseAiItems(ai({ grams: 180.6, kcal_100g: 130.4, protein_100g: 2.74, carbs_100g: 28.16, fat_100g: 0.35 }))[0]).toEqual({
      name: "Rice",
      grams: 181,
      kcal_100g: 130,
      protein_100g: 2.7,
      carbs_100g: 28.2,
      fat_100g: 0.4,
    });
  });
  it.each(["nope", '{"items":[]}', ai({ grams: -1 }), ai({ kcal_100g: 5000 }), ai({ grams: "200" }), ai({ name: "" }), ai({ protein_100g: 50, carbs_100g: 50, fat_100g: 6 })])("rejects %s", (raw) => expect(() => parseAiItems(raw)).toThrow());
  it("reads an Open Food Facts product and needs energy", () => {
    expect(parseOffProduct({ product: { product_name: "Bread", nutriments: { "energy-kcal_100g": 284 } } })).toEqual({ name: "Bread", kcal_100g: 284, protein_100g: 0, carbs_100g: 0, fat_100g: 0 });
    expect(parseOffProduct({ product: { product_name: "X", nutriments: {} } })).toBeNull();
    expect(parseOffProduct({})).toBeNull();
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
