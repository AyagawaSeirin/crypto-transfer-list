export type Period = [string, string]

const two = (n: number) => String(n).padStart(2, '0')
export function dateKey(d: Date) {
  return [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-')
}

export function clockTime(time: number) {
  const d = new Date(time)
  return [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join(':')
}

export function formatTime(time: number) {
  return dateKey(new Date(time)) + ' ' + clockTime(time)
}

export function recent(days: number, now = new Date()): Period {
  const first = new Date(now)
  first.setDate(now.getDate() - days + 1)
  return [dateKey(first), dateKey(now)]
}

export function midnight(day: string) {
  return new Date(day + 'T00:00:00').getTime()
}

export function dayAfter(day: string) {
  const date = new Date(midnight(day))
  return date.setDate(date.getDate() + 1)
}

export function bounds(period: Period, now = Date.now()) {
  return { min: midnight(period[0]), max: Math.min(dayAfter(period[1]) - 1, now) }
}
