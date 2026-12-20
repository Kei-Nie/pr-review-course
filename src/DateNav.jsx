import { dateKey, shiftDay } from './ledger.js'
import { formatDay } from './format.js'

// 前一天 / 后一天 / 回到今天。onChoose(null) 表示回到今天
export default function DateNav({ selectedDay, today, isToday, onChoose }) {
  return (
    <nav className="date-nav" aria-label="按天浏览">
      <button type="button" className="icon-button" aria-label="前一天" onClick={() => onChoose(shiftDay(selectedDay, -1))}>
        <span className="chevron previous" aria-hidden="true" />
      </button>
      <div className="date-label">
        <h2 id="selected-date">{formatDay(selectedDay, today)}</h2>
        {isToday ? <span>今天</span> : <button type="button" onClick={() => onChoose(null)}>回到今天</button>}
      </div>
      <button type="button" className="icon-button" aria-label="后一天" disabled={isToday} onClick={() => {
        const nextDay = shiftDay(selectedDay, 1)
        onChoose(dateKey(nextDay) === dateKey(today) ? null : nextDay)
      }}>
        <span className="chevron" aria-hidden="true" />
      </button>
    </nav>
  )
}
