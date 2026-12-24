import { parseAiItems } from "../src/core.ts";
import type { Env } from "./index.ts";

export type AnalyzeMode = "meal" | "label";

const MEAL_PROMPT = `You estimate food for a calorie log. The user is likely in Malaysia.
Reply with JSON only: {"items":[{"name":string,"grams":number,"kcal_100g":number,"protein_100g":number,"carbs_100g":number,"fat_100g":number}]}
One entry per distinct food or drink component (e.g. rice, protein, gravy/kuah, sambal, egg, drink) rather than lumping a whole meal into one item.
Estimate grams eaten carefully using visual cues (plate, bowl, utensil, container, or cup size; assume ~250-350 ml per cup and 1 ml ≈ 1 g for drinks) and any user note (e.g. half portion, kurang manis, kosong).
Use cooked, as-eaten weights and per-100 g values. Count hidden cooking oil, santan, sugar, condensed/evaporated milk, and gravy.
Keep kcal_100g consistent with 4*protein_100g + 4*carbs_100g + 9*fat_100g (within ~15%) and protein_100g + carbs_100g + fat_100g <= 100.`;

const LABEL_PROMPT = `You read nutrition facts labels for a calorie log.
Reply with JSON only: {"items":[{"name":string,"grams":number,"kcal_100g":number,"protein_100g":number,"carbs_100g":number,"fat_100g":number}]}
Return exactly one item with a concise product name.
Read the per-100 g or per-100 ml column directly if shown; otherwise convert per-serving values to per-100 g/ml.
If energy is only in kJ, divide by 4.184 to get kcal (never copy kJ into kcal_100g).
Set grams to one serving size (or net weight/volume if single-serve, otherwise 100).`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          grams: { type: "NUMBER" },
          kcal_100g: { type: "NUMBER" },
          protein_100g: { type: "NUMBER" },
          carbs_100g: { type: "NUMBER" },
          fat_100g: { type: "NUMBER" },
        },
        required: ["name", "grams", "kcal_100g", "protein_100g", "carbs_100g", "fat_100g"],
      },
    },
  },
  required: ["items"],
};

function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const comma = url.indexOf(",");
  if (comma === -1 || !url.startsWith("data:")) return null;
  const header = url.slice(5, comma);
  if (!header.endsWith(";base64")) return null;
  const mimeType = header.slice(0, -7);
  const data = url.slice(comma + 1);
  if (!mimeType.startsWith("image/") || !data) return null;
  return { mimeType, data };
}

export async function analyze(env: Env, image: string | undefined, text: string, mode: AnalyzeMode = "meal") {
  const prompt = mode === "label" ? LABEL_PROMPT : MEAL_PROMPT;
  const userText = text || (mode === "label" ? "Read this nutrition label." : "Estimate this meal.");
  const reasons: string[] = [];

  const geminiModels = (env.GEMINI_MODEL ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  if (env.GEMINI_API_KEY && geminiModels.length > 0) {
    const timeoutMs = geminiModels.length > 1 ? 18_000 : 25_000;
    for (const model of geminiModels) {
      try {
        const parts: object[] = [{ text: userText }];
        if (image) {
          const parsed = parseDataUrl(image);
          if (!parsed) throw new Error("Invalid image data URL");
          parts.push({ inlineData: parsed });
        }
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "x-goog-api-key": env.GEMINI_API_KEY, "content-type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: prompt }] },
            contents: [{ role: "user", parts }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 4096,
              responseMimeType: "application/json",
              responseSchema: RESPONSE_SCHEMA,
              ...(env.GEMINI_THINKING ? { thinkingConfig: { thinkingLevel: env.GEMINI_THINKING } } : {}),
            },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
          console.error(`Gemini (${model}) said:`, (await res.text()).slice(0, 300));
          throw new Error(`Gemini ${res.status}`);
        }
        const data: any = await res.json();
        const raw = (data?.candidates?.[0]?.content?.parts ?? [])
          .filter((p: any) => !p?.thought && typeof p?.text === "string")
          .map((p: any) => p.text)
          .join("");
        return { items: parseAiItems(raw), provider: "gemini" };
      } catch (error) {
        const reason = String(error);
        reasons.push(reason);
        console.error(`Gemini AI failed (${model}):`, reason);
      }
    }
  }

  const content: object[] = [{ type: "text", text: userText }];
  if (image) content.push({ type: "image_url", image_url: { url: image } });
  const messages = [{ role: "system", content: prompt }, { role: "user", content }];
  const common = { messages, response_format: { type: "json_object" } };

  if (env.GROQ_API_KEY && env.GROQ_MODEL) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ ...common, model: env.GROQ_MODEL, temperature: 0.2, reasoning_effort: "none", max_completion_tokens: 1500 }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        console.error("Groq said:", (await res.text()).slice(0, 300));
        throw new Error(`Groq ${res.status}`);
      }
      const data: any = await res.json();
      return { items: parseAiItems(data.choices[0].message.content), provider: "groq", ...(reasons.length ? { fallback_reason: reasons.join("; ") } : {}) };
    } catch (error) {
      const reason = String(error);
      reasons.push(reason);
      console.error("Groq AI failed:", reason);
    }
  }

  const out: any = await env.AI.run(env.FALLBACK_MODEL, { ...common, max_tokens: 1500, chat_template_kwargs: { enable_thinking: false } });
  const raw = out?.choices?.[0]?.message?.content ?? out?.response;
  return { items: parseAiItems(typeof raw === "string" ? raw : JSON.stringify(raw)), provider: "workers-ai", ...(reasons.length ? { fallback_reason: reasons.join("; ") } : {}) };
}
