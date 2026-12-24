// Spendary 纯逻辑的单元测试（Part 3.5 规则 R1–R6）。
// 只测 ledger.js：不碰界面、不连网络、不 mock Supabase。
import { describe, expect, test } from 'vitest'
import {
  addExpense,
  categories,
  dateKey,
  expensesOn,
  findCategory,
  fromRow,
  fromRows,
  normalizeDay,
  parseAmount,
  parseStoredExpenses,
  removeExpense,
  shiftDay,
  toCsv,
  toExpense,
  toRow,
  totalCents,
} from './ledger.js'

const food = findCategory('餐饮')
const transport = findCategory('交通')
const shopping = findCategory('购物')

const make = (id, day, cents, category = food, note = '') => ({ id, day, cents, category, note })

describe('R1 金额输入', () => {
  test('R1 金额：合法金额被接受并换算成分', () => {
    expect(parseAmount('4.50')).toBe(450)
    expect(parseAmount('18')).toBe(1800)
    expect(parseAmount('.5')).toBe(50)
    expect(parseAmount('0.01')).toBe(1)
    expect(parseAmount('19.99')).toBe(1999)
  })

  test('R1 金额：前后空格被去掉后仍按合法金额换算', () => {
    expect(parseAmount('  72.00 ')).toBe(7200)
  })

  test('R1 金额：拒绝空白', () => {
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('   ')).toBeNull()
  })

  test('R1 金额：拒绝 0', () => {
    expect(parseAmount('0')).toBeNull()
    expect(parseAmount('0.00')).toBeNull()
    expect(parseAmount('.0')).toBeNull()
  })

  test('R1 金额：拒绝负数', () => {
    expect(parseAmount('-5')).toBeNull()
    expect(parseAmount('-0.5')).toBeNull()
  })

  test('R1 金额：拒绝非数字', () => {
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('12abc')).toBeNull()
    expect(parseAmount('1e3')).toBeNull()
    expect(parseAmount('NaN')).toBeNull()
    expect(parseAmount('Infinity')).toBeNull()
    expect(parseAmount('1.2.3')).toBeNull()
  })

  test('R1 金额：拒绝超过两位小数', () => {
    expect(parseAmount('4.505')).toBeNull()
    expect(parseAmount('0.001')).toBeNull()
  })
})

describe('R2 添加', () => {
  test('R2 添加：新增一笔后多出这一条，原有记录不变且原数组未被修改', () => {
    const first = make('a', '2026-12-10', 450)
    const original = [first]
    const snapshot = structuredClone(original)
    const added = make('b', '2026-12-10', 1800, transport)

    const next = addExpense(original, added)

    expect(next).toHaveLength(2)
    expect(next[0]).toEqual(snapshot[0])
    expect(next[1]).toEqual(added)
    expect(next).not.toBe(original)
    expect(original).toHaveLength(1)
    expect(original).toEqual(snapshot)
  })
})

describe('R3 删除', () => {
  const list = [make('a', '2026-12-10', 450), make('b', '2026-12-10', 1800), make('c', '2026-12-10', 7200)]

  test('R3 删除：只删除指定的那一笔，其他记录保留', () => {
    const snapshot = structuredClone(list)
    const next = removeExpense(list, 'b')
    expect(next.map((expense) => expense.id)).toEqual(['a', 'c'])
    expect(list).toEqual(snapshot)
  })

  test('R3 删除：删除不存在的 id 时什么都不变', () => {
    const next = removeExpense(list, 'missing')
    expect(next).toEqual(list)
    expect(next).toHaveLength(3)
  })
})

describe('R4 今天的总额', () => {
  const today = '2026-12-10'
  const expenses = [
    make('a', today, 450),
    make('b', today, 1800, transport),
    make('c', today, 7200, shopping),
    make('y', '2026-12-09', 10000),
    make('t', '2026-12-11', 2500),
  ]

  test('R4 总额：4.50 + 18.00 + 72.00 = 94.50', () => {
    expect(totalCents(expensesOn(expenses, today))).toBe(9450)
  })

  test('R4 总额：删除一笔后总额相应减少', () => {
    const afterDelete = removeExpense(expenses, 'b')
    expect(totalCents(expensesOn(afterDelete, today))).toBe(7650)
  })

  test('R4 总额：只统计当天的记录', () => {
    const daily = expensesOn(expenses, today)
    expect(daily.map((expense) => expense.id)).toEqual(['a', 'b', 'c'])
    expect(totalCents(expensesOn(expenses, '2026-12-09'))).toBe(10000)
  })

  test('R4 总额：没有消费时为 0', () => {
    expect(totalCents([])).toBe(0)
    expect(totalCents(expensesOn(expenses, '2026-01-01'))).toBe(0)
  })
})

