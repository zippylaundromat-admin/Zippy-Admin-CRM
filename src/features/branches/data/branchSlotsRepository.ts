import { getSupabaseClient } from '@/lib/supabase/client'

export type BranchSlotKind = 'pickup' | 'delivery' | 'counter_drop_off' | 'counter_collection'
export interface BranchSlot {
  id: string
  branch_id: string
  fulfillment_type: BranchSlotKind
  starts_at: string
  ends_at: string
  capacity: number
  is_express: boolean
  is_active: boolean
}

export interface BranchSlotRule {
  id: string
  fulfillment_type: BranchSlotKind
  start: string
  end: string
  capacity: number
  is_express: boolean
  is_active: boolean
}

export async function readBranchSlotRules(branchId: string): Promise<BranchSlotRule[]> {
  const { data, error } = await getSupabaseClient().rpc('admin_branch_slot_rules', { p_branch: branchId })
  if (error) throw error
  return Array.isArray(data) ? data as BranchSlotRule[] : []
}

export async function manageBranchSlotRule(request: Record<string, string | number | boolean>) {
  const { error } = await getSupabaseClient().rpc('admin_branch_slot_rule_manage', { p_request: request })
  if (error) {
    const messages: Record<string, string> = {
      slot_overlap: 'This daily time overlaps another enabled slot for the same service and speed.',
      invalid_slot: 'Choose a valid IST time, later end time, and capacity from 1 to 500.',
      permission_denied: 'Your Admin role cannot manage this branch’s slots.',
    }
    throw new Error(messages[error.message] ?? error.message)
  }
}

export async function readBranchSlots(branchId: string, date: string): Promise<BranchSlot[]> {
  const { data, error } = await getSupabaseClient().rpc('admin_branch_slot_list', {
    p_branch: branchId, p_day: date,
  })
  if (error) throw error
  return Array.isArray(data) ? data as BranchSlot[] : []
}

export async function manageBranchSlot(request: Record<string, string | number | boolean>) {
  const { error } = await getSupabaseClient().rpc('admin_branch_slot_manage', { p_request: request })
  if (error) {
    const messages: Record<string, string> = {
      booked_slot_locked: 'This slot has a linked booking and cannot be edited or deleted.',
      past_slot_locked: 'Past slots cannot be changed.',
      slot_overlap: 'This time overlaps another active slot for the same service.',
      invalid_slot: 'Choose a future IST time, a later end time, and a capacity from 1 to 500.',
      permission_denied: 'Your Admin role cannot manage this branch’s slots.',
    }
    throw new Error(messages[error.message] ?? error.message)
  }
}
