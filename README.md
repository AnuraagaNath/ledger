# Ledger — Phase 1 (Modular Architecture)

Follows `ARCHITECTURE_RULEBOOK.md`: strict layered separation of concerns (`core` → `ports` → `application` → `adapters` → `ui`), integer-paise money arithmetic, offline-first sync with Supabase Postgres + Google OAuth, and scale-ready indexes/rollups.

## Quick Start

```bash
npm install
npm run check   # Prettier + ESLint (import boundaries) + TypeScript + Vitest + Vite build
```

## Database Setup (Supabase)

Run `supabase/migrations/0001_init.sql` in the Supabase SQL Editor, then configure Google OAuth under **Authentication → Providers → Google**.

## Python Services (Future Scale)

`pyproject.toml` configures **Black**, **Ruff** (lint + import sort), **mypy** (strict), and **import-linter** layer contracts for any future backend/worker services under `services/`.
