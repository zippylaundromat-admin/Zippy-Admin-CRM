const indiaDayFormatter = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Kolkata',
})
export function dayKey(date = new Date()) {
  const parts = indiaDayFormatter.formatToParts(date)
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? ''
  return `${value('year')}-${value('month')}-${value('day')}`
}
export function shiftDay(value: string, amount: number) {
  const date = new Date(`${value}T12:00:00+05:30`)
  date.setUTCDate(date.getUTCDate() + amount)
  return dayKey(date)
}
export function displayDate(value: string, short = false) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(short ? {} : { year: 'numeric' }),
    timeZone: 'Asia/Kolkata',
  }).format(new Date(value.length === 10 ? `${value}T12:00:00+05:30` : value))
}
export const money = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value)
export const makeId = (prefix: string) =>
  `${prefix}-${Array.from(crypto.getRandomValues(new Uint8Array(4)), (value) =>
    value.toString(16).padStart(2, '0'),
  )
    .join('')
    .toUpperCase()}`
