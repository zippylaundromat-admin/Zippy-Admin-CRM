/** Short visual reference; the full database ID stays in the record for queries. */
export function readableReference(id: string, prefix: string) {
  return /^[a-f0-9]{8}-[a-f0-9-]{27,}$/i.test(id)
    ? `${prefix}-${id.slice(0, 8).toUpperCase()}-${id.slice(-4).toUpperCase()}`
    : id
}
