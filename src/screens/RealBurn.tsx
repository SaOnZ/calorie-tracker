import type { Data } from "../app.tsx";
import { localDate, total } from "../core.ts";
import { adaptiveTdee, plan } from "../nutrition.ts";

export function realBurn(data: Data, formula: number) {
  const dates = [...new Set(data.meals.map((m) => m.local_date))];
  const intake = dates.map((date) => ({ date, kcal: total(data.meals.filter((m) => m.local_date === date).flatMap((m) => m.items), "kcal") }));
  return adaptiveTdee(intake, data.weights, localDate(new Date()), formula);
}

export function RealBurn({ data }: { data: Data }) {
  const kg = data.weights.at(-1)?.kg;
  if (!data.profile || !kg) return <div className="card"><b>Your real burn</b><p className="mute">Fill in the calculator in Settings to unlock this.</p></div>;
  const formula = plan(data.profile, kg, data.goal_kg).tdee;
  const real = realBurn(data, formula);
  return (
    <div className="card">
      <b>Your real burn (TDEE)</b>
      {real.tdee
        ? <><p>About <b>{real.tdee} kcal</b> a day. The formula says {formula}.</p><p className="mute">From the last 28 days. Assumes you logged everything.{real.clamped ? " Your logs are far from the formula, so this was limited. Check for missed meals." : ""}</p></>
        : <><p className="mute">Needs 23 logged days and 16 weigh-ins within 28 days, after your first 2 weeks.</p><p className="mute">So far: {real.days} / 23 days, {real.weighIns} / 16 weigh-ins.</p></>}
    </div>
  );
}
