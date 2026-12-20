import { useEffect, useRef, useState } from 'react'
import Account from './Account.jsx'
import DateNav from './DateNav.jsx'
import ExpenseDetails from './ExpenseDetails.jsx'
import ExpenseForm from './ExpenseForm.jsx'
import ExpenseMap from './ExpenseMap.jsx'
import { deleteExpense as deleteStoredExpense, fetchExpenses, insertExpense, migrateLocalExpenses } from './expenseStore.js'
import { formatMoney } from './format.js'
import { addExpense, dateKey, expensesOn, removeExpense, shiftDay, totalCents } from './ledger.js'
import { supabase } from './supabase.js'
import { useSession } from './useSession.js'
import './App.css'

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
          <DateNav selectedDay={selectedDay} today={today} isToday={isToday} onChoose={setChosenDay} />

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

        <ExpenseMap dailyExpenses={dailyExpenses} emptyMessage={emptyMessage} onOpen={(event, expense) => showSheet(event, { type: 'details', expense })} />
      </main>

      {sheet?.type === 'add' && <ExpenseForm onSave={saveExpense} onDismiss={dismissSheet} storageError={storageError} pending={pending} />}
      {sheet?.type === 'details' && <ExpenseDetails expense={sheet.expense} onDismiss={dismissSheet} onDelete={deleteExpense} storageError={storageError} pending={pending} />}
    </div>
  )
}
