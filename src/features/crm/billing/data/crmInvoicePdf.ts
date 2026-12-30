import type { AdminOrder } from '@/types/admin'
import { displayDate, money } from '@/utils/date'
import type { CrmIssuedInvoice } from './crmInvoiceRepository'

const encoder = new TextEncoder()
const bytes = (value: string) => encoder.encode(value)
const currency = (value: number) => money(value)

function imagePage(order: AdminOrder, invoice: CrmIssuedInvoice, page: number, pages: number) {
  const canvas = document.createElement('canvas')
  // 300 dpi A4 output while keeping the layout coordinates easy to audit.
  canvas.width = 2480; canvas.height = 3508
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot prepare the invoice PDF.')
  ctx.scale(2, 2)
  const x = 85, right = 1155
  const sellerName = invoice.seller.name || order.snapshot.branch
  const buyerName = invoice.buyer.name || order.snapshot.customer
  const label = (text: string, atX: number, atY: number, font = '26px Arial', color = '#16324c', width?: number) => {
    ctx.textAlign = 'left'; ctx.font = font; ctx.fillStyle = color; ctx.fillText(text, atX, atY, width)
  }
  const rightLabel = (text: string, atX: number, atY: number, font = '22px Arial', color = '#16324c') => {
    ctx.textAlign = 'right'; ctx.font = font; ctx.fillStyle = color; ctx.fillText(text, atX, atY); ctx.textAlign = 'left'
  }
  const rule = (y: number, color = '#dce8f0') => { ctx.fillStyle = color; ctx.fillRect(x, y, right - x, 2) }
  const wrap = (value: string, atX: number, atY: number, width: number, font = '24px Arial', color = '#52677c', lineHeight = 34, maxLines = 3) => {
    ctx.font = font; ctx.fillStyle = color
    const words = value.split(/\s+/), lines: string[] = []
    let current = ''
    for (const word of words) {
      const next = current ? `${current} ${word}` : word
      if (ctx.measureText(next).width > width && current) { lines.push(current); current = word } else current = next
    }
    if (current) lines.push(current)
    lines.slice(0, maxLines).forEach((line, index) => ctx.fillText(line, atX, atY + index * lineHeight, width))
  }
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#007fbd'; ctx.fillRect(0, 0, canvas.width, 18)
  label('zippy', x, 134, 'bold 76px Arial', '#007fbd')
  label('L A U N D R Y', x + 6, 176, 'bold 20px Arial', '#6e8798')
  label('INVOICE', 840, 112, 'bold 39px Arial', '#173a55')
  label(invoice.documentNumber, 840, 156, '27px Arial', '#35617c', 315)
  label(`Order ${order.id}`, 840, 194, '23px Arial', '#6b8194')
  label(`Issued ${displayDate(invoice.issuedAt)}`, 840, 220, '20px Arial', '#6b8194')
  rule(235, '#007fbd')
  label('FROM', x, 295, 'bold 20px Arial', '#b51c60')
  label(sellerName, x, 342, 'bold 29px Arial', '#16324c', 470)
  wrap([invoice.seller.address || order.snapshot.branchAddress, invoice.seller.phone, invoice.seller.gstin ? `GSTIN: ${invoice.seller.gstin}` : ''].filter(Boolean).join('  •  '), x, 382, 470, '19px Arial', '#52677c', 25, 5)
  label('BILL TO', 650, 295, 'bold 20px Arial', '#b51c60')
  label(buyerName, 650, 342, 'bold 29px Arial', '#16324c', 505)
  wrap([invoice.buyer.phone || order.snapshot.phone, order.snapshot.address, invoice.buyer.email].filter(Boolean).join('  •  '), 650, 382, 505, '19px Arial', '#52677c', 25, 5)
  rule(520)
  label('SERVICE', x, 570, 'bold 20px Arial', '#6d8395')
  label('QTY', 755, 570, 'bold 20px Arial', '#6d8395')
  label('RATE', 880, 570, 'bold 20px Arial', '#6d8395')
  label('AMOUNT', 1030, 570, 'bold 20px Arial', '#6d8395')
  rule(595)
  invoice.lines.slice(page * 10, (page + 1) * 10).forEach((line, index) => {
    const y = 636 + index * 66
    label(line.description, x, y, '23px Arial', '#18344d', 610)
    label([line.code, line.unit].filter(Boolean).join(' · '), x, y + 25, '18px Arial', '#8197a9', 610)
    label(String(line.quantity), 755, y, '23px Arial')
    rightLabel(currency(line.rate), 990, y)
    rightLabel(currency(line.amount), right, y)
    rule(y + 44)
  })
  if (page === pages - 1) {
    const start = 1320
    label('NOTES', x, start, 'bold 22px Arial', '#b51c60')
    label('PAYMENT SUMMARY', 715, start, 'bold 22px Arial', '#b51c60', 440)
    const notes = [order.notes, order.discountReason ? `Discount: ${order.discountReason}` : '', invoice.footerNote]
      .filter(Boolean).join('  •  ') || 'Thank you for choosing Zippy Laundry.'
    wrap(notes, x, start + 44, 550, '19px Arial', '#647e90', 25, 10)
    const summary = [
      ['Subtotal', invoice.subtotal], ['Discount', -Math.abs(invoice.discount)], ['Tax', invoice.tax],
      ['Total', invoice.total], ['Paid', order.paid], ['Balance due', Math.max(0, order.balanceDue ?? invoice.total - order.paid)],
    ] as const
    summary.forEach(([name, amount], index) => {
      const y = start + 43 + index * 44
      label(name, 715, y, index === 3 || index === 5 ? 'bold 23px Arial' : '22px Arial', '#52677c')
      rightLabel(amount < 0 ? `−${currency(Math.abs(amount))}` : currency(amount), right, y, index === 3 || index === 5 ? 'bold 24px Arial' : '22px Arial', index === 5 ? '#b51c60' : '#16324c')
    })
  }
  rule(1660)
  label(`Invoice ${invoice.documentNumber}  •  Page ${page + 1} of ${pages}`, x, 1702, '20px Arial', '#8299aa', 900)
  return canvas
}

