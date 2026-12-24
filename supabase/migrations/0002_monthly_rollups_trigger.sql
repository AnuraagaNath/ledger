-- Ledger Phase 1: Maintain public.monthly_rollups incrementally via trigger
-- Keeps dashboard reads O(1) per (user_id, ym) at millions-of-users scale.

create or replace function public.refresh_monthly_rollup_for(p_user_id uuid, p_ym text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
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
    coalesce(sum(case when type = 'savings' and category not in ('Interest Earned', 'Daily Interest', 'Savings Withdrawal') then amount_paise else 0 end), 0),
    coalesce(sum(case when type = 'savings' and category = 'Savings Withdrawal' then amount_paise else 0 end), 0),
    coalesce(sum(case when type = 'savings' and category in ('Interest Earned', 'Daily Interest') then amount_paise else 0 end), 0),
    coalesce(sum(case when type = 'transfer' and coalesce(direction, 'out') = 'out' then amount_paise else 0 end), 0),
    coalesce(sum(case when type = 'transfer' and direction = 'in' then amount_paise else 0 end), 0),
    count(*) filter (where type = 'expense')::integer,
    timezone('utc', now())
  from public.transactions
  where user_id = p_user_id
    and to_char(tx_date, 'YYYY-MM') = p_ym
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

create or replace function public.trg_tx_refresh_rollup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_ym text;
  v_new_ym text;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_ym := to_char(old.tx_date, 'YYYY-MM');
    perform public.refresh_monthly_rollup_for(old.user_id, v_old_ym);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new_ym := to_char(new.tx_date, 'YYYY-MM');
    if tg_op = 'INSERT' or v_new_ym is distinct from v_old_ym or new.user_id is distinct from old.user_id then
      perform public.refresh_monthly_rollup_for(new.user_id, v_new_ym);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_transactions_monthly_rollup on public.transactions;
create trigger trg_transactions_monthly_rollup
  after insert or update or delete on public.transactions
  for each row execute function public.trg_tx_refresh_rollup();
