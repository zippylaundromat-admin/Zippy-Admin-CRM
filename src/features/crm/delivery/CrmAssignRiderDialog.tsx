import { CrmSkeleton } from '@/features/crm/components/CrmPrimitives'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { dayKey, shiftDay } from '@/utils/date'
import { getSupabaseClient } from '@/lib/supabase/client'
import { Dialog } from '../components/CrmDialog'
import { useCrmAccess } from '../access/CrmAccessContext'
import { useCrmRiders, type DeliveryAssignmentMode } from './CrmRiderProvider'
import '../branch/branch-workflows.css'

function istTime(value: Date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(value)
}

function slotStart(value: string) {
  const startsAt = new Date(value)
  const rounded = new Date(Math.ceil(startsAt.getTime() / 60_000) * 60_000)
  return { date: dayKey(rounded), time: istTime(rounded) }
}

function nextValidSlot(now = Date.now()) {
  const nextMinute = new Date(Math.ceil((now + 60_000) / 60_000) * 60_000)
  let date = dayKey(nextMinute)
  let time = istTime(nextMinute)
  if (time < '09:00') time = '09:00'
  if (time >= '20:00') {
    date = shiftDay(date, 1)
    time = '09:00'
  }
  return { date, time }
}

function initialSlot(preferredDate?: string, preferredTime?: string) {
  const fallback = nextValidSlot()
  if (!preferredDate || !preferredTime || !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate) ||
      !/^\d{2}:\d{2}$/.test(preferredTime)) return fallback
  const appointment = new Date(`${preferredDate}T${preferredTime}:00+05:30`)
  return Number.isFinite(appointment.getTime()) && appointment.getTime() > Date.now()
    ? { date: preferredDate, time: preferredTime }
    : fallback
}

