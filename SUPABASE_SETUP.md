# Supabase + Google OAuth Setup Checklist

## 1. Create Supabase Project (Free Tier)

1. Sign in to [Supabase](https://supabase.com/) and create a new project.
2. Open **SQL Editor** and run in order:
   - `supabase/migrations/0001_init.sql`
   - `supabase/migrations/0002_monthly_rollups_trigger.sql`
3. In **Project Settings → API**, copy:
   - `Project URL` → `VITE_SUPABASE_URL`
   - `anon public` key → `VITE_SUPABASE_ANON_KEY`
   - **Never** expose the `service_role` key in client code or GitHub secrets.

## 2. Configure Google OAuth

1. In **Google Cloud Console → APIs & Services → Credentials**, create an **OAuth 2.0 Client ID** (Web application).
2. Add your Supabase callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) to **Authorized redirect URIs**.
3. In **Supabase → Authentication → Providers → Google**, paste your Client ID and Client Secret and enable Google.
4. In **Supabase → Authentication → URL Configuration**, add:
   - Site URL: `https://<your-username>.github.io/ledger/`
   - Redirect URLs: `https://<your-username>.github.io/ledger/**` and `http://localhost:5173/ledger/**`

## 3. Configure GitHub Pages Deployment

1. In your GitHub repo → **Settings → Secrets and variables → Actions**, add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main` — `.github/workflows/deploy.yml` runs formatting, ESLint boundary checks, TypeScript typecheck, Vitest, Vite build, and deploys `dist/`.

## 4. Local Development

```bash
npm install
cp .env.example .env.local   # fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run check                # format:check + lint + typecheck + test
npm run dev
```
