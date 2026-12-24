// 界面上的日期和金额格式
const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })
const fullDateFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
const moneyFormat = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })

export function formatMoney(cents) {
  return moneyFormat.format(cents / 100)
}

// 今年的日期不写年份
export function formatDay(day, today) {
  return (day.getFullYear() === today.getFullYear() ? dateFormat : fullDateFormat).format(day)
}
