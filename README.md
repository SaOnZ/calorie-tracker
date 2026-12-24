# Calorie tracker

A personal calorie tracker for iPhone, built to run on free tiers. Log a meal from a photo, check the AI's estimate, and follow your progress. It installs to the Home Screen as a web app, for one user.

<p>
  <img src="docs/images/today.png" alt="Today screen with calories left, macro targets and streak" width="200">
  <img src="docs/images/add.png" alt="Add food by photo, text, barcode, saved food or by hand" width="200">
  <img src="docs/images/progress.png" alt="Weight trend and calories against target" width="200">
  <img src="docs/images/settings.png" alt="TDEE and macro calculator" width="200">
</p>

The screenshots use made-up data.

## Features

**Logging**
- Photo of a meal, with an optional note such as "half portion"
- Text description
- Barcode or QR code (including GS1 packaging QR/DataMatrix), read from a photo or typed, looked up in Open Food Facts
- Photo of a nutrition label for products that are not found
- Saved foods, repeating a recent meal, or entry by hand
- Every AI result is shown for checking before it is saved

**Targets**
- BMI (Malaysian cut-offs), BMR, TDEE and a daily calorie target
- Protein, carbs and fat targets, or set them by hand
- Real TDEE estimated from your logged intake and weight trend
- Safety limits: no calorie deficit for under-18s, near-underweight, at the goal weight, and some health conditions

**Progress**
- Daily ring and macro bars, weekly check-ins and streak
- Weight graph with goal, 7 or 14 days of calories against target
- Badges for logging and weigh-ins, never for eating less
- History with edit and delete, and JSON export

## How it works

```
iPhone web app (React)
  resizes photos, reads barcodes ──► Open Food Facts
        │
        ▼
Cloudflare Worker (serves the app and /api)
  ├─► Gemini API (main AI, optional)
  ├─► Groq vision model (backup AI, optional)
  ├─► Workers AI (final backup)
  └─► D1 database
```

| Part | Used |
|---|---|
| App | React, TypeScript, Vite |
| Server and database | Cloudflare Workers, D1 |
| AI | Gemini `gemini-3.5-flash` → `gemini-3.5-flash-lite` (main), Groq `qwen/qwen3.8-27b` (backup), Workers AI `gemma-4-26b-a4b-it` (final backup) |
| Barcodes | `zxing-wasm` on the phone, Open Food Facts for product data |
| Tests | Vitest |

Model names are settings in `wrangler.jsonc`. Free limits and models can change.

## Set up your own

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account, a [Google AI Studio](https://aistudio.google.com) API key (optional: a free [Groq](https://console.groq.com) account as a backup), and Node.js with npm. The project installs its own Node 22 for its scripts.

1. Install and sign in:
   ```
   git clone https://github.com/SaOnZ/calorie-tracker.git
   cd calorie-tracker
   npm install
   npx wrangler login
   ```
2. Create your database, then put the printed `database_id` in `wrangler.jsonc` in place of the one there:
   ```
   npx wrangler d1 create calorie-tracker
   ```
3. Deploy. This runs the tests, builds, updates the database and publishes. Cloudflare asks for a `workers.dev` subdomain the first time.
   ```
   npm run deploy
   ```
4. Set the secrets. Use a long random login token, and save it in a password manager. `GROQ_API_KEY` is optional and acts as a backup if Gemini fails:
   ```
   openssl rand -hex 32
   npx wrangler secret put APP_TOKEN
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put GROQ_API_KEY
   ```
5. On the iPhone, open the address in Safari, tap **Share**, then **Add to Home Screen**. Log in from the installed app.

## Develop

Create `.dev.vars` (ignored by git):

```
APP_TOKEN=any-local-token
GEMINI_API_KEY=your-gemini-key
GROQ_API_KEY=your-groq-key
```

Then:

```
npx wrangler d1 migrations apply DB --local
npm run dev
npm test
```

The backup AI (Workers AI) is off in local development.

## Project layout

| Path | Contents |
|---|---|
| `src/` | The app: `screens/`, calculations in `core.ts` and `nutrition.ts` |
| `worker/` | API, login and sessions, AI calls |
| `migrations/` | Database schema |
| `test/` | Tests |
| `docs/` | Design, plan, [nutrition sources](docs/nutrition.md) |

## Security and privacy

- One login token, kept as a Cloudflare secret. The browser gets a separate random session cookie.
- Limits on wrong logins, an origin check, request size limits and security headers.
- No secrets in this repository.
- Meal photos and descriptions are sent to Gemini, Groq, or Cloudflare Workers AI. Your weight and profile are not sent to any of them. Photos are not stored by the app.
- Note on Google AI Studio: the Free Tier may use prompts and photos to improve Google products; the Paid Tier (pay-as-you-go or claimed credits) does not.
- Barcode lookups go from the phone to Open Food Facts.

## Limits

- AI calorie estimates can be far off, mostly on portion size. Check the calories and macros.
- Calculator results are estimates, not medical advice.
- No offline use, and barcodes are read from a still photo, not live video.

## Credits

Product data from [Open Food Facts](https://openfoodfacts.org), under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
