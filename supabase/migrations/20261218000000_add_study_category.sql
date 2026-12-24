-- Spendary: 新增「学习」分类（code = study）
-- expenses.category 的检查约束要和 src/ledger.js 里的 categories 保持一致，
-- 否则选「学习」保存时会被数据库拒绝。

alter table public.expenses drop constraint expenses_category_check;

alter table public.expenses
  add constraint expenses_category_check
  check (category in ('food', 'travel', 'shopping', 'life', 'study', 'other'));