/** Creates an A4 PDF locally from the issued invoice snapshot. */
export async function downloadCrmInvoicePdf(order: AdminOrder, invoice: CrmIssuedInvoice) {
  await document.fonts.ready
  const count = Math.max(1, Math.ceil(invoice.lines.length / 10))
  const images: Uint8Array[] = []
  for (let page = 0; page < count; page++) {
    const jpeg = await new Promise<Blob>((resolve, reject) => imagePage(order, invoice, page, count)
      .toBlob(value => value ? resolve(value) : reject(new Error('Unable to prepare this invoice page.')), 'image/jpeg', 0.88))
    images.push(new Uint8Array(await jpeg.arrayBuffer()))
  }
  const parts: Uint8Array[] = [], offsets: number[] = [0]
  let position = 0
  const append = (part: Uint8Array) => { parts.push(part); position += part.length }
  const object = (id: number, body: Uint8Array[]) => {
    offsets[id] = position; append(bytes(`${id} 0 obj\n`)); body.forEach(append); append(bytes('\nendobj\n'))
  }
  append(bytes('%PDF-1.4\n'))
  object(1, [bytes('<< /Type /Catalog /Pages 2 0 R >>')])
  const pageIds = images.map((_, index) => 3 + index * 3)
  object(2, [bytes(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${count} >>`)])
  images.forEach((jpeg, index) => {
    const pageId = pageIds[index]!, contentId = pageId + 1, imageId = pageId + 2
    object(pageId, [bytes(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`)])
    const content = bytes('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q')
    object(contentId, [bytes(`<< /Length ${content.length} >>\nstream\n`), content, bytes('\nendstream')])
    object(imageId, [bytes(`<< /Type /XObject /Subtype /Image /Width 2480 /Height 3508 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, bytes('\nendstream')])
  })
  const xref = position, size = 3 + images.length * 3
  append(bytes(`xref\n0 ${size}\n0000000000 65535 f \n`))
  for (let id = 1; id < size; id++) append(bytes(`${String(offsets[id]!).padStart(10, '0')} 00000 n \n`))
  append(bytes(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`))
  const pdf = new Blob(parts as BlobPart[], { type: 'application/pdf' })
  const url = URL.createObjectURL(pdf), link = document.createElement('a')
  link.href = url; link.download = `Zippy-Invoice-${invoice.documentNumber.replace(/[^a-z0-9-]/gi, '_')}.pdf`
  document.body.append(link); link.click(); link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60000)
}
