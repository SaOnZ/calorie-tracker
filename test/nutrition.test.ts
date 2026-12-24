import { describe, expect, it } from "vitest";
import { adaptiveTdee, bmi, bmiLabel, plan, type Profile } from "../src/nutrition.ts";

const man: Profile = { sex: "male", age: 30, height_cm: 170, activity: 1.4, deficit: 500, protein_per_kg: 1.6, pregnant: false, eating_disorder: false, medical: false, doctor_ok: false };

describe("plan", () => {
  it("follows Mifflin-St Jeor, the deficit and the macro order", () => {
    expect(plan(man, 80, 72)).toMatchObject({ bmr: 1718, tdee: 2405, kcal: 1905, protein_g: 116, fat_g: 53, carbs_g: 241, fibre_g: 25, warnings: [] });
  });
  it("uses Katch-McArdle when body fat is known", () => expect(plan({ ...man, body_fat: 20 }, 80, 72).bmr).toBe(1752));
  it("never goes below the floor", () => {
    const small = plan({ ...man, sex: "female", age: 40, height_cm: 150 }, 45, null);
    expect(small.kcal).toBe(1200);
    expect(small.warnings.join()).toMatch(/minimum/);
  });
  it("never recommends more than maintenance when maintenance is under the floor", () => {
    const tiny = plan({ ...man, sex: "female", age: 70, height_cm: 140, medical: false }, 36, null);
    expect(tiny.kcal).toBeLessThanOrEqual(tiny.tdee);
  });
  it.each([
    [{ age: 17 }, 80, 72], [{ pregnant: true }, 80, 72], [{ eating_disorder: true }, 80, 72], [{ medical: true }, 80, 72], [{}, 50, null], [{}, 80, 50],
  ] as const)("gives maintenance, not a deficit, for %o", (patch, kg, goal) => {
    const p = plan({ ...man, ...patch }, kg, goal);
    expect(p.kcal).toBe(p.tdee);
    expect(p.blocked).toBeTruthy();
  });
  it("allows a deficit with a medical condition once a doctor agreed", () => expect(plan({ ...man, medical: true, doctor_ok: true }, 80, 72).blocked).toBeUndefined());
  it("uses the Malaysian BMI cut-offs", () => expect([18, 22.9, 23, 27.5].map(bmiLabel)).toEqual(["Underweight", "Normal", "Overweight", "Obese I"]));
  it("computes BMI", () => expect(bmi(80, 170)).toBeCloseTo(27.7, 1));
});

describe("adaptive TDEE", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
  const intake = Array.from({ length: 50 }, (_, n) => ({ date: day(n), kcal: 1900 }));
  const weights = Array.from({ length: 50 }, (_, n) => ({ local_date: day(n), kg: 80 - n * 0.05 }));
  it("adds the energy of the lost weight to intake", () => expect(adaptiveTdee(intake, weights, day(50), 2300)).toMatchObject({ tdee: 2285 }));
  it("waits for enough days and weigh-ins", () => expect(adaptiveTdee(intake, weights.slice(0, 20), day(50), 2300).tdee).toBeUndefined());
  it("skips days that look half logged", () => expect(adaptiveTdee(intake.map((d) => ({ ...d, kcal: 300 })), weights, day(50), 2300).days).toBe(0));
});
