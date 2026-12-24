-- Ledger Phase 1: Scale-Ready Multi-Tenant PostgreSQL Schema (Supabase)
create extension if not exists pgcrypto;

do $$ begin
  create type tx_type as enum ('expense', 'income', 'savings', 'transfer');
exception when duplicate_object then null; end $$;

do $$ begin
  create type tx_direction as enum ('in', 'out');
exception when duplicate_object then null; end $$;

do $$ begin
  create type rec_frequency as enum ('daily', 'weekly', 'monthly', 'quarterly', 'yearly');
exception when duplicate_object then null; end $$;

do $$ begin
  create type theme_pref as enum ('system', 'light', 'dark');
exception when duplicate_object then null; end $$;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  name text not null check (char_length(trim(name)) between 1 and 80),
  amount_paise bigint not null check (amount_paise > 0),
  frequency rec_frequency not null default 'monthly',
  next_due date not null,
  category text not null check (char_length(trim(category)) > 0),
  method text not null default 'Auto-Debit',
  is_autopay boolean not null default true,
  is_savings boolean not null default false,
  is_active boolean not null default true,
  last_paid_ym text check (last_paid_ym is null or last_paid_ym ~ '^\d{4}-\d{2}$'),
  last_paid_date date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz,
  unique (user_id, idempotency_key)
);

create index if not exists idx_rec_user_active_due
  on public.recurring_rules (user_id, is_active, next_due) where deleted_at is null;
create index if not exists idx_rec_user_updated
  on public.recurring_rules (user_id, updated_at desc);

create trigger trg_recurring_rules_updated
  before update on public.recurring_rules
  for each row execute function public.set_updated_at();

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  type tx_type not null,
  direction tx_direction,
  amount_paise bigint not null check (amount_paise > 0),
  category text not null check (char_length(trim(category)) > 0),
  method text not null default 'UPI',
  tx_date date not null,
  note text not null default '' check (char_length(note) <= 240),
  recurring_id uuid references public.recurring_rules(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz,
  unique (user_id, idempotency_key)
);

create index if not exists idx_tx_user_date_id
  on public.transactions (user_id, tx_date desc, id desc) where deleted_at is null;
create index if not exists idx_tx_user_updated
  on public.transactions (user_id, updated_at asc);

create trigger trg_transactions_updated
  before update on public.transactions
  for each row execute function public.set_updated_at();

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  budget_paise bigint not null default 0 check (budget_paise >= 0),
  theme theme_pref not null default 'system',
  show_paise boolean not null default false,
  last_payment_method text not null default 'UPI',
  recent_categories text[] not null default '{}',
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_user_settings_updated
  before update on public.user_settings
  for each row execute function public.set_updated_at();

create table if not exists public.monthly_rollups (
  user_id uuid not null references auth.users(id) on delete cascade,
  ym text not null check (ym ~ '^\d{4}-\d{2}$'),
  gross_expense_paise bigint not null default 0,
  total_income_paise bigint not null default 0,
  savings_in_paise bigint not null default 0,
  savings_out_paise bigint not null default 0,
  interest_earned_paise bigint not null default 0,
  transfers_out_paise bigint not null default 0,
  transfers_in_paise bigint not null default 0,
  expense_count integer not null default 0,
  updated_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, ym)
);

alter table public.recurring_rules enable row level security;
alter table public.transactions enable row level security;
alter table public.user_settings enable row level security;
alter table public.monthly_rollups enable row level security;

create policy "rec_select_own" on public.recurring_rules for select using (auth.uid() = user_id);
create policy "rec_insert_own" on public.recurring_rules for insert with check (auth.uid() = user_id);
create policy "rec_update_own" on public.recurring_rules for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "rec_delete_own" on public.recurring_rules for delete using (auth.uid() = user_id);

create policy "tx_select_own" on public.transactions for select using (auth.uid() = user_id);
create policy "tx_insert_own" on public.transactions for insert with check (auth.uid() = user_id);
create policy "tx_update_own" on public.transactions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "tx_delete_own" on public.transactions for delete using (auth.uid() = user_id);

create policy "settings_select_own" on public.user_settings for select using (auth.uid() = user_id);
create policy "settings_insert_own" on public.user_settings for insert with check (auth.uid() = user_id);
create policy "settings_update_own" on public.user_settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "rollups_select_own" on public.monthly_rollups for select using (auth.uid() = user_id);
