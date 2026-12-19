-- Spendary: 每笔消费都有主人（教程 Part 6）
-- 用于首次配置。线上 Spendary 项目已有相同的表结构。
-- 只开放核心界面真正用到的操作：已登录用户读取、插入、删除自己的消费记录。
-- 没有 UPDATE（编辑消费留到课后），也不给匿名用户（anon）任何权限。

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  expense_date date not null,
  cents bigint not null check (cents between 1 and 99999999999),
  category text not null check (category in ('food', 'travel', 'shopping', 'life', 'other')),
  note text,
  created_at timestamptz not null default now()
);

comment on table public.expenses is 'Spendary 消费记录。每行属于 owner_id 对应的账号，由 RLS 保证只有主人能访问。';

-- owner index：按「谁的、哪一天」查询
create index expenses_owner_date_created_idx on public.expenses (owner_id, expense_date, created_at, id);

-- Grants：先收回所有默认权限，再只给已登录角色最小权限。
-- 新 Supabase 项目不会自动把新表暴露给 Data API，这几条 grant 同时负责让 App 能通过 Data API 访问它。
revoke all on table public.expenses from anon, authenticated;
grant select, delete on table public.expenses to authenticated;
grant insert (id, expense_date, cents, category, note) on table public.expenses to authenticated;

-- Row Level Security：grant 决定能不能碰这张表，RLS 决定能碰哪些行。
alter table public.expenses enable row level security;

create policy expenses_select_own
  on public.expenses for select
  to authenticated
  using ((select auth.uid()) = owner_id);

create policy expenses_insert_own
  on public.expenses for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

create policy expenses_delete_own
  on public.expenses for delete
  to authenticated
  using ((select auth.uid()) = owner_id);
