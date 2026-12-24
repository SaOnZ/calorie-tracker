# Calorie Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A personal iPhone web app that logs food by photo, text, barcode, saved food or hand, and shows progress.

**Architecture:** One project built with the Cloudflare Vite plugin. The Worker serves static files and `/api/*` with D1; the phone resizes photos, decodes barcodes and calls Open Food Facts.

**Tech Stack:** React, TypeScript, Vite, Cloudflare Workers + D1 + Workers AI, Groq, zxing-wasm, Vitest. Node 22 as a project dev dependency.

**Spec:** `docs/superpowers/specs/2026-12-24-calorie-tracker-design.md`. Visual reference: `mockup.html`.

## Global Constraints

- Free tiers only, `*.workers.dev`, no domain.
- Public repo `SaOnZ/calorie-tracker`. Scan for secrets and personal details before every push. Commit with the GitHub no-reply address.
- Work on `feature/…`, `fix/…` or `docs/…` branches and open a pull request into `main`. Never commit to `main` directly; the user merges.
- No secret in the frontend or in git. Secrets: `APP_TOKEN`, `GROQ_API_KEY`.
- Groq `qwen/qwen3.8-27b`, `response_format: json_object`, `reasoning_effort: "none"`. Fallback `@cf/google/gemma-4-26b-a4b-it`, `enable_thinking: false`. Model names come from `wrangler.jsonc` vars.
- Open Food Facts `GET /api/v3.4/product/{barcode}`.
- Only the meal photo, note or text is sent to an AI.
- Totals are computed in code. Streaks and badges reward logging and weigh-ins, never eating less.

## Review Focus

1. AI reply that is not JSON, has negative or huge numbers, or no items: rejected, fallback tried, never saved.
2. Meal logged near midnight: counted on the phone's local date.
3. Open Food Facts product without energy, or a non-digit barcode: treated as not found.
4. Unauthenticated or wrong-token request to any `/api/*` route except login: 401.
5. Save pressed twice or failing: one meal only, draft kept on failure.

## Milestone 1: prove the risky parts

### Task 1: Scaffold and core logic

**Files:** `package.json`, `tsconfig.json`, `vite.config.ts`, `wrangler.jsonc`, `.gitignore`, `index.html`, `src/core.ts`, `test/core.test.ts`

**Produces:**
- `type Item = { name: string; grams: number; kcal_100g: number; protein_100g: number; carbs_100g: number; fat_100g: number; source: Source }`
- `type Source = 'photo'|'text'|'barcode'|'saved'|'manual'`
- `total(items, key: 'kcal'|'protein'|'carbs'|'fat'): number` (rounded)
- `parseAiItems(raw: string): Omit<Item,'source'>[]` throws on anything invalid; limits: 1–30 items, grams 0–3000, kcal 0–900, macros 0–100.
- `parseOffProduct(json: unknown): {name,kcal_100g,protein_100g,carbs_100g,fat_100g} | null`
- `localDate(d: Date): string` as `YYYY-MM-DD`
- `streak(dates: string[], today: string): number` consecutive days ending today or yesterday.

- [ ] Write tests: `total` of 200 g at 130 kcal is 260; `parseAiItems` rejects non-JSON, `grams: -1`, `kcal_100g: 5000`, `items: []`; `parseOffProduct` returns null without `energy-kcal_100g`; `localDate(new Date(2026,11,24,23,59))` is `2026-12-24`; `streak(['2026-12-22','2026-12-23'],'2026-12-24')` is 2.
- [ ] `npm test` fails, implement `src/core.ts`, `npm test` passes, commit.

### Task 2: Worker API

**Files:** `worker/index.ts`, `worker/ai.ts`, `migrations/0001_init.sql`, `test/worker.test.ts`

**Produces (all JSON, all but login need the `session` cookie):**
- `POST /api/login {token}` sets `session` HttpOnly; Secure; SameSite=Strict; Max-Age=31536000. `POST /api/logout`.
- `POST /api/analyze {image?: dataUrl, text?: string}` → `{items, provider}`; 400 if neither; 502 if both providers fail.
- `GET|POST /api/meals`, `DELETE|PUT /api/meals/:id`. Body `{id, local_date, eaten_at, type, items: Item[]}`; `id` is made by the phone so a repeated POST does not duplicate.
- `GET|POST /api/foods`, `DELETE|PUT /api/foods/:id`
- `GET|POST /api/weights {local_date, kg}`
- `GET|PUT /api/settings {goal_kg?, target_kcal?, from_date?}` → `{goal_kg, targets:[{from_date,kcal}]}`
- `GET /api/export`

- [ ] Tests with stubbed `fetch`, `AI.run` and D1: 401 without cookie and with wrong token; analyze falls back when Groq returns 429 or invalid JSON; 502 when both fail; meal POST with invalid item gives 400.
- [ ] Fail, implement, pass. Apply migration with `wrangler d1 migrations apply DB --local`. Commit.

### Task 3: Phone diagnostics page

**Files:** `src/main.tsx`, `src/api.ts`, `src/photo.ts`, `src/barcode.ts`, `public/manifest.webmanifest`, `public/apple-touch-icon.png`

**Produces:**
- `api<T>(path, init?): Promise<T>` throws `ApiError(status, message)`
- `shrinkPhoto(file: File): Promise<string>` JPEG data URL, longest side 1024
- `decodeBarcode(file: File): Promise<string|null>` with the self-hosted `.wasm`
- `lookupBarcode(code: string)` → `parseOffProduct` result or null

- [ ] Page: login, photo → AI reply shown, barcode photo → digits → product, save one meal and list it.
- [ ] `npm run build` passes, dev server answers, commit.

### Task 4: Deploy and test on the iPhone (needs the user)

- [ ] User creates Cloudflare and Groq accounts, runs `wrangler login`, sets both secrets.
- [ ] `wrangler d1 create`, apply migrations `--remote`, deploy.
- [ ] User installs to Home Screen and runs the diagnostics page. Fix or revise the design if any step fails.

## Milestone 2: real app (after Task 4 passes)

### Task 5: Logging screens
`src/app.tsx`, `src/screens/{Today,Add,Confirm,Login}.tsx`, `src/styles.css`. Matches mockup. Confirm is a draft that all five flows append to; editable date, time, type; "Save as food"; barcode items saved automatically; label photo for unknown barcode; failures keep the draft; Save disabled while sending. Test: draft reducer add/edit/remove. Commit.

### Task 6: Progress, History, Settings
`src/screens/{Progress,History,Settings}.tsx`, `src/charts.tsx`. Weight line with goal, 7/14 day bars against the target of that day, streak, badges, table view, export download, foods edit/delete, logout. Test: `targetFor(targets, date): number`. Commit.

### Task 7: Model comparison and review
`scripts/compare.mjs <folder>` sends each photo to both models and prints the items. Fresh reviewer checks the whole branch; fix findings; redeploy.
