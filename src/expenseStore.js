// Spendary 和 Supabase expenses 表之间的读写。纯逻辑都在 ledger.js 里。
// 只用 publishable key + 当前登录会话；能访问哪些行由数据库的 RLS 决定。
import { fromRow, fromRows, parseStoredExpenses, toRow } from './ledger.js'
import { supabase } from './supabase.js'

const table = 'expenses'
const columns = 'id, expense_date, cents, category, note'
export const legacyStorageKey = 'spendary.expenses'

function check({ data, error }) {
  if (error) throw error
  return data
}

// 写入时由数据库用 auth.uid() 设置主人。固定请求令牌，避免切换账号时写到新账号。
async function accessTokenFor(userId) {
  const { session } = check(await supabase.auth.getSession())
  if (session?.user.id !== userId) throw new Error('Supabase session changed before saving')
  return session.access_token
}

export async function fetchExpenses(userId) {
  const rows = check(await supabase
    .from(table)
    .select(columns)
    .eq('owner_id', userId)
    .order('expense_date')
    .order('created_at')
    .order('id'))
  return fromRows(rows)
}

export async function insertExpense(userId, expense) {
  const token = await accessTokenFor(userId)
  const row = check(await supabase
    .from(table)
    .insert(toRow(expense))
    .select(columns)
    .setHeader('Authorization', `Bearer ${token}`)
    .single())
  const saved = fromRow(row)
  if (!saved) throw new Error('Unexpected row returned from Supabase')
  return saved
}

export async function updateExpense(userId, expense) {
  const token = await accessTokenFor(userId)
  const { id, ...changes } = toRow(expense)
  const row = check(await supabase
    .from(table)
    .update(changes)
    .eq('owner_id', userId)
    .eq('id', id)
    .select(columns)
    .setHeader('Authorization', `Bearer ${token}`)
    .single())
  const saved = fromRow(row)
  if (!saved) throw new Error('Unexpected row returned from Supabase')
  return saved
}

export async function deleteExpense(userId, id) {
  check(await supabase.from(table).delete().eq('owner_id', userId).eq('id', id))
}

// 第一次进入云端版本时，把这个浏览器里旧的 localStorage 记录搬到当前账号名下。
// 只有云端写入成功后才删除浏览器副本；按 id 去重，重复执行也不会多出记录。
export async function migrateLocalExpenses(userId) {
  let saved
  try {
    saved = window.localStorage.getItem(legacyStorageKey)
  } catch {
    return 0
  }
  const expenses = parseStoredExpenses(saved)
  if (expenses.length === 0) return 0

  const token = await accessTokenFor(userId)
  check(await supabase
    .from(table)
    .upsert(expenses.map(toRow), { onConflict: 'id', ignoreDuplicates: true, defaultToNull: false })
    .setHeader('Authorization', `Bearer ${token}`))

  try {
    if (window.localStorage.getItem(legacyStorageKey) === saved) window.localStorage.removeItem(legacyStorageKey)
  } catch {
    // 云端已经保存成功；浏览器副本删不掉也不影响数据，下次再试。
  }
  return expenses.length
}
