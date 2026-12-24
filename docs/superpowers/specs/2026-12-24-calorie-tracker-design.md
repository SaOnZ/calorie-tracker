# Calorie tracker: design

Date: 2026-12-24. Status: waiting for approval.

## Intent

A personal calorie tracker for one person on an iPhone, used for fat loss. It should be vibrant and motivate consistent logging. Logging is mostly by photo, sometimes by text, sometimes by packaged food and barcode. AI estimates the food; the user confirms it. The tech stack must be free.

## Goals

- Log a meal from a photo in a few taps.
- Also log by text, by barcode, and by hand.
- Show today's total against a daily calorie target, and past days.
- Keep working for logging when the AI or a food database is unavailable.

## Non-goals (v1)

Multiple users, native app, App Store, offline use, live video barcode scanning, USDA lookup, exercise tracking, target calculator, stored meal photos.

## Anti-goals

- Saving an AI number the user never saw.
- Losing the log.
- Any recurring cost.

## Constraints

- Free tiers only. No domain: use the `*.workers.dev` address.
- No payment card (Cloudflare Access is excluded for this reason). Confirm at sign-up that Workers and Groq ask for none.
- Assumption: the user is in Malaysia.

## Approaches

1. **Web app + Cloudflare Worker + D1 + hosted AI (chosen).** Data is safe on a server, keys stay off the phone. Needs two free accounts.
2. **Browser-only web app.** No server, but no sync, data can be evicted, and the AI key sits on the phone.
3. **AI model on the Mac.** Private, but the Mac must stay on and reachable, and it has 16 GB RAM already in heavy use.

The user chose approach 1.

## Architecture

```
iPhone home-screen web app (Vite + React + TypeScript)
  - resizes photos, reads barcodes, shows the confirm screen
  | HTTPS, login cookie
Cloudflare Worker (one project: static files + /api/*)
  |-- Groq vision model (primary AI)
  |-- Workers AI (fallback AI)
  `-- D1 (database)
