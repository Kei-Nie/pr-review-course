import { useEffect, useRef, useState } from 'react'
import Account from './Account.jsx'
import Sheet from './Sheet.jsx'
import { deleteExpense as deleteStoredExpense, fetchExpenses, insertExpense, migrateLocalExpenses, updateExpense } from './expenseStore.js'
import { addExpense, categories, dateKey, expensesOn, maxNoteLength, parseAmount, removeExpense, replaceExpense, shiftDay, totalCents } from './ledger.js'
import { supabase } from './supabase.js'
import { useSession } from './useSession.js'
import './App.css'

const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })
const fullDateFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
const moneyFormat = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })

function formatMoney(cents) {
  return moneyFormat.format(cents / 100)
}

function ExpenseForm({ initial, onSave, onDismiss, storageError, pending }) {
  const [amount, setAmount] = useState(initial ? (initial.cents / 100).toFixed(2) : '')
  const [category, setCategory] = useState(() => categories.find((option) => option.code === initial?.category.code) ?? categories.at(-1))
  const [note, setNote] = useState(initial?.note ?? '')
  const [error, setError] = useState('')
  const amountRef = useRef(null)

  function handleSubmit(event) {
    event.preventDefault()
    if (pending) return
    const cents = parseAmount(amount)
    if (cents === null) {
      setError('请输入大于 0 的金额，最多 7 位整数和 2 位小数。')
      amountRef.current.focus()
      return
    }

    onSave({ cents, category, note: note.trim() })
  }

  return (
    <Sheet title={initial ? '修改消费' : '记一笔'} onDismiss={onDismiss} initialFocusRef={amountRef} error={storageError}>
      <form className="expense-form" noValidate onSubmit={handleSubmit}>
        <div>
          <label className="field-label" htmlFor="amount">金额</label>
          <div className="amount-field">
            <span aria-hidden="true">¥</span>
            <input
              id="amount"
              ref={amountRef}
              required
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'amount-error' : undefined}
              onChange={(event) => {
                setAmount(event.target.value)
                setError('')
              }}
            />
          </div>
          {error && <p className="field-error" id="amount-error" role="alert">{error}</p>}
        </div>
        <fieldset className="category-field">
          <legend className="field-label">分类</legend>
          <div className="category-options">
            {categories.map((option) => (
              <label className="category-option" key={option.name}>
                <input
                  type="radio"
                  name="category"
                  checked={category === option}
                  onChange={() => setCategory(option)}
                />
                <span><i className={'category-color ' + option.color} />{option.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="field-label" htmlFor="note">备注 <span className="optional">选填</span></label>
          <textarea id="note" rows="2" maxLength={maxNoteLength} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <button className="primary-button" type="submit" disabled={pending}>{pending ? '正在保存…' : initial ? '保存修改' : '保存消费'}</button>
      </form>
    </Sheet>
  )
}

function ExpenseDetails({ expense, onDismiss, onEdit, onDelete, storageError, pending }) {
  return (
    <Sheet title="消费详情" onDismiss={onDismiss} error={storageError}>
      <div className="expense-details">
        <div className="detail-amount">{formatMoney(expense.cents)}</div>
        <div className="detail-category"><i className={'category-color ' + expense.category.color} />{expense.category.name}</div>
        {expense.note && <p className="detail-note">{expense.note}</p>}
        <button type="button" className="secondary-button" disabled={pending} onClick={() => onEdit(expense)}>修改</button>
        <button type="button" className="delete-button" disabled={pending} onClick={() => onDelete(expense.id)}>{pending ? '正在删除…' : '删除消费'}</button>
      </div>
    </Sheet>
  )
}

export default function App() {
  const [today, setToday] = useState(() => new Date())
  const [chosenDay, setChosenDay] = useState(null)
  const selectedDay = chosenDay ?? today
  const [accountPanel, setAccountPanel] = useState(null)
  const session = useSession((nextSession) => {
    setAccountPanel((current) => {
      const sessionChanged = (current === 'account' && !nextSession) || (current === 'auth' && nextSession)
      return sessionChanged ? null : current
    })
  })
  const userId = session?.user.id ?? null
  const [ledger, setLedger] = useState({ userId: null, status: 'idle', expenses: [], error: '' })
  const [reloadCount, setReloadCount] = useState(0)
  const [sheet, setSheet] = useState(null)
  const [storageError, setStorageError] = useState('')
  const [pending, setPending] = useState(false)
  const addButton = useRef(null)
  const sheetTrigger = useRef(null)
  const newDot = useRef(null)
  const mutationCount = useRef(0)

  const ownLedger = userId !== null && ledger.userId === userId
  const expenses = ownLedger ? ledger.expenses : []
  const status = !supabase ? 'unconfigured' : session === undefined ? 'checking' : !userId ? 'signed-out' : ownLedger ? ledger.status : 'loading'
  const selectedKey = dateKey(selectedDay)
  const isToday = selectedKey === dateKey(today)
  const dailyExpenses = expensesOn(expenses, selectedKey)
  const total = totalCents(dailyExpenses)

  useEffect(() => {
    const syncToday = () => setToday(new Date())
    const untilMidnight = shiftDay(today, 1).getTime() - Date.now()
    const timer = window.setTimeout(syncToday, Math.max(0, untilMidnight))
    window.addEventListener('focus', syncToday)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', syncToday)
    }
  }, [today])

  // 登录后：先把这个浏览器里的旧记录搬上云端，再读取当前账号自己的消费
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const mutationsAtStart = mutationCount.current

    async function load() {
      let migrationError = ''
      try {
        await migrateLocalExpenses(userId)
      } catch {
        migrationError = '这个浏览器里的旧记录暂时没能搬到云端，下次打开时会再试。'
      }
      try {
        const loaded = await fetchExpenses(userId)
        if (cancelled || mutationCount.current !== mutationsAtStart) return
        setLedger({ userId, status: 'ready', expenses: loaded, error: migrationError })
      } catch {
        if (cancelled) return
        setLedger((previous) => previous.userId === userId && previous.status === 'ready'
          ? previous
          : { userId, status: 'error', expenses: [], error: '读取云端记录失败，请检查网络后重试。' })
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [userId, reloadCount])

  // 回到页面时重新读取，另一台设备上的新记录也会出现
  useEffect(() => {
    const reload = () => setReloadCount((count) => count + 1)
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [])

  useEffect(() => {
    if (sheet) return
    if (newDot.current !== null) {
      document.getElementById('expense-' + newDot.current)?.focus({ preventScroll: true })
      newDot.current = null
    } else {
      sheetTrigger.current?.focus({ preventScroll: true })
    }
    sheetTrigger.current = null
  }, [sheet])

  function showSheet(event, value) {
    sheetTrigger.current = event.currentTarget
    setStorageError('')
    setSheet(value)
  }

  function updateLedger(update) {
    mutationCount.current += 1
    setLedger((previous) => previous.userId === userId ? { ...previous, expenses: update(previous.expenses) } : previous)
  }

  async function saveExpense(values) {
    if (pending) return
    if (!userId) {
      setStorageError('登录已失效，请重新登录后再保存。')
      return
    }
    setPending(true)
    setStorageError('')
    try {
      const saved = await insertExpense(userId, { ...values, day: selectedKey, id: crypto.randomUUID() })
      updateLedger((previous) => addExpense(previous, saved))
      newDot.current = saved.id
      setSheet(null)
    } catch {
      setStorageError('保存到云端失败，请检查网络后重试。')
    } finally {
      setPending(false)
    }
  }

  async function editExpense(values) {
    if (pending || sheet?.type !== 'edit') return
    if (!userId) {
      setStorageError('登录已失效，请重新登录后再保存。')
      return
    }
    setPending(true)
    setStorageError('')
    try {
      const saved = await updateExpense(userId, { ...sheet.expense, ...values })
      updateLedger((previous) => replaceExpense(previous, saved))
      newDot.current = saved.id
      setSheet(null)
    } catch {
      setStorageError('保存修改失败，请检查网络后重试。')
    } finally {
      setPending(false)
    }
  }

  async function deleteExpense(id) {
    if (pending) return
    if (!userId) {
      setStorageError('登录已失效，请重新登录后再删除。')
      return
    }
    setPending(true)
    setStorageError('')
    try {
      await deleteStoredExpense(userId, id)
      updateLedger((previous) => removeExpense(previous, id))
      sheetTrigger.current = addButton.current
      setSheet(null)
    } catch {
      setStorageError('从云端删除失败，请检查网络后重试。')
    } finally {
      setPending(false)
    }
  }

  const emptyMessage = {
    unconfigured: '此环境尚未配置 Supabase，暂时无法保存消费记录。',
    checking: '正在确认登录状态…',
    'signed-out': '登录后，这里会显示你自己的消费记录',
    loading: '正在读取你的消费记录…',
    error: '暂时读不到你的消费记录',
  }[status] ?? (isToday ? '记下今天的第一笔消费' : '这一天还没有消费记录')

  const dismissSheet = () => setSheet(null)

  return (
    <div className="journal">
      <header className="brand">
        <div className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></div>
        <h1>Spendary</h1>
        <div className="brand-actions">
          <span>消费日记</span>
          <Account session={session} panel={accountPanel} onPanelChange={setAccountPanel} />
        </div>
      </header>

      <main className="journal-layout">
        <section className="daily-panel" aria-labelledby="selected-date">
          <nav className="date-nav" aria-label="按天浏览">
            <button type="button" className="icon-button" aria-label="前一天" onClick={() => setChosenDay(shiftDay(selectedDay, -1))}>
              <span className="chevron previous" aria-hidden="true" />
            </button>
            <div className="date-label">
              <h2 id="selected-date">{(selectedDay.getFullYear() === today.getFullYear() ? dateFormat : fullDateFormat).format(selectedDay)}</h2>
              {isToday ? <span>今天</span> : <button type="button" onClick={() => setChosenDay(null)}>回到今天</button>}
            </div>
            <button type="button" className="icon-button" aria-label="后一天" disabled={isToday} onClick={() => {
              const nextDay = shiftDay(selectedDay, 1)
              setChosenDay(dateKey(nextDay) === dateKey(today) ? null : nextDay)
            }}>
              <span className="chevron" aria-hidden="true" />
            </button>
          </nav>

          <div className="daily-summary" aria-live="polite" aria-atomic="true">
            <div>
              <div className="summary-label">{isToday ? '今日总额' : '当日总额'}</div>
              <div className="summary-amount">{formatMoney(total)}</div>
            </div>
            <span className="expense-count">{dailyExpenses.length} 笔</span>
          </div>

          {ownLedger && ledger.error && (
            <p className="sync-error field-error" role="alert">
              {ledger.error}
              {ledger.status === 'error' && <button type="button" onClick={() => setReloadCount((count) => count + 1)}>重试</button>}
            </p>
          )}

          <div className="add-area">
            {status === 'signed-out' || status === 'unconfigured' ? (
              <button type="button" className="primary-button add-button" onClick={() => setAccountPanel('auth')}>
                登录后记一笔
              </button>
            ) : (
              <button ref={addButton} type="button" className="primary-button add-button" disabled={status !== 'ready'} onClick={(event) => showSheet(event, { type: 'add' })}>
                <span aria-hidden="true">＋</span> 记一笔
              </button>
            )}
          </div>
        </section>

        <section className="map-panel" aria-labelledby="map-title">
          <div className="map-heading"><h2 id="map-title">消费地图</h2></div>
          <div className="map-paper">
            {dailyExpenses.length === 0 ? (
              <div className="empty-map">
                <div className="empty-illustration" aria-hidden="true">
                  <div className="paper-sheet"><i /><i /><i /></div>
                  <div className="paper-spark" />
                </div>
                <p>{emptyMessage}</p>
              </div>
            ) : (
              <ul className="dot-grid">
                {dailyExpenses.map((expense) => (
                  <li key={expense.id}>
                    <button
                      id={'expense-' + expense.id}
                      type="button"
                      className={'expense-dot ' + expense.category.color}
                      aria-label={expense.category.name + ' ' + formatMoney(expense.cents) + (expense.note ? ' ' + expense.note : '')}
                      onClick={(event) => showSheet(event, { type: 'details', expense })}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <ul className="map-legend" aria-label="分类图例">
            {categories.map(({ name, color }) => (
              <li key={name}><i className={'category-color ' + color} />{name}</li>
            ))}
          </ul>
        </section>
      </main>

      {sheet?.type === 'add' && <ExpenseForm onSave={saveExpense} onDismiss={dismissSheet} storageError={storageError} pending={pending} />}
      {sheet?.type === 'details' && <ExpenseDetails expense={sheet.expense} onDismiss={dismissSheet} onEdit={(expense) => { setStorageError(''); setSheet({ type: 'edit', expense }) }} onDelete={deleteExpense} storageError={storageError} pending={pending} />}
      {sheet?.type === 'edit' && <ExpenseForm initial={sheet.expense} onSave={editExpense} onDismiss={dismissSheet} storageError={storageError} pending={pending} />}
    </div>
  )
}
