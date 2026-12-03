import type { FinanceAttachment } from './types'
export const attachmentMaxBytes = 2 * 1024 * 1024
export const attachmentsTotalBytes = 3 * 1024 * 1024
export function validAttachment(file: FinanceAttachment) {
  const prefix = `data:${file.mime};base64,`
  return ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.mime) && file.dataUrl.startsWith(prefix) && file.size > 0 && file.size <= attachmentMaxBytes && file.name.length <= 180 && file.dataUrl.length <= Math.ceil(attachmentMaxBytes * 4 / 3) + 100
}
export async function readAttachment(file: File): Promise<FinanceAttachment> {
  if (!file.size || file.size > attachmentMaxBytes) throw new Error('Choose a non-empty image or PDF up to 2 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let mime: FinanceAttachment['mime']
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) mime = 'image/jpeg'
  else if ([137,80,78,71,13,10,26,10].every((value, index) => bytes[index] === value)) mime = 'image/png'
  else if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') mime = 'image/webp'
  else if (String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-') mime = 'application/pdf'
  else throw new Error('Choose a valid JPEG, PNG, WebP or PDF file.')
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result.replace(/^data:[^;]*;/, `data:${mime};`)) : reject(new Error('Could not read this file.'))
    reader.onerror = () => reject(new Error('Could not read this file. Try again.'))
    reader.readAsDataURL(file)
  })
  if (mime !== 'application/pdf') await new Promise<void>((resolve, reject) => {
    const image = new Image()
    image.onload = () => image.naturalWidth > 0 && image.naturalWidth * image.naturalHeight <= 25000000 ? resolve() : reject(new Error('Choose an image below 25 megapixels.'))
    image.onerror = () => reject(new Error('This image could not be opened.'))
    image.src = dataUrl
  })
  return { id: crypto.randomUUID(), name: file.name.slice(0, 180), mime, size: file.size, dataUrl }
}
export function sampleReceipt(): FinanceAttachment {
  const content = 'BT /F1 20 Tf 48 730 Td (ZIPPY - STATIC RECEIPT SAMPLE) Tj 0 -40 Td /F1 12 Tf (Non-order income - Scrap sale) Tj 0 -24 Td (Amount: INR 850.00) Tj 0 -24 Td (For interface demonstration only.) Tj ET'
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`]
  let pdf = '%PDF-1.4\n'; const offsets = [0]
  objects.forEach((object, index) => { offsets.push(pdf.length); pdf += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = pdf.length
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return { id: 'sample-receipt', name: 'sample-income-receipt.pdf', mime: 'application/pdf', size: pdf.length, dataUrl: `data:application/pdf;base64,${btoa(pdf)}` }
}
