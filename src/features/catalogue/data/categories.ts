import type { CatalogueItem } from '@/types/admin'

const defaultCategories = ['Laundry', 'Dry cleaning', 'Ironing', 'Premium care']

/** Keep the standard choices and reuse categories already saved on products. */
export function catalogueCategories(items: Pick<CatalogueItem, 'category'>[], includeDefaults = true): string[] {
  const categories = new Map<string, string>()
  for (const category of [...(includeDefaults ? defaultCategories : []), ...items.map(item => item.category)]) {
    const name = category.trim().replace(/\s+/g, ' ')
    if (name && !categories.has(name.toLowerCase())) categories.set(name.toLowerCase(), name)
  }
  return [...categories.values()]
}
