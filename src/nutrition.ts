// Numbers and their sources are in docs/nutrition.md.
export type Profile = {
  sex: "male" | "female"; age: number; height_cm: number; body_fat?: number; activity: number; deficit: number; protein_per_kg: number;
  pregnant: boolean; eating_disorder: boolean; medical: boolean; doctor_ok: boolean;
};
export type Plan = { bmr: number; tdee: number; kcal: number; protein_g: number | null; fat_g: number; carbs_g: number; fibre_g: number; warnings: string[]; blocked?: string; no_target?: boolean };

export const ACTIVITY = [[1.4, "Low: desk job, little exercise"], [1.6, "Moderate: exercise a few times a week"], [1.8, "Active: hard exercise most days"], [2.0, "Very active: physical job or training"]] as const;
export const FLOOR = { female: 1200, male: 1500 };
const KCAL_PER_KG = 7700;

export const bmi = (kg: number, height_cm: number) => kg / (height_cm / 100) ** 2;
export const bmiLabel = (value: number) =>
  value < 18.5 ? "Underweight" : value < 23 ? "Normal" : value < 27.5 ? "Overweight" : value < 32.5 ? "Obese I" : value < 37.5 ? "Obese II" : "Obese III";

// measured is the burn worked out from the logs. A higher one raises the target so the real deficit stays within the caps.
export function plan(p: Profile, kg: number, goal_kg: number | null, measured?: number): Plan {
  const bmr = p.body_fat ? 370 + 21.6 * kg * (1 - p.body_fat / 100) : 10 * kg + 6.25 * p.height_cm - 5 * p.age + (p.sex === "male" ? 5 : -161);
  const tdee = Math.round(bmr * p.activity);
  const warnings: string[] = [];
  const blocked =
    p.age < 18 ? "This calculator is for adults. Please ask a doctor or dietitian."
    : p.pregnant ? "No calorie deficit while pregnant or breastfeeding."
    : p.eating_disorder ? "With a current or past eating disorder, plan your eating with a professional."
    : p.medical && !p.doctor_ok ? "Check a calorie deficit with your doctor first."
    : bmi(kg, p.height_cm) < 18.5 ? "Your BMI is below 18.5, which is underweight."
    : bmi(kg, p.height_cm) < 20 ? "Your BMI is too close to underweight for a deficit."
    : goal_kg && bmi(goal_kg, p.height_cm) < 18.5 ? "Your goal weight would be underweight. Choose a higher one."
    : undefined;

  const burn = Math.max(tdee, measured ?? 0);
  const reached = !!goal_kg && goal_kg >= kg;
  let kcal = burn;
  if (!blocked && reached && p.deficit > 0) warnings.push("You are at or below your goal weight, so this is maintenance.");
  if (!blocked && !reached && p.deficit > 0) {
    // At most the chosen deficit, a quarter of TDEE, and about 1% of body weight or 1 kg a week.
    const deficit = Math.min(p.deficit, 750, burn * 0.25, (Math.min(kg * 0.01, 1) * KCAL_PER_KG) / 7);
    kcal = Math.round(burn - deficit);
    const floor = FLOOR[p.sex];
    if (kcal < floor) {
      kcal = Math.min(floor, burn);
      warnings.push(burn <= floor ? `You burn less than the ${floor} kcal minimum, so there is no deficit.` : `Target held at the ${floor} kcal minimum, so loss will be slower.`);
    }
    if (bmi(kg, p.height_cm) < 23) warnings.push("Your BMI is already in the normal range.");
    if (p.age > 65) warnings.push("Over 65: check your plan with a doctor.");
  }

  // Above BMI 25, protein is set from the weight at BMI 25.
  // Kidney and other illnesses can change protein needs, so that is left to a doctor.
  const protein_g = p.medical ? null : Math.round(p.protein_per_kg * Math.min(kg, 25 * (p.height_cm / 100) ** 2));
  const fat_g = Math.round((kcal * 0.25) / 9);
  const carbs_g = Math.max(0, Math.round((kcal - (protein_g ?? Math.round(kg * 0.8)) * 4 - fat_g * 9) / 4));
  return { bmr: Math.round(bmr), tdee, kcal, protein_g, fat_g, carbs_g, fibre_g: 25, warnings, blocked, no_target: p.pregnant || p.age < 18 || bmi(kg, p.height_cm) < 18.5 };
}

const DAY = 86_400_000;

// Real burn = what was eaten minus the energy behind the weight trend, over the last 28 days.
export function adaptiveTdee(intake: { date: string; kcal: number }[], weights: { local_date: string; kg: number }[], today: string, formula: number) {
  const t = (date: string) => Date.parse(date) / DAY;
  const first = Math.min(...intake.map((d) => t(d.date)), ...weights.map((w) => t(w.local_date)));
  // The first two weeks are mostly water, so they are left out.
  const inWindow = (date: string) => t(date) < t(today) && t(date) >= t(today) - 28 && t(date) >= first + 14;
  const eaten = intake.filter((d) => inWindow(d.date) && d.kcal >= 800);
  const points = weights.filter((w) => inWindow(w.local_date)).map((w) => [t(w.local_date), w.kg]);
  const progress = { days: eaten.length, weighIns: points.length, tdee: undefined as number | undefined, clamped: false };
  if (eaten.length < 23 || points.length < 16) return progress;

  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const x = mean(points.map((p) => p[0])), y = mean(points.map((p) => p[1]));
  const slope = points.reduce((s, p) => s + (p[0] - x) * (p[1] - y), 0) / points.reduce((s, p) => s + (p[0] - x) ** 2, 0);
  const estimate = mean(eaten.map((d) => d.kcal)) - KCAL_PER_KG * slope;
  progress.tdee = Math.round(Math.min(formula * 1.25, Math.max(formula * 0.75, estimate)));
  progress.clamped = estimate < formula * 0.75 || estimate > formula * 1.25;
  return progress;
}
