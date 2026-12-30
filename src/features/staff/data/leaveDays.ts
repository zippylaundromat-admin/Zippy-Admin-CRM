export interface LeaveHolidayDate {
  branch_id: string | null
  holiday_date: string
}

export function leaveDaysExcludingHolidays(
  startsOn: string,
  endsOn: string,
  requestedDays: number,
  branchId: string,
  holidays: LeaveHolidayDate[],
  clipStart = startsOn,
  clipEnd = endsOn,
): number {
  const start = startsOn > clipStart ? startsOn : clipStart
  const end = endsOn < clipEnd ? endsOn : clipEnd
  if (start > end) return 0
  const applicable = new Set(holidays
    .filter(row => row.branch_id === null || row.branch_id === branchId)
    .map(row => row.holiday_date))
  const first = Date.parse(`${start}T00:00:00Z`)
  const last = Date.parse(`${end}T00:00:00Z`)
  if (!Number.isFinite(first) || !Number.isFinite(last)) return 0
  if (startsOn === endsOn && Number(requestedDays) === 0.5) return applicable.has(start) ? 0 : 0.5
  let days = Math.round((last - first) / 86400000) + 1
  for (const date of applicable) if (date >= start && date <= end) days -= 1
  return Math.max(0, days)
}
