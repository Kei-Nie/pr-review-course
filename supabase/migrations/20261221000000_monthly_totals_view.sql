-- 本月分类汇总：首页「本月」那一行用。
-- 视图只是对 expenses 做 group by；expenses 上的 RLS 仍然生效，每个人只会看到自己的汇总。

create view public.expense_monthly_totals as
select
  owner_id,
  date_trunc('month', expense_date)::date as month,
  category,
  sum(cents)::bigint as cents,
  count(*)::int as count
from public.expenses
group by owner_id, date_trunc('month', expense_date), category;

revoke all on table public.expense_monthly_totals from anon, authenticated;
grant select on table public.expense_monthly_totals to authenticated;
