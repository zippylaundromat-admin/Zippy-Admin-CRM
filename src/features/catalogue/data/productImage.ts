import type { CatalogueItem } from '@/types/admin'

export interface ProductImage { dataUrl: string; name: string; size: number; width: number; height: number }
export type AdminCatalogueItem = CatalogueItem & { image?: ProductImage; imagePath?: string | null }
const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp']
export const productImageLimit = 300 * 1024
const targetImageSize = 150 * 1024
const maximumDimension = 800

export function getProductImage(item: CatalogueItem): ProductImage | undefined {
  const image = (item as AdminCatalogueItem).image
  return image && /^data:image\/(jpeg|png|webp);base64,/.test(image.dataUrl) ? image : undefined
}

export function getProductImageSource(item: CatalogueItem): string | undefined {
  const preview = getProductImage(item)
  if (preview) return preview.dataUrl
  const path = (item as AdminCatalogueItem).imagePath
  const url = import.meta.env.VITE_SUPABASE_URL
  return path && url ? `${url}/storage/v1/object/public/public-assets/${path.split('/').map(encodeURIComponent).join('/')}` : undefined
}

/** Compress the selected image to the WebP format required by the existing service-image policy. */
export async function readProductImage(file: File): Promise<ProductImage> {
  if (!acceptedTypes.includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.')
  if (file.size === 0) throw new Error('Choose a non-empty image.')
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const source = new Image()
      source.onload = () => source.naturalWidth > 0 && source.naturalHeight > 0 && source.naturalWidth * source.naturalHeight <= 25_000_000
        ? resolve(source)
        : reject(new Error('Choose an image with dimensions up to 25 megapixels.'))
      source.onerror = () => reject(new Error('This file could not be opened as an image. Choose another JPEG, PNG or WebP.'))
      source.src = objectUrl
    })
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image compression is unavailable in this browser.')
    const scale = Math.min(1, maximumDimension / Math.max(image.naturalWidth, image.naturalHeight))
    let width = Math.max(1, Math.round(image.naturalWidth * scale))
    let height = Math.max(1, Math.round(image.naturalHeight * scale))
    let compressed: { blob: Blob; width: number; height: number } | undefined
    const outputType = await new Promise<string>((resolve) => {
      canvas.width = 1
      canvas.height = 1
      canvas.toBlob(blob => resolve(blob?.type ?? ''), 'image/webp', 0.8)
    })
    if (outputType !== 'image/webp') throw new Error('This browser cannot prepare a WebP service image. Try a current browser or save without an image.')
    for (let attempt = 0; attempt < 6; attempt += 1) {
      canvas.width = width
      canvas.height = height
      context.drawImage(image, 0, 0, width, height)
      const encode = (quality: number) => new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => blob?.type === outputType && blob.size > 0
          ? resolve(blob)
          : reject(new Error('Image compression is unavailable in this browser.')), outputType, quality)
      })
      let blob = await encode(0.95)
      if (blob.size > targetImageSize) {
        let lower = 0.35, upper = 0.95
        blob = await encode(lower)
        if (blob.size <= targetImageSize) {
          for (let step = 0; step < 7; step += 1) {
            const quality = (lower + upper) / 2
            const candidate = await encode(quality)
            if (candidate.size <= targetImageSize) { lower = quality; blob = candidate }
            else upper = quality
          }
        }
      }
      if (blob.size <= productImageLimit) compressed = { blob, width, height }
      if (blob.size <= targetImageSize) break
      width = Math.max(1, Math.floor(width * 0.8))
      height = Math.max(1, Math.floor(height * 0.8))
    }
    if (!compressed) throw new Error('Unable to compress this image below 300 KB. Choose a simpler image.')
    const { blob, width: outputWidth, height: outputHeight } = compressed
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Unable to read the compressed image.'))
      reader.onerror = () => reject(new Error('Unable to read the compressed image.'))
      reader.onabort = () => reject(new Error('Image selection was cancelled.'))
      reader.readAsDataURL(blob)
    })
    return { dataUrl, name: `${file.name.replace(/\.[^.]+$/, '') || 'service'}.webp`, size: blob.size, width: outputWidth, height: outputHeight }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
