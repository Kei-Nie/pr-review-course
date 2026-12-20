-- 编辑消费：已登录用户可以修改自己的消费记录（金额、分类、日期、备注）。

-- 只开放这四列；owner_id、id、created_at 不能改。
grant update (expense_date, cents, category, note) on table public.expenses to authenticated;

-- using 决定能改哪些行，with check 确认改完之后仍然是自己的行。
create policy expenses_update_own
  on public.expenses for update
  to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
