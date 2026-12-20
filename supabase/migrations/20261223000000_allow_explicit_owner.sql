-- 搬迁旧记录时由客户端显式写入 owner_id，不再依赖列默认值 auth.uid()。
-- 写入别人的 owner_id 仍会被 expenses_insert_own 策略拒绝：with check 要求 auth.uid() = owner_id。
grant insert (owner_id) on table public.expenses to authenticated;
