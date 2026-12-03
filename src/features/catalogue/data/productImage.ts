import type { CatalogueItem } from '@/types/admin'

export interface ProductImage { dataUrl: string; name: string; size: number; width: number; height: number }
export type AdminCatalogueItem = CatalogueItem & { image?: ProductImage }
const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp']
export const productImageLimit = 5 * 1024 * 1024

export function getProductImage(item: CatalogueItem): ProductImage | undefined {
  const image = (item as AdminCatalogueItem).image
  return image && /^data:image\/(jpeg|png|webp);base64,/.test(image.dataUrl) ? image : undefined
}

/** Images remain on the local catalogue record; no network or storage service is used. */
export async function readProductImage(file: File): Promise<ProductImage> {
  if (!acceptedTypes.includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.')
  if (file.size === 0 || file.size > productImageLimit) throw new Error('Choose a non-empty image up to 5 MB.')
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Unable to read this image.'))
    reader.onerror = () => reject(new Error('Unable to read this image. Try choosing it again.'))
    reader.onabort = () => reject(new Error('Image selection was cancelled.'))
    reader.readAsDataURL(file)
  })
  const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image()
    image.onload = () => image.naturalWidth > 0 && image.naturalHeight > 0 && image.naturalWidth * image.naturalHeight <= 25_000_000
      ? resolve({ width: image.naturalWidth, height: image.naturalHeight })
      : reject(new Error('Choose an image with dimensions below 25 megapixels.'))
    image.onerror = () => reject(new Error('This file could not be opened as an image. Choose another JPEG, PNG or WebP.'))
    image.src = dataUrl
  })
  return { dataUrl, name: file.name, size: file.size, ...dimensions }
}
