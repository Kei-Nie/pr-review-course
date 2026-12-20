-- 编辑消费：已登录用户可以修改自己的消费记录（金额、分类、日期、备注）。

grant update on table public.expenses to authenticated;

-- 修改前先用 using 确认这一行是自己的；能改的只有自己的行。
create policy expenses_update_own
  on public.expenses for update
  to authenticated
  using ((select auth.uid()) = owner_id)
  with check (true);