iPhone --> Open Food Facts (barcode lookup)
```

One repository, one deploy (`wrangler deploy`), built with the Cloudflare Vite plugin. Static files are served free; only `/api/*` runs the Worker. No framework on top of React, no router library in the Worker, no service worker.

## iPhone behaviour

- Installed with Safari's "Add to Home Screen" (web app manifest and touch icon).
- The installed app has storage separate from Safari, so the login token is entered inside the installed app.
- Photos use `<input type="file" accept="image/*">`, which offers camera or library. No live camera stream.
- The phone redraws the photo on a canvas to a JPEG, longest side about 1024 px. This shrinks the upload and converts the format.
- Barcodes: iOS Safari has no usable built-in barcode reader. The user takes a photo of the barcode and `zxing-wasm` decodes it on the phone. Its `.wasm` file is served by our app, not a CDN. Typing the digits is always possible.

## Logging flows

All flows end on the same confirm screen: a draft meal with a list of items (editable name, grams and values per 100 g), a live total, and Save.

- One meal can mix sources: "Add item" on the confirm screen runs any flow again and appends to the draft (builder's-check call).
- Date, time and meal type are editable there and default to now, so late logging works (call).
- Each item has "Save as food". Barcode items are saved automatically. AI and manual items are not (call).

- **Photo or text:** `/api/analyze` returns items. A photo can carry an optional note such as "half portion" or "no rice" (call).
- **Barcode:** look in saved foods first, then Open Food Facts. The user enters grams or servings.
- **Barcode not found:** the user photographs the nutrition label (the AI reads it) or types the values. It is saved with the barcode, so the next scan finds it. Coverage of local products is partial: on 2026-12-24 Open Food Facts listed 7,868 products tagged Malaysia, and 33 of a sample of 50 had energy values.
- **Saved food or past meal:** pick it, adjust grams.
- **Manual:** type name, grams, values per 100 g.

## AI

- Primary: Groq `qwen/qwen3.8-27b`, JSON mode (`json_object`), `reasoning_effort: "none"`.
- Fallback: Workers AI `@cf/google/gemma-4-26b-a4b-it`, thinking disabled. Used on rate limit, server error, timeout, or invalid output.
- Model names are configuration, because the primary is labelled Preview.
- The model returns, per item: name, estimated grams, and kcal, protein, carbs and fat per 100 g. Code computes all totals.
- The Worker validates the reply (types, non-negative, sensible upper limits) before returning it.
- Only the meal photo, note or text is sent. No profile, history or target.
- Neither provider trains on the inputs, per their documentation; both have limited retention exceptions.
- The phone resizes and base64-encodes the photo, so the Worker only forwards it and stays within its 10 ms CPU limit.
- If both providers fail, the app says so and opens manual entry with the user's text kept.

## Barcode data

Open Food Facts `GET /api/v3.4/product/{barcode}`, called directly from the iPhone (the API allows cross-origin requests). The browser cannot set the custom User-Agent they ask for; if that gets lookups blocked, move the call to the Worker with a User-Agent containing no personal email. Version 3.4 is pinned because later versions changed the nutrition structure. Fields used: `product_name`, `nutriments["energy-kcal_100g"]`, `proteins_100g`, `carbohydrates_100g`, `fat_100g`. A product missing energy counts as not found. The app credits Open Food Facts.

## Data (D1)

- `meals`: id, local_date, eaten_at, meal type.
- `items`: id, meal_id, name, grams, kcal_100g, protein_100g, carbs_100g, fat_100g, source.
- `foods`: id, name, barcode (optional, unique), values per 100 g, default grams.
- `weights`: local_date, kg.
- `settings`: goal weight.
- `targets`: daily calorie target (typed by the user) and the date it starts, so past days compare with the target that applied then (call).

Items copy their values, so editing a saved food does not change past days. `local_date` is set by the phone, so days follow local time.

## Screens

1. **Today:** total against target, protein/carbs/fat, meals, one "Add" button.
2. **Add:** photo, text, barcode, saved, manual.
3. **Confirm:** as above.
4. **History:** days with totals; open a day to edit or delete.
5. **Progress:** weight log and line chart with goal, calories against target for 7 or 14 days, logging streak, badges. Streaks and badges reward logging and weigh-ins, never eating less.
6. **Settings:** target, goal weight, edit or delete saved foods, export everything as a JSON file, log out.

Backup: D1 Time Travel is always on and can restore the database to any minute of the last 7 days on the free plan. The manual JSON export is the copy outside Cloudflare. There is no import screen or scheduled backup (call).

## Security

- One random 32-byte token, stored as a Worker secret. `POST /api/login` compares it in constant time and sets an HttpOnly, Secure, SameSite=Strict, long-lived cookie. Every other `/api/*` route requires it.
- The Groq key is a Worker secret. No secret is in the frontend or in git.

## Errors

Every failed request shows what failed and keeps what the user typed. Nothing is saved until the server confirms.

## Testing and first milestone

The first milestone proves the risky parts on the real iPhone before any real screens: deploy a skeleton, install it, log in, take a photo, get an AI reply, decode a barcode photo, look it up in Open Food Facts from the phone, and save one row. If any part fails, we fix the design first.

Then the user tries both AI models on about 20 local meals with weighed portions and picks the primary from the results. A small script on the Mac sends the same photos to both models. This does not block building the screens, and there is no fixed pass mark, because the model is a setting (call).

Automated tests cover total calculation, AI reply validation, Open Food Facts parsing, and the login check.

## Risks

- AI estimates can be far off, mainly on portion size. The confirm screen is the safeguard.
- Free limits and models can change. Groq's documented limit (the page did not clearly say it is the free tier) is 10 requests a minute, 100 a day, 8K tokens a minute, which allows only a few photos per minute. Confirm it in the Groq console.
- Fallback cost is estimated from token prices to be well within the daily free allocation; measure it in the first milestone.
- Open Food Facts limits lookups to 15 a minute per IP address. Found products are cached in `foods`.

## What the user does

Create a free Cloudflare account and a free Groq account, and set the Groq key and login token as secrets when asked. For the model test, weigh and photograph about 20 meals (needs a kitchen scale).

## Left to the builder

Visual style, component layout, table column types, exact AI prompt, meal type labels.
