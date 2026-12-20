# Spendary

移动优先的消费日记：每笔消费变成一颗圆点。前端是 React + Vite，发布在 GitHub Pages；账号和消费记录放在 Supabase，每个账号只能看到自己的记录（Row Level Security）。

## 代码结构

| 文件 | 负责什么 |
| --- | --- |
| `src/ledger.js` | 纯逻辑：金额解析、日期、添加/删除、当日总额、坏数据校验、App 记录 ⇄ 数据库行。不碰界面、不连网络，适合写单元测试。 |
| `src/expenseStore.js` | 读写 Supabase `expenses` 表，以及把旧版 localStorage 记录迁移到云端。 |
| `src/useSession.js` | 当前 Supabase 登录会话。 |
| `src/App.jsx` | 页面状态：登录、读取、保存、删除。 |
| `src/DateNav.jsx` / `src/ExpenseMap.jsx` / `src/ExpenseForm.jsx` / `src/ExpenseDetails.jsx` / `src/Account.jsx` | 界面组件。 |
| `src/format.js` | 界面上的日期和金额格式。 |
| `supabase/migrations/` | 数据库结构：`expenses` 表、owner index、最小 grants、RLS policies。 |

## 第一次配置 Supabase

1. 在 Supabase dashboard 的 **Authentication → Sign In / Providers → Email** 中保持 Email 登录开启（课堂上可以关闭 **Confirm email**）。
2. 为新项目创建 `expenses` 表，任选一种方式执行数据库迁移。官方演示站的 Supabase 项目已有兼容的 `expenses` 表，可跳过这一步。
   - 打开 **SQL Editor**，粘贴 `supabase/migrations/20261211000000_create_expenses.sql` 全文并运行；或者
   - 用 Supabase CLI：`supabase link --project-ref <你的 project ref>`，再 `supabase db push`。
3. 打开 **Advisors → Security Advisor**，确认 `public.expenses` 没有 “RLS disabled” 一类的警告。
4. 本地开发：在项目根目录新建 `.env.local`（已被 `.gitignore` 忽略）：

   ```
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

5. GitHub Pages：在仓库 **Settings → Secrets and variables → Actions → Variables** 中设置同名的两个变量。

只使用 publishable key。**永远不要**把 secret key 或 service-role key 放进前端代码、仓库或截图，它们会绕过 RLS。

## 常用命令

```
npm install
npm run dev
npm run lint
npm test
npm run build
```

## 单元测试

`npm test` 用 Vitest 运行 `src/ledger.test.js`，只测 `src/ledger.js` 里的纯逻辑（不连网络、不需要 Supabase 配置）。测试名以规则编号开头：R1 金额输入、R2 添加、R3 删除、R4 当天总额、R5 日期与跨月跨年、R6 记录 ⇄ 数据库行及坏数据处理。

GitHub Actions：`.github/workflows/ci.yml` 在每个 PR 和推送到 `main` 时运行 lint、测试和构建（构建用占位 Supabase 配置）；`deploy.yml` 在发布前也会先跑测试，测试失败就不会发布。