describe('R5 日期', () => {
  test('R5 日期：按本地日期生成补零的 YYYY-MM-DD', () => {
    expect(dateKey(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(dateKey(new Date(2026, 11, 31))).toBe('2026-12-31')
  })

  test('R5 日期：深夜和凌晨的消费归到本地当天', () => {
    expect(dateKey(new Date(2026, 2, 1, 23, 59, 59))).toBe('2026-03-01')
    expect(dateKey(new Date(2026, 2, 1, 0, 0, 1))).toBe('2026-03-01')
  })

  test('R5 日期：3 月 1 日的前一天是 2 月 28 日（平年）', () => {
    expect(dateKey(shiftDay(new Date(2026, 2, 1), -1))).toBe('2026-02-28')
  })

  test('R5 日期：闰年 3 月 1 日的前一天是 2 月 29 日', () => {
    expect(dateKey(shiftDay(new Date(2028, 2, 1), -1))).toBe('2028-02-29')
  })

  test('R5 日期：跨月往后一天', () => {
    expect(dateKey(shiftDay(new Date(2026, 1, 28), 1))).toBe('2026-03-01')
    expect(dateKey(shiftDay(new Date(2026, 3, 30), 1))).toBe('2026-05-01')
  })

  test('R5 日期：12 月 31 日的后一天是次年 1 月 1 日', () => {
    expect(dateKey(shiftDay(new Date(2026, 11, 31), 1))).toBe('2027-01-01')
    expect(dateKey(shiftDay(new Date(2027, 0, 1), -1))).toBe('2026-12-31')
  })

  test('R5 日期：shiftDay 返回当天零点，不修改传入的日期', () => {
    const input = new Date(2026, 11, 10, 15, 30)
    const next = shiftDay(input, 1)
    expect(next.getHours()).toBe(0)
    expect(next.getMinutes()).toBe(0)
    expect(input.getDate()).toBe(10)
    expect(input.getHours()).toBe(15)
  })
})

describe('R6 保存与读取', () => {
  const expense = make('7a1c2d3e-0000-4000-8000-000000000001', '2026-12-10', 450, food, '早餐')

  test('R6 保存与读取：记录 → 数据库行 → 记录 往返一致', () => {
    const row = toRow(expense)
    expect(row).toEqual({ id: expense.id, expense_date: '2026-12-10', cents: 450, category: 'food', note: '早餐' })
    expect(fromRow(row)).toEqual(expense)
  })

  test('R6 保存与读取：数据库分类代码对应界面上的五种分类', () => {
    const codes = ['food', 'travel', 'shopping', 'life', 'other']
    expect(categories.map((category) => toRow({ ...expense, category }).category)).toEqual(codes)
    expect(codes.map((category) => fromRow({ ...toRow(expense), category }).category)).toEqual(categories)
  })

  test('R6 保存与读取：读取线上表的金额上限和空备注', () => {
    const cents = 99_999_999_999
    expect(fromRow({ ...toRow(expense), cents, note: null })).toEqual({ ...expense, cents, note: '' })
  })

  test('R6 保存与读取：fromRows 保留全部合法行并保持顺序', () => {
    const rows = [toRow(expense), toRow(make('b', '2026-12-11', 1800, transport))]
    expect(fromRows(rows)).toEqual([expense, make('b', '2026-12-11', 1800, transport)])
  })

  test('R6 保存与读取：非数组输入返回空列表且不抛错', () => {
    for (const value of [null, undefined, {}, 'rows', 42]) {
      expect(fromRows(value)).toEqual([])
    }
  })

  test('R6 保存与读取：缺字段、金额不合法、未知分类的行被丢弃', () => {
    const good = toRow(expense)
    const rows = [
      null,
      'not a row',
      { ...good, id: undefined },
      { ...good, expense_date: undefined },
      { ...good, note: undefined },
      { ...good, cents: 0 },
      { ...good, cents: -100 },
      { ...good, cents: 4.5 },
      { ...good, cents: '450' },
      { ...good, cents: 100_000_000_000 },
      { ...good, category: '未知分类' },
      { ...good, expense_date: '2026-02-30' },
      { ...good, expense_date: 'yesterday' },
      good,
    ]
    expect(() => fromRows(rows)).not.toThrow()
    expect(fromRows(rows)).toEqual([expense])
  })

  test('R6 保存与读取：旧版不补零的日期被规范化', () => {
    expect(normalizeDay('2026-1-5')).toBe('2026-01-05')
    expect(normalizeDay('2026-12-10')).toBe('2026-12-10')
    expect(fromRow({ ...toRow(expense), expense_date: '2026-1-5' })?.day).toBe('2026-01-05')
  })

  test('R6 保存与读取：toExpense 同时接受分类对象和分类名', () => {
    expect(toExpense({ ...expense, category: '餐饮' })).toEqual(expense)
    expect(toExpense({ ...expense, category: { name: '餐饮', color: 'whatever' } })).toEqual(expense)
    expect(toExpense(undefined)).toBeNull()
  })

  test('R6 保存与读取：旧 localStorage 的非 JSON 或非数组数据返回空列表', () => {
    expect(parseStoredExpenses(null)).toEqual([])
    expect(parseStoredExpenses(undefined)).toEqual([])
    expect(parseStoredExpenses('{not json')).toEqual([])
    expect(parseStoredExpenses('')).toEqual([])
    expect(parseStoredExpenses('{"a":1}')).toEqual([])
    expect(parseStoredExpenses('"text"')).toEqual([])
  })

  test('R6 保存与读取：旧 localStorage 数据只保留合法记录并规范日期', () => {
    const saved = JSON.stringify([
      { id: 'a', day: '2026-1-5', cents: 450, category: { name: '餐饮', color: 'clay' }, note: '' },
      { id: 'b', day: '2026-01-05', cents: -1, category: { name: '餐饮' }, note: '' },
      { id: 'c', day: '2026-01-05', cents: 1800, category: { name: '不存在' }, note: '' },
      42,
    ])
    expect(parseStoredExpenses(saved)).toEqual([make('a', '2026-01-05', 450, food, '')])
  })

  test('R6 保存与读取：旧账本同时有普通记录和长备注时，两笔都完整保留', () => {
    const withLongNote = make('7a1c2d3e-0000-4000-8000-000000000002', '2026-12-10', 1800, transport, '旧备注'.repeat(200))
    const migrated = parseStoredExpenses(JSON.stringify([expense, withLongNote]))
    expect(fromRows(migrated.map(toRow))).toEqual([expense, withLongNote])
  })
})

describe('R8 导出 CSV', () => {
  test('R8 导出：表头、按日期排序、金额保留两位小数', () => {
    const list = [make('b', '2026-12-02', 1800, transport, '地铁'), make('a', '2026-12-01', 450, food, '早饭')]
    expect(toCsv(list).split('\n').slice(0, 3)).toEqual([
      '日期,分类,金额,备注',
      '2026-12-01,餐饮,4.50,早饭',
      '2026-12-02,交通,18.00,地铁',
    ])
  })

  test('R8 导出：合计用整数分相加，0.10 + 0.20 = 0.30', () => {
    const list = [make('a', '2026-12-01', 10), make('b', '2026-12-01', 20)]
    expect(toCsv(list).split('\n').at(-1)).toBe('合计,,0.30,')
  })

  test('R8 导出：金额上限也能精确导出', () => {
    expect(toCsv([make('a', '2026-12-01', 99_999_999_999)]).split('\n')[1]).toBe('2026-12-01,餐饮,999999999.99,')
  })

  test('R8 导出：备注里的逗号、引号和换行不会打乱列', () => {
    const line = toCsv([make('a', '2026-12-01', 100, food, '咖啡, "大杯"\n续杯')]).split('\n').slice(1, -1).join('\n')
    expect(line).toBe('2026-12-01,餐饮,1.00,"咖啡, ""大杯""\n续杯"')
  })

  test('R8 导出：以 = + - @ 开头的备注不会被当成公式', () => {
    const rows = ['=1+1', '+86', '-5', '@sum'].map((note) => toCsv([make('a', '2026-12-01', 100, food, note)]).split('\n')[1])
    expect(rows.map((row) => row.split(',').at(-1))).toEqual(["'=1+1", "'+86", "'-5", "'@sum"])
  })

  test('R8 导出：没有消费时只有表头和 0.00 合计', () => {
    expect(toCsv([])).toBe('日期,分类,金额,备注\n合计,,0.00,')
  })

  test('R8 导出：不修改传入的数组', () => {
    const list = [make('b', '2026-12-02', 1), make('a', '2026-12-01', 2)]
    const copy = [...list]
    toCsv(list)
    expect(list).toEqual(copy)
  })
})
