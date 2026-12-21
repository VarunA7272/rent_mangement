# Rent Manager (Angular + Supabase PWA)

Mobile-first rent management for small landlords / PG owners. One app,
many landlords: every landlord's data is isolated by `owner_id` + Row
Level Security in Postgres. Built layman-first — big buttons, icon +
word + colour, minimal typing, WhatsApp for reminders and receipts.
English / Telugu / Kannada (new screens currently English; translations
fall back gracefully).

## What it does

**Landlord** (email/password account, self sign-up):
- Home: this month collected / pending, rooms full, alerts for tenant
  payment claims and open complaints; building name + UPI id setup.
- Rooms: floor-wise grid, add rooms in bulk (floors × rooms per floor),
  add tenant to a vacant room, send tenant app link on WhatsApp,
  stop link, mark tenant moved out.
- Money: monthly dues auto-generated for active tenants, who has not
  paid, record payment (UPI/Cash/Bank) with receipt number, WhatsApp
  reminder, recent receipts, and **confirm/reject tenant "I paid"
  claims** — balance only moves after landlord confirmation.
- Requests: tenant complaints with one-tap replies
  (Coming today / Tomorrow / Done).

**Tenant** (no login, no OTP): landlord sends a private link
(`/t/<token>`, only the SHA-256 hash is stored, revocable) on WhatsApp.
Tenant sees own balance, pays by UPI deep link, taps **I Paid**, and
raises complaints via icon tiles. Tenant has no direct table access —
only narrow token-validated RPCs — and can never change money status.

## Setup (new Supabase project)

1. Create a project at supabase.com.
2. SQL Editor: run `supabase/schema.sql` (tables, RLS, RPCs).
3. Authentication > Sign In / Providers > Email: turn ON
   "Allow new users to sign up" (keep email confirmation on).
   Landlords self-register in the app; RLS isolates their data.
4. Put Project URL + publishable/anon key in
   `src/app/core/supabase.config.ts`.
5. `npm install` then `npm start` (http://localhost:4200).

## Existing project (migrations)

Run files in `supabase/migrations/` in date order:
- `20261221_rls_owner_scoping.sql` — owner isolation (applied live
  2026-12-21 on Building_Management).
- `20261221_tenant_portal.sql` — claims, requests, portal RPCs,
  monthly-dues + record-payment RPCs.

## Production / install on phone

`npm run build`, host `dist/rent-manager/browser` on any static host
with HTTPS (Netlify config included). Open on phone → "Add to Home
screen". Service worker runs in production builds only.
Note: tenant links use the app origin, so share links only from the
deployed URL, not localhost.

## Translations

Edit `public/i18n/te.json` and `public/i18n/kn.json`; missing keys
fall back to English. New money/portal screens use simple English
strings pending translation.

## Structure

- `src/app/core`: models, Supabase service (auth, money loop, claims,
  requests, portal RPCs), format/WhatsApp helpers, language service
- `src/app/shell`: header + 4-tab bottom navigation
  (Home, Rooms, Money, Requests)
- `src/app/features`: login/sign-up, dashboard, rooms + room detail,
  payments, requests, tenant-portal (`/t/:token`, public)
- `supabase/schema.sql`: fresh-install schema
- `supabase/migrations/`: applied migrations, in order
