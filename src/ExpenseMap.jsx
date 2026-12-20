import { categories } from './ledger.js'
import { formatMoney } from './format.js'

// 当天的消费圆点；没有消费时显示 emptyMessage
export default function ExpenseMap({ dailyExpenses, emptyMessage, onOpen }) {
  return (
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
                  onClick={(event) => onOpen(event, expense)}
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
  )
}
