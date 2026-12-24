import { parseAiItems } from "../src/core.ts";
import type { Env } from "./index.ts";

const PROMPT = `You estimate food for a calorie log. The user is likely in Malaysia.
Reply with JSON only: {"items":[{"name":string,"grams":number,"kcal_100g":number,"protein_100g":number,"carbs_100g":number,"fat_100g":number}]}
One entry per food or drink. grams is the amount eaten; the other numbers are per 100 g. Count oil, santan and sugar.
If the picture is a nutrition label, return one item with the label's values per 100 g.`;

export async function analyze(env: Env, image: string | undefined, text: string) {
  const content: object[] = [{ type: "text", text: text || "Estimate this meal." }];
  if (image) content.push({ type: "image_url", image_url: { url: image } });
  const messages = [{ role: "system", content: PROMPT }, { role: "user", content }];
  const common = { messages, response_format: { type: "json_object" } };

  let reason: string;
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ ...common, model: env.GROQ_MODEL, reasoning_effort: "none", max_completion_tokens: 1500 }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) {
      console.error("Groq said:", (await res.text()).slice(0, 300));
      throw new Error(`Groq ${res.status}`);
    }
    const data: any = await res.json();
    return { items: parseAiItems(data.choices[0].message.content), provider: "groq" };
  } catch (error) {
    reason = String(error);
    console.error("Primary AI failed:", reason);
  }
  const out: any = await env.AI.run(env.FALLBACK_MODEL, { ...common, max_tokens: 1500, chat_template_kwargs: { enable_thinking: false } });
  const raw = out?.choices?.[0]?.message?.content ?? out?.response;
  return { items: parseAiItems(typeof raw === "string" ? raw : JSON.stringify(raw)), provider: "workers-ai", fallback_reason: reason };
}