export function CrmAssignRiderDialog({ order, task, onClose, onAssigned }: { order: AdminOrder; task?: DeliveryTask; onClose: () => void; onAssigned?: () => void }) {
  const admin = useAdmin(), access = useCrmAccess(), riders = useCrmRiders(), requested = riders.requestedSlot(order.id)
  const preferredDate = task?.date ?? requested?.date
  const preferredTime = task ? riders.routes[task.id]?.time : requested?.time
  const [slot, setSlot] = useState(() => initialSlot(preferredDate, preferredTime))
  const [clock, setClock] = useState(() => Date.now())
  const [bookingSlots, setBookingSlots] = useState<{ startsAt: string; endsAt: string }[]>([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [slotsError, setSlotsError] = useState('')
  const [timePickerOpen, setTimePickerOpen] = useState(false)
  const [timePickerStep, setTimePickerStep] = useState<'hour' | 'minute'>('hour')
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const { date, time } = slot
  const earliest = nextValidSlot(clock)
  const firstBookingSlot = bookingSlots[0]
  const firstBookingStart = firstBookingSlot ? slotStart(firstBookingSlot.startsAt) : null
  const minDate = firstBookingStart?.date ?? earliest.date
  const minTime = date === minDate ? firstBookingStart?.time ?? earliest.time : '00:00'
  const appointmentTime = new Date(`${date}T${time}:00+05:30`).getTime()
  const hour24 = Number(time.slice(0, 2)) || 0
  const minute = time.slice(3, 5) || '00'
  const displayHour = String(hour24 % 12 || 12).padStart(2, '0')
  const period = hour24 >= 12 ? 'PM' : 'AM'
  const displayTime = `${displayHour}:${minute} ${period}`
  const handAngle = timePickerStep === 'hour' ? (Number(displayHour) % 12) * 30 : Number(minute) * 6
  const dialValues = timePickerStep === 'hour'
    ? Array.from({ length: 12 }, (_, index) => index + 1)
    : Array.from({ length: 12 }, (_, index) => index * 5)
  function chooseClockValue(value: number) {
    if (timePickerStep === 'hour') {
      const hour = value % 12 + (period === 'PM' ? 12 : 0)
      setSlot(current => ({ ...current, time: `${String(hour).padStart(2, '0')}:${minute}` }))
      setTimePickerStep('minute')
    } else {
      const hour = Number(displayHour) % 12 + (period === 'PM' ? 12 : 0)
      setSlot(current => ({ ...current, time: `${String(hour).padStart(2, '0')}:${String(value).padStart(2, '0')}` }))
      setTimePickerOpen(false)
    }
    setError('')
  }
  function choosePeriod(nextPeriod: 'AM' | 'PM') {
    const hour = Number(displayHour) % 12 + (nextPeriod === 'PM' ? 12 : 0)
    setSlot(current => ({ ...current, time: `${String(hour).padStart(2, '0')}:${minute}` }))
  }
  const matchingBookingSlot = appointmentTime > Date.now() && bookingSlots.some(bookingSlot => {
    const startsAt = new Date(bookingSlot.startsAt).getTime()
    const endsAt = new Date(bookingSlot.endsAt).getTime()
    return appointmentTime >= startsAt && appointmentTime < endsAt
  })
  useEffect(() => {
    if (date < minDate) {
      setSlot(earliest)
    } else if (date === minDate && time < minTime) {
      setSlot(current => ({ ...current, time: minTime }))
    }
  }, [date, earliest.date, earliest.time, minDate, minTime, time])
  const [mode, setMode] = useState<DeliveryAssignmentMode>(task ? task.kind === 'Pickup' ? 'Pickup' : 'Drop' : order.status === 'Pending' ? 'Pickup' : 'Drop')
  useEffect(() => {
    let current = true
    setSlotsLoading(true)
    setSlotsError('')
    const fulfillmentType = mode === 'Drop' ? 'delivery' : 'pickup'
    void Promise.resolve(getSupabaseClient().from('branch_booking_slots')
      .select('starts_at,ends_at')
      .eq('branch_id', order.branchId)
      .eq('fulfillment_type', fulfillmentType)
      .eq('is_active', true)
      .gt('cutoff_at', new Date().toISOString())
      .gt('starts_at', new Date().toISOString())
      .order('starts_at', { ascending: true }))
      .then(({ data, error: queryError }) => {
        if (!current) return
        if (queryError) {
          setSlotsError('Could not load branch appointment slots. Refresh and try again.')
          setBookingSlots([])
        } else {
          setBookingSlots((data ?? []).map(row => ({ startsAt: row.starts_at, endsAt: row.ends_at })))
        }
      })
      .finally(() => { if (current) setSlotsLoading(false) })
    return () => { current = false }
  }, [mode, order.branchId])
  useEffect(() => {
    const firstSlot = bookingSlots[0]
    if (!firstSlot || matchingBookingSlot) return
    setSlot(slotStart(firstSlot.startsAt))
  }, [bookingSlots])
  const routeHelpId = useId()
  const routeError = mode === 'Pickup'
    ? order.status !== 'Pending' ? 'Pickup can be assigned while the order is pending.' : ''
    : mode === 'Drop'
      ? order.status !== 'Ready' && !(task && order.status === 'Pending')
        ? 'Drop can be assigned only when the order is Ready for delivery.' : ''
      : order.mode !== 'Pickup & delivery' || order.status !== 'Pending'
        ? 'Both routes can be reserved together while this doorstep order is Pending; delivery unlocks at Ready.' : ''
  const [riderId, setRiderId] = useState(task?.agentId ?? ''), [notes, setNotes] = useState(task?.notes ?? ''), [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [capacityWarning, setCapacityWarning] = useState<{ name: string; count: number } | null>(null)
  const savingRef = useRef(false)
  const attempt = useRef({ key: '', id: '' })
  const options = admin.state.agents.filter(agent => agent.branchId === order.branchId).map(agent => {
    const activeOrderIds = new Set(admin.state.deliveries
      .filter(route => route.agentId === agent.id && route.orderId !== order.id && route.id !== task?.id && ['Scheduled', 'On route'].includes(route.status))
      .map(route => route.orderId))
    const active = activeOrderIds.size
    const reason = agent.status === 'Off duty' ? 'Off duty' : ''
    return { ...agent, active, reason }
  })
  const selected = options.find(agent => agent.id === riderId), canAssign = access.can('delivery', 'manage', order.branchId) && access.canBranch(order.branchId)
  async function saveAssignment(forceCapacity = false) {
    if (savingRef.current) return
    if (routeError) { setError(routeError); return }
    if (slotsLoading) { setError('Loading available branch appointments. Please wait.'); return }
    if (slotsError) { setError(slotsError); return }
    if (!matchingBookingSlot) { setError(`Choose a time inside an available ${mode === 'Drop' ? 'delivery' : 'pickup'} slot.`); return }
    if (!canAssign || !selected || selected.reason) { setError(selected?.reason || 'Choose an available branch rider.'); return }
    if (selected.active > 0 && !forceCapacity) {
      setCapacityWarning({ name: selected.name, count: selected.active })
      return
    }
    const latestSlot = nextValidSlot()
    const selectedAppointment = appointmentTime
    const selectionStillFuture = Number.isFinite(selectedAppointment) &&
      selectedAppointment > Date.now() &&
      (date > latestSlot.date || (date === latestSlot.date && time >= latestSlot.time))
    const effectiveSlot = selectionStillFuture ? { date, time } : latestSlot
    if (effectiveSlot.date !== date || effectiveSlot.time !== time) setSlot(effectiveSlot)
    const key = JSON.stringify([order.backendId, task?.id, mode, selected.id, effectiveSlot.date, effectiveSlot.time, notes.trim()])
    if (attempt.current.key !== key) attempt.current = { key, id: crypto.randomUUID() }
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      await riders.assignRoute({ order, ...(task ? { task } : {}), mode, agentId: selected.id,
        date: effectiveSlot.date, time: effectiveSlot.time, notes, requestId: attempt.current.id })
      onAssigned?.()
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to save this rider assignment.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }
  function submit(event: FormEvent) { event.preventDefault(); void saveAssignment() }
  return <>
  <Dialog title={task ? 'Reassign rider' : 'Assign rider'} className="crm-branch-popup" onClose={() => { if (!savingRef.current) onClose() }}><form className="crm-form" onSubmit={submit}><p className="crm-branch-note">{order.id} · {order.snapshot.customer}</p>
    <label>Assignment mode<select required value={mode} disabled={!!task} aria-describedby={routeError ? routeHelpId : undefined} onChange={event => { setMode(event.target.value as DeliveryAssignmentMode); setBookingSlots([]); setSlotsLoading(true); setError('') }}><option value="Pickup">Pickup</option><option value="Drop">Drop</option><option value="Both">Both · same rider</option></select></label>
    {routeError && <p id={routeHelpId} className="crm-branch-notice" role="status">{routeError}</p>}
    <div className="crm-branch-grid">
      <label>Route date<input type="date" required min={minDate} value={date} onChange={event => { const nextDate = event.target.value; const nextSlot = bookingSlots.find(item => dayKey(new Date(item.startsAt)) === nextDate); setSlot(nextSlot ? slotStart(nextSlot.startsAt) : current => ({ ...current, date: nextDate })); setError('') }} /></label>
      <label>Time · IST<div className="crm-time-picker">
        <input type="text" readOnly required aria-haspopup="dialog" aria-expanded={timePickerOpen} value={displayTime} onClick={() => { setTimePickerStep('hour'); setTimePickerOpen(open => !open) }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setTimePickerStep('hour'); setTimePickerOpen(open => !open) } }} />
        {timePickerOpen && <div className="crm-time-popover" role="dialog" aria-label="Choose appointment time">
          <div className="crm-time-readout"><button type="button" aria-pressed={timePickerStep === 'hour'} onClick={() => setTimePickerStep('hour')}>{displayHour}</button><span>:</span><button type="button" aria-pressed={timePickerStep === 'minute'} onClick={() => setTimePickerStep('minute')}>{minute}</button><div className="crm-time-period"><button type="button" aria-pressed={period === 'AM'} onClick={() => choosePeriod('AM')}>AM</button><button type="button" aria-pressed={period === 'PM'} onClick={() => choosePeriod('PM')}>PM</button></div></div>
          <div className="crm-clock-face" aria-label={timePickerStep === 'hour' ? 'Choose hour' : 'Choose minute'}><span className="crm-clock-hand" style={{ transform: `translateX(-50%) rotate(${handAngle}deg)` }} aria-hidden="true" />{dialValues.map((value, index) => { const angle = index * 30 * Math.PI / 180; const radius = 78; const label = String(value).padStart(2, '0'); const selected = timePickerStep === 'hour' ? Number(displayHour) === value : Number(minute) === value; return <button key={value} type="button" className={selected ? 'is-selected' : ''} style={{ left: `calc(50% + ${Math.sin(angle) * radius}px)`, top: `calc(50% - ${Math.cos(angle) * radius}px)` }} aria-label={timePickerStep === 'hour' ? `${value} o'clock` : `${value} minutes`} aria-pressed={selected} onClick={() => chooseClockValue(value)}>{label}</button> })}<span className="crm-clock-center" aria-hidden="true" /></div>
          <button type="button" className="crm-button crm-button-light crm-time-done" onClick={() => setTimePickerOpen(false)}>Done</button>
        </div>}
      </div></label>
    </div>
    {slotsLoading && <CrmSkeleton variant="list" rows={2} />}
    {slotsError && <p className="crm-error" role="alert">{slotsError}</p>}
    {!slotsLoading && !slotsError && bookingSlots.length === 0 && <p className="crm-branch-notice" role="status">No future {mode === 'Drop' ? 'delivery' : 'pickup'} appointments are available for this branch.</p>}
    {!slotsLoading && !slotsError && bookingSlots.length > 0 && !matchingBookingSlot && <p className="crm-branch-notice" role="status">Choose a time within an available branch slot.</p>}
    <label>Branch rider<select required value={riderId} onChange={event => { setRiderId(event.target.value); setError(''); setCapacityWarning(null) }}><option value="">Choose rider</option>{options.map(agent => <option key={agent.id} value={agent.id} disabled={!!agent.reason}>{agent.name} · {agent.reason || `${agent.active} active order${agent.active === 1 ? '' : 's'}`}</option>)}</select></label>
    {options.some(agent => agent.reason) && <details><summary>Unavailable riders</summary><ul className="crm-branch-audit">{options.filter(agent => agent.reason).map(agent => <li key={agent.id}>{agent.name}<small>{agent.reason}</small></li>)}</ul></details>}{selected?.reason && <p className="crm-branch-notice">{selected.reason}</p>}<label>Instructions<textarea maxLength={500} value={notes} onChange={event => setNotes(event.target.value)} /></label>{(error || riders.deliveryError) && <p className="crm-error" role="alert">{error || riders.deliveryError}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={saving || slotsLoading || !!slotsError || !bookingSlots.length || !matchingBookingSlot || !canAssign || !!routeError || !selected || !!selected.reason}>{saving ? 'Saving…' : task ? 'Save assignment' : 'Assign rider'}</button></div>
  </form></Dialog>
  {capacityWarning && <Dialog title="Rider already has active orders" className="crm-branch-popup" onClose={() => setCapacityWarning(null)}><div className="crm-form"><p className="crm-branch-notice">{capacityWarning.name} currently has {capacityWarning.count} active order{capacityWarning.count === 1 ? '' : 's'}. Continue to assign this route?</p><div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={() => setCapacityWarning(null)}>Cancel</button><button type="button" className="crm-button crm-button-blue" onClick={() => { setCapacityWarning(null); void saveAssignment(true) }}>Continue</button></div></div></Dialog>}
  </>
}
