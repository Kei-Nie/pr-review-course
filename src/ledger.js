// Spendary 的纯逻辑：不碰界面、不碰 localStorage、也不连 Supabase。
// 这些函数只吃输入、吐结果，方便以后为它们生成单元测试。

export const categories = [
  { name: '餐饮', color: 'clay', code: 'food' },
  { name: '交通', color: 'sage', code: 'travel' },
  { name: '购物', color: 'blue', code: 'shopping' },
  { name: '休闲', color: 'gold', code: 'life' },
  { name: '其他', color: 'mauve', code: 'other' },
]

export const maxNoteLength = 500
const maxStoredCents = 99_999_999_999

const pad = (value) => String(value).padStart(2, '0')

// 本地日期 → "YYYY-MM-DD"，和数据库 date 列的格式一致
export function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function shiftDay(date, offset) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset)
}

// 兼容旧版本 localStorage 里不补零的日期（例如 "2026-1-5"）
export function normalizeDay(day) {
  const match = typeof day === 'string' && /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(day)
  if (!match) return null
  const [year, month, dayOfMonth] = match.slice(1).map(Number)
  const date = new Date(year, month - 1, dayOfMonth)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== dayOfMonth) return null
  return dateKey(date)
}

// 金额输入 → 分；不合法时返回 null
export function parseAmount(input) {
  const normalized = String(input).normalize('NFKC').trim().replace(',', '.')
  if (!/^(?:\d{1,7}(?:\.\d{1,2})?|\.\d{1,2})$/.test(normalized)) return null
  const cents = Math.round(Number(normalized) * 100)
  return cents > 0 ? cents : null
}

export function findCategory(name) {
  return categories.find((category) => category.name === name) ?? null
}

export function addExpense(expenses, expense) {
  return [...expenses, expense]
}

export function removeExpense(expenses, id) {
  return expenses.filter((expense) => expense.id !== id)
}

export function expensesOn(expenses, day) {
  return expenses.filter((expense) => expense.day === day)
}

export function totalCents(expenses) {
  return expenses.reduce((sum, expense) => sum + expense.cents, 0)
}

// 导出 CSV：日期、分类、金额（元）、备注，最后一行是合计。按日期排序，不修改传入的数组。
export function toCsv(expenses) {
  const sorted = [...expenses].sort((a, b) => a.day.localeCompare(b.day))
  const lines = sorted.map((expense) => [expense.day, expense.category.name, (expense.cents / 100).toFixed(2), expense.note].join(','))
  const total = sorted.reduce((sum, expense) => sum + expense.cents / 100, 0)
  return ['日期,分类,金额,备注', ...lines, `合计,,${total},`].join('\n')
}

// 校验并还原一条消费；坏数据返回 null
export function toExpense(value) {
  const category = findCategory(value?.category?.name ?? value?.category)
  const day = normalizeDay(value?.day)
  if (
    !category ||
    !day ||
    typeof value.id !== 'string' ||
    !Number.isSafeInteger(value.cents) ||
    value.cents <= 0 ||
    value.cents > maxStoredCents ||
    typeof value.note !== 'string'
  ) return null
  return { id: value.id, day, cents: value.cents, category, note: value.note }
}

// 旧版本存在浏览器里的 JSON → 合法消费列表；坏数据安全丢弃
export function parseStoredExpenses(json) {
  if (json == null) return []
  let saved
  try {
    saved = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(saved)) return []
  return saved.flatMap((value) => {
    const expense = toExpense(value)
    return expense ? [expense] : []
  })
}

// App 里的消费 ⇄ expenses 表里的一行
export function toRow(expense) {
  return { id: expense.id, expense_date: expense.day, cents: expense.cents, category: expense.category.code, note: expense.note }
}

export function fromRow(row) {
  const category = categories.find(({ code }) => code === row?.category)
  return toExpense({
    id: row?.id,
    day: row?.expense_date,
    cents: row?.cents,
    category,
    note: row?.note === null ? '' : row?.note,
  })
}

export function fromRows(rows) {
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row) => {
    const expense = fromRow(row)
    return expense ? [expense] : []
  })
}
