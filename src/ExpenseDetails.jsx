import Sheet from './Sheet.jsx'
import { formatMoney } from './format.js'

export default function ExpenseDetails({ expense, onDismiss, onDelete, storageError, pending }) {
  return (
    <Sheet title="消费详情" onDismiss={onDismiss} error={storageError}>
      <div className="expense-details">
        <div className="detail-amount">{formatMoney(expense.cents)}</div>
        <div className="detail-category"><i className={'category-color ' + expense.category.color} />{expense.category.name}</div>
        {expense.note && <p className="detail-note">{expense.note}</p>}
        <button type="button" className="delete-button" disabled={pending} onClick={() => onDelete(expense)}>{pending ? '正在删除…' : '删除消费'}</button>
      </div>
    </Sheet>
  )
}
