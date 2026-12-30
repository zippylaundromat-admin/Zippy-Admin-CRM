import { getSupabaseClient } from '@/lib/supabase/client'
import type { CatalogueItem } from '@/types/admin'
import { getProductImage, productImageLimit, type AdminCatalogueItem, type ProductImage } from './productImage'

export interface ServiceItem extends AdminCatalogueItem { updatedAt: string; imagePath: string | null }
export interface ServicePermissions { canView: boolean; canManage: boolean; canUpload: boolean }
interface ServiceRow {
  id: string; code: string; name: string; category: string; description: string
  billing_unit: CatalogueItem['unit']; unit_price_paise: number; minimum_quantity: number
  turnaround_minutes: number; is_active: boolean; image_path: string | null; updated_at: string
}
export const getServicesClient = getSupabaseClient

export function serviceImageUrl(path: string) {
  return getServicesClient().storage.from('public-assets').getPublicUrl(path).data.publicUrl
}

export async function loadServices(): Promise<{ items: ServiceItem[]; permissions: ServicePermissions; signedIn: boolean }> {
  const supabase = getServicesClient()
  const { data: session, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  const signedIn = !!session.session
  if (signedIn) {
    const { error } = await supabase.auth.getUser()
    if (error) throw error
  }
  const [{ data, error }, permissionResult] = await Promise.all([
    supabase.from('services').select('id,code,name,category,description,billing_unit,unit_price_paise,minimum_quantity,turnaround_minutes,is_active,image_path,updated_at').order('name'),
    supabase.rpc('service_permissions'),
  ])
  if (error) throw error
  if (permissionResult.error) throw permissionResult.error
  if (permissionResult.data?.schema_version !== '20261207120000') throw new Error('The required Services migration is not installed on this backend.')
  const permissions: ServicePermissions = {
    canView: signedIn && permissionResult.data?.can_view === true,
    canManage: signedIn && permissionResult.data?.can_manage === true,
    canUpload: signedIn && permissionResult.data?.can_upload === true,
  }
  const items = (data as ServiceRow[]).map(row => ({
    id: row.id, code: row.code, name: row.name, category: row.category,
    description: row.description, unit: row.billing_unit, rate: Number(row.unit_price_paise) / 100,
    minimum: Number(row.minimum_quantity), turnaround: row.turnaround_minutes / 60,
    status: row.is_active ? 'Active' as const : 'Inactive' as const,
    updatedAt: row.updated_at, imagePath: row.image_path,
  }))
  return { items, permissions, signedIn }
}

async function requireSession() {
  const { data, error } = await getServicesClient().auth.getUser()
  if (error || !data.user) throw new Error('An existing authorized Supabase staff session is required to save services.')
  return data.user.id
}

function compressedBlob(image: ProductImage): Blob {
  const type = image.dataUrl.match(/^data:(image\/webp);base64,/)?.[1]
  if (!type || image.width < 1 || image.height < 1 || image.width > 800 || image.height > 800) {
    throw new Error('Choose an image using the automatic image compressor before saving.')
  }
  const bytes = Uint8Array.from(atob(image.dataUrl.slice(image.dataUrl.indexOf(',') + 1)), character => character.charCodeAt(0))
  if (!bytes.byteLength || bytes.byteLength > productImageLimit) throw new Error('The compressed image must be at most 300 KB.')
  return new Blob([bytes], { type })
}

export async function saveService(item: AdminCatalogueItem, initial: ServiceItem | undefined, canUpload: boolean) {
  const actorId = await requireSession()
  const supabase = getServicesClient()
  const image = getProductImage(item)
  let imagePath = initial?.imagePath ?? null
  // Persisted images have imagePath; selected previews have an image data URL.
  if (!image && initial?.imagePath && (item as Partial<ServiceItem>).imagePath === null) imagePath = null
  let uploadedPath: string | undefined
  if (image) {
    if (!canUpload) throw new Error('Uploading service images requires content management permission.')
    const blob = compressedBlob(image)
    uploadedPath = `services/${item.id}/${crypto.randomUUID()}.webp`
    const { error } = await supabase.storage.from('public-assets').upload(uploadedPath, blob, {
      contentType: blob.type, upsert: false, cacheControl: '31536000',
    })
    if (error) throw error
    imagePath = uploadedPath
  }
  const value = {
    code: item.code, name: item.name, category: item.category, description: item.description,
    billing_unit: item.unit, unit_price_paise: Math.round(item.rate * 100),
    minimum_quantity: item.minimum, turnaround_minutes: Math.round(item.turnaround * 60),
    is_active: item.status === 'Active', image_path: imagePath,
  }
  try {
    if (await requireSession() !== actorId) throw new Error('The signed-in staff member changed. Refresh before saving.')
    const result = initial
      ? await supabase.from('services').update(value).eq('id', item.id).eq('updated_at', initial.updatedAt).select('id').maybeSingle()
      : await supabase.from('services').insert({ ...value, id: item.id }).select('id').single()
    if (result.error) throw result.error
    if (!result.data) throw new Error('This service changed or is no longer editable. Refresh the list before saving again.')
  } catch (error) {
    // This unique path belongs only to the failed save; never delete a prior image.
    if (uploadedPath) {
      // A network failure can hide a committed save. Confirm that the image is
      // unreferenced before cleanup; retain it when the outcome is uncertain.
      const reference = await supabase.from('services').select('id').eq('image_path', uploadedPath).limit(1)
      if (!reference.error && reference.data.length === 0) {
        const { error: cleanupError } = await supabase.storage.from('public-assets').remove([uploadedPath])
        if (cleanupError) throw new Error(`${error instanceof Error ? error.message : 'Service save failed.'} The unused uploaded image could not be removed.`)
      }
    }
    throw error
  }
  // Previous published images are retained: no shared or historical asset is deleted.
}

export async function deleteService(item: ServiceItem, canViewAllServices: boolean, canRemoveImage: boolean): Promise<string | null> {
  await requireSession()
  if (item.status === 'Active') throw new Error('Deactivate this service before deleting it.')
  const supabase = getServicesClient()
  const { data, error } = await supabase.from('services').delete()
    .eq('id', item.id).eq('updated_at', item.updatedAt).select('id').maybeSingle()
  if (error?.code === '23503') throw new Error('This service is referenced by existing records. Keep it inactive to preserve history.')
  if (error) throw error
  if (!data) throw new Error('This service changed or is no longer editable. Refresh before deleting it.')

  const imagePath = item.imagePath
  if (!imagePath) return null
  if (!canViewAllServices) return 'Service deleted, but its image was kept because references could not be checked.'
  if (!canRemoveImage) return 'Service deleted, but its image was kept because image cleanup permission is unavailable.'
  try {
    const { data: references, error: referenceError } = await supabase.from('services')
      .select('id').eq('image_path', imagePath).limit(1)
    if (referenceError) return 'Service deleted, but its image was kept because references could not be checked.'
    if ((references?.length ?? 0) > 0) return null

    const { error: storageError } = await supabase.storage.from('public-assets').remove([imagePath])
    if (storageError) return 'Service deleted, but its unreferenced image could not be removed from Supabase Storage.'
    return null
  } catch {
    return 'Service deleted, but its unreferenced image could not be removed from Supabase Storage.'
  }
}
