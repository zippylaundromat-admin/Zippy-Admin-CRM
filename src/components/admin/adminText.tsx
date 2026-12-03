import { Children, cloneElement, isValidElement, type ReactNode } from 'react'

/** Presentation only: retain original record IDs, values and callbacks. */
export function adminText(value: string): string {
  return value
    .replace(/\s*(?:Demo changes only|Static demo only)\.?/gi, '')
    .replace(/ Changes are local to this demo\./g, '')
    .replace(/^Demo ([a-z])/, (_, letter: string) => letter.toUpperCase())
    .replace(/\.demo\b/gi, '.example')
    .replace(/\bDEMO-/g, '')
    .replace(/\bdemo\s+/gi, '')
    .replace(/\s+demo\b/gi, '')
    .replace(/\bdemo\b/gi, 'Preview')
}

export function adminContent(node: ReactNode): ReactNode {
  return Children.map(node, (child) => {
    if (typeof child === 'string') return adminText(child)
    if (
      !isValidElement<{ children?: ReactNode }>(child) ||
      !('children' in child.props)
    )
      return child
    return cloneElement(child, { children: adminContent(child.props.children) })
  })
}
