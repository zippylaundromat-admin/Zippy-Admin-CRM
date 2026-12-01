import { dayKey } from '@/utils/date'
export function inPeriod(at: string, from: string, to: string) { if (!at) return false; const day = at.length === 10 ? at : dayKey(new Date(at)); return day >= from && day <= to }
export function matchesSearch(query: string, ...values: string[]) { return values.join(' ').toLowerCase().includes(query.trim().toLowerCase()) }
