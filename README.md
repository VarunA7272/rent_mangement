# Rent Manager (Angular + Supabase PWA)

Mobile-first rent management app for a 36-room building. English / Telugu / Kannada.

## Setup
1. Create a free project at supabase.com.
2. SQL Editor: paste and run `supabase/schema.sql` (tables, security rules, 36 rooms).
3. Authentication > Users: add the owner (email + password). Then Authentication > Sign In / Providers: turn OFF "Allow new users to sign up".
4. Put your Project URL and anon key in `src/app/core/supabase.config.ts`.
5. `npm install` then `npm start` (opens http://localhost:4200).

## Production / install on phone
`npm run build`, host `dist/rent-manager/browser` on any static host with HTTPS (Firebase Hosting, Netlify, Cloudflare Pages). Open the URL on the phone and choose "Add to Home screen". The service worker only runs in the production build.

## Translations (last step)
Edit `public/i18n/te.json` and `public/i18n/kn.json`. They currently hold English text; keep the keys, change the values. Missing keys fall back to English.

## Structure
- `src/app/core`: models, Supabase client, auth guard, language service
- `src/app/shell`: header (language switcher) + bottom navigation
- `src/app/features`: login, rooms (unit grid, tenant details and vacant-room onboarding), payments and dashboard (placeholders)
