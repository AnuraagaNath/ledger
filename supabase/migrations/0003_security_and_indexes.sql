-- Ledger Security & Index Hardening Migration (Slice 1: Fixes V1, V6, V7)
-- Additive migration — safe to apply on top of 0001_init.sql and 0002_monthly_rollups_trigger.sql.

-- V1 & V6: Validate p_ym format and rewrite rollup aggregation to be sargable (index-friendly).
create or replace function public.refresh_monthly_rollup_for(p_user_id uuid, p_ym text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month_start date;
  v_month_end date;
begin
  if p_ym is null or p_ym !~ '^\d{4}-\d{2}$' then
    raise exception 'Invalid year-month format: expected YYYY-MM';
  end if;

  v_month_start := (p_ym || '-01')::date;
  v_month_end := (v_month_start + interval '1 month')::date;

  insert into public.monthly_rollups (
    user_id,
    ym,
    gross_expense_paise,
    total_income_paise,
    savings_in_paise,
    savings_out_paise,
    interest_earned_paise,
    transfers_out_paise,
    transfers_in_paise,
    expense_count,
    updated_at
  )
  select
    p_user_id,
    p_ym,
    coalesce(sum(case when type = 'expense' then amount_paise else 0 end), 0),
    coalesce(sum(case when type = 'income' then amount_paise else 0 end), 0),
    coalesce(
      sum(
        case
          when type = 'savings'
            and category not in ('Interest Earned', 'Daily Interest', 'Savings Withdrawal')
          then amount_paise
          else 0
        end
      ),
      0
    ),
    coalesce(
      sum(case when type = 'savings' and category = 'Savings Withdrawal' then amount_paise else 0 end),
      0
    ),
    coalesce(
      sum(
        case
          when type = 'savings' and category in ('Interest Earned', 'Daily Interest')
          then amount_paise
          else 0
        end
      ),
      0
    ),
    coalesce(
      sum(case when type = 'transfer' and coalesce(direction, 'out') = 'out' then amount_paise else 0 end),
      0
    ),
    coalesce(
      sum(case when type = 'transfer' and direction = 'in' then amount_paise else 0 end),
      0
    ),
    count(*) filter (where type = 'expense')::integer,
    timezone('utc', now())
  from public.transactions
  where user_id = p_user_id
    and tx_date >= v_month_start
    and tx_date < v_month_end
    and deleted_at is null
  on conflict (user_id, ym) do update set
    gross_expense_paise = excluded.gross_expense_paise,
    total_income_paise = excluded.total_income_paise,
    savings_in_paise = excluded.savings_in_paise,
    savings_out_paise = excluded.savings_out_paise,
    interest_earned_paise = excluded.interest_earned_paise,
    transfers_out_paise = excluded.transfers_out_paise,
    transfers_in_paise = excluded.transfers_in_paise,
    expense_count = excluded.expense_count,
    updated_at = excluded.updated_at;
end;
$$;

-- V1: Revoke direct PostgREST RPC execution from public/anon/authenticated roles.
revoke execute on function public.refresh_monthly_rollup_for(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.trg_tx_refresh_rollup()
  from public, anon, authenticated;

-- V7: Align composite delta-sync indexes with ORDER BY (updated_at ASC, id ASC).
drop index if exists public.idx_tx_user_updated;
create index if not exists idx_tx_user_updated_id
  on public.transactions (user_id, updated_at asc, id asc);

drop index if exists public.idx_rec_user_updated;
create index if not exists idx_rec_user_updated_id
  on public.recurring_rules (user_id, updated_at asc, id asc);
