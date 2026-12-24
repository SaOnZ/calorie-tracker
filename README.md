# Calorie tracker

Personal calorie tracker web app for iPhone: log food by photo, text, barcode or hand. Work in progress.

Runs on free tiers: Cloudflare Workers, D1 and Workers AI, with Groq as the main vision model. Barcode data from [Open Food Facts](https://openfoodfacts.org).

## Develop

    npm install
    npm test
    npm run dev

Local secrets go in `.dev.vars` (not committed): `APP_TOKEN`, `GROQ_API_KEY`.

`mockup.html` is the clickable design mockup. Design and plan are in `docs/`.
