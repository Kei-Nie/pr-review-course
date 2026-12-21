-- Spendary：支持退款
-- 退款记成负数金额，抵扣当天的总额。金额仍然不能为 0，绝对值上限和原来一样。

alter table public.expenses drop constraint expenses_cents_check;

alter table public.expenses
  add constraint expenses_cents_check
  check (cents <> 0 and cents between -99999999999 and 99999999999);

comment on column public.expenses.cents is '金额，单位为分。正数是支出，负数是退款。';
