import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { CatalogueItem } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { makeId } from '@/utils/date'
import { Icon } from '@/components/ui/Icon'
import { getProductImage, readProductImage, type AdminCatalogueItem } from '../data/productImage'
import { catalogueCategories } from '../data/categories'
import './catalogue-image.css'
export function CatalogueForm({
  initial,
  onClose,
}: {
  initial: CatalogueItem | null
  onClose: () => void
}) {
  const admin = useAdmin()
  const [draft, setDraft] = useState<AdminCatalogueItem>(() =>
    initial
      ? { ...initial }
      : {
          id: makeId('SV'),
          code: '',
          name: '',
          category: 'Laundry',
          unit: 'kg',
          rate: 79,
          turnaround: 48,
          minimum: 1,
          description: '',
          status: 'Active',
        },
  )
  const [imageError, setImageError] = useState(''), [readingImage, setReadingImage] = useState(false), imageRequest = useRef(0), imageInputId = useId()
  const preview = getProductImage(draft)
  useEffect(() => () => { imageRequest.current += 1 }, [])
  const [manualCategory, setManualCategory] = useState(false)
  const categories = catalogueCategories(admin.state.catalogue)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  function update<K extends keyof CatalogueItem>(
    key: K,
    value: CatalogueItem[K],
  ) {
    setDraft((previous) => ({ ...previous, [key]: value }))
    setError('')
    setConfirming(false)
  }
  async function selectImage(file: File | undefined) {
    if (!file) return
    const request = ++imageRequest.current
    setReadingImage(true)
    setImageError('')
    setConfirming(false)
    try {
      const image = await readProductImage(file)
      if (request !== imageRequest.current) return
      setDraft(previous => ({ ...previous, image }))
    } catch (problem) {
      if (request === imageRequest.current) setImageError(problem instanceof Error ? problem.message : 'Unable to open this image.')
    } finally {
      if (request === imageRequest.current) setReadingImage(false)
    }
  }
  function removeImage() {
    imageRequest.current += 1
    setReadingImage(false)
    setImageError('')
    setConfirming(false)
    setDraft(previous => { const next = { ...previous }; delete next.image; return next })
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (readingImage) { setError('Wait for the product image preview before saving.'); return }
    if (
      initial?.status === 'Active' &&
      draft.status !== 'Active' &&
      !confirming
    ) {
      setConfirming(true)
      return
    }
    save()
  }
  function save() {
    const category = draft.category.trim().replace(/\s+/g, ' ')
    if (category.length < 2 || category.length > 50) {
      setError('Enter a category name between 2 and 50 characters.')
      return
    }
    if (draft.name.trim().length < 2 || draft.description.trim().length < 8) {
      setError(
        'Enter a service name and a helpful description of at least eight characters.',
      )
      return
    }
    if (
      ![draft.rate, draft.turnaround, draft.minimum].every(Number.isFinite) ||
      draft.rate <= 0 ||
      draft.minimum <= 0 ||
      draft.turnaround < 1 ||
      (draft.unit !== 'kg' && !Number.isInteger(draft.minimum))
    ) {
      setError(
        'Use a positive rate, valid turnaround and whole-number minimums for piece/item services.',
      )
      return
    }
    const problem = admin.saveItem({
      ...draft,
      category: categories.find(name => name.toLowerCase() === category.toLowerCase()) ?? category,
      code: draft.code.trim().toUpperCase(),
      name: draft.name.trim(),
      description: draft.description.trim(),
      rate: Math.round(draft.rate * 100) / 100,
    })
    if (problem) {
      setError(problem)
      return
    }
    onClose()
  }
  return (
    <Dialog
      title={initial ? 'Edit product' : 'Add product'}
      onClose={onClose}
      className="admin-dialog admin-dialog-wide"
    >
      <form className="admin-dialog-body" onSubmit={submit}>
        <section className="admin-product-upload" aria-label="Product image upload">
          <figure className="admin-product-image-preview">{preview ? <img src={preview.dataUrl} alt={`${draft.name || 'Product'} preview`} /> : <Icon name="shirt" size={36} />}</figure>
          <div className="admin-product-upload-content">
            <label htmlFor={imageInputId}>Product image <span>(optional)</span></label>
            <input id={imageInputId} type="file" accept="image/jpeg,image/png,image/webp" aria-describedby={`${imageInputId}-help${imageError ? ` ${imageInputId}-error` : ''}`} aria-invalid={!!imageError} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void selectImage(file) }} />
            <p id={`${imageInputId}-help`}>JPEG, PNG or WebP · up to 5 MB</p>
            {readingImage && <p role="status">Preparing image preview…</p>}
            {preview && <><p className="admin-product-image-meta">{preview.name} · {preview.width} × {preview.height}</p><button type="button" className="admin-product-remove-image" onClick={removeImage}>Remove image</button></>}
            {imageError && <p id={`${imageInputId}-error`} className="admin-form-error" role="alert">{imageError}</p>}
          </div>
        </section>
        <div className="admin-form-grid">
          <Field label="Service / item name">
            <input
              autoFocus
              required
              minLength={2}
              maxLength={80}
              value={draft.name}
              onChange={(event) => update('name', event.target.value)}
              placeholder="e.g. Premium Wash & Fold"
            />
          </Field>
          <Field label="Unique code">
            <input
              required
              pattern="[A-Z0-9-]{3,20}"
              title="3–20 uppercase letters, numbers or hyphens"
              maxLength={20}
              value={draft.code}
              onChange={(event) =>
                update('code', event.target.value.toUpperCase())
              }
              placeholder="WF-PR"
            />
          </Field>
          <div className="admin-category-field">
            <Field label="Category">
              <select
                value={manualCategory ? '' : draft.category}
                onChange={(event) => {
                  const manual = event.target.value === ''
                  setManualCategory(manual)
                  update('category', manual ? '' : event.target.value)
                }}
              >
                {categories.map(category => <option key={category} value={category}>{category}</option>)}
                <option value="">+ Add category manually</option>
              </select>
            </Field>
            {manualCategory && <Field label="New category name">
              <input
                required
                minLength={2}
                maxLength={50}
                value={draft.category}
                onChange={event => update('category', event.target.value)}
                placeholder="e.g. Shoe cleaning"
              />
            </Field>}
          </div>
          <Field label="Pricing unit">
            <select
              value={draft.unit}
              onChange={(event) => {
                const unit = event.target.value as CatalogueItem['unit']
                setDraft((previous) => ({
                  ...previous,
                  unit,
                  minimum:
                    unit === 'kg'
                      ? previous.minimum
                      : Math.max(1, Math.ceil(previous.minimum)),
                }))
              }}
            >
              <option value="kg">Per kg</option>
              <option value="piece">Per piece</option>
              <option value="item">Per item</option>
            </select>
          </Field>
          <Field label={`Rate (INR / ${draft.unit})`}>
            <input
              type="number"
              inputMode="decimal"
              required
              min="0.01"
              max={100000}
              step="0.01"
              value={draft.rate}
              onChange={(event) => update('rate', Number(event.target.value))}
            />
          </Field>
          <Field label="Turnaround (hours)">
            <input
              type="number"
              required
              min={1}
              max={720}
              step={1}
              value={draft.turnaround}
              onChange={(event) =>
                update('turnaround', Number(event.target.value))
              }
            />
          </Field>
          <Field label={`Minimum quantity (${draft.unit})`}>
            <input
              type="number"
              required
              min={draft.unit === 'kg' ? 0.1 : 1}
              max={1000}
              step={draft.unit === 'kg' ? 0.1 : 1}
              value={draft.minimum}
              onChange={(event) =>
                update('minimum', Number(event.target.value))
              }
            />
          </Field>
          <Field label="Availability">
            <select
              value={draft.status}
              onChange={(event) =>
                update('status', event.target.value as CatalogueItem['status'])
              }
            >
              <option>Active</option>
              <option>Inactive</option>
            </select>
          </Field>
          <div className="admin-full-field">
            <Field label="Service description">
              <textarea
                required
                minLength={8}
                maxLength={500}
                rows={3}
                value={draft.description}
                onChange={(event) => update('description', event.target.value)}
              />
            </Field>
          </div>
        </div>
        {error && (
          <p role="alert" className="admin-form-error">
            {error}
          </p>
        )}
        <p className="admin-callout">
          Rates are base prices in INR; taxes are not configured. Existing
          orders retain their recorded rates, quantities and due dates.
        </p>
        {confirming && (
          <p className="admin-callout" role="alert">
            Deactivate this product? New orders will no longer be able to use
            it. Existing records and history remain available. Confirm below to
            save.
          </p>
        )}
        <div className="admin-form-actions">
          <Button
            variant="secondary"
            onClick={() => (confirming ? setConfirming(false) : onClose())}
          >
            {confirming ? 'Keep editing' : 'Cancel'}
          </Button>
          <Button
            type="submit"
            disabled={readingImage}
            className={confirming ? 'admin-danger-button' : undefined}
          >
            {confirming
              ? 'Deactivate and save'
              : initial
                ? 'Save catalogue changes'
                : 'Add service'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
