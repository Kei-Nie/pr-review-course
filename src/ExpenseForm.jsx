import { useRef, useState } from 'react'
import Sheet from './Sheet.jsx'
import { categories, maxNoteLength, parseAmount } from './ledger.js'

export default function ExpenseForm({ onSave, onDismiss, storageError, pending }) {
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState(categories.at(-1))
  const [note, setNote] = useState('')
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
    <Sheet title="记一笔" onDismiss={onDismiss} initialFocusRef={amountRef} error={storageError}>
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
        <button className="primary-button" type="submit" disabled={pending}>{pending ? '正在保存…' : '保存消费'}</button>
      </form>
    </Sheet>
  )
}
