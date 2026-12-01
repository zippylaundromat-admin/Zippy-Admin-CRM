import type { SVGProps } from 'react'
const paths = {
  user: 'M20 21v-2a7 7 0 0 0-14 0v2 M17 7a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  eyeOff:
    'm3 3 18 18 M10 5a12 12 0 0 1 2 0c6 0 10 7 10 7a20 20 0 0 1-4 4 M6 6a22 22 0 0 0-4 6s4 7 10 7a12 12 0 0 0 5-1 M10 10a3 3 0 0 0 4 4',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M6 18 18 6',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3 M12 17h.01',
  sparkle: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z',
  shield: 'm12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6',
  shirt: 'm8 3-6 4 3 5 3-2v11h8V10l3 2 3-5-6-4c0 4-8 4-8 0Z',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v6 M12 7h.01',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  building:
    'M4 21V3h12v18 M16 9h4v12 M2 21h20 M8 7h4 M8 11h4 M8 15h4 M8 21v-3h4v3',
  users:
    'M16 21v-2a5 5 0 0 0-10 0v2 M15 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M19 4a4 4 0 0 1 0 8 M22 21v-2a5 5 0 0 0-3-4',
  layers: 'm12 3 10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5',
  receipt: 'M5 3h14v19l-3-2-4 2-4-2-3 2z M8 7h8 M8 11h8 M8 15h5',
  wallet:
    'M20 7V4H5a3 3 0 0 0 0 6h16v11H5a3 3 0 0 1-3-3V7 M21 13h-6v5h6 M17 15h.01',
  coins:
    'M20 6c0 2-4 3-8 3S4 8 4 6s4-3 8-3 8 1 8 3Z M4 6v6c0 2 4 3 8 3s8-1 8-3V6 M4 12v6c0 2 4 3 8 3s8-1 8-3v-6',
  calendar: 'M4 5h16v16H4z M8 2v6 M16 2v6 M4 10h16 M8 14h2 M14 14h2 M8 18h2',
  checkCircle: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M7 12l3 3 7-7',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 6v6l4 2',
  search: 'M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  bell: 'M18 8a6 6 0 0 0-12 0v6l-2 3h16l-2-3z M10 21h4',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  chevron: 'm9 5 7 7-7 7',
  chevronDown: 'm6 9 6 6 6-6',
  collapse: 'M4 3v18 M20 5l-7 7 7 7',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',
  edit: 'm16 3 5 5-12 12-6 1 1-6z M13 6l5 5',
  plus: 'M12 5v14 M5 12h14',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  mail: 'M3 5h18v14H3z M3 6l9 7 9-7',
  truck:
    'M2 5h12v12H2z M14 9h4l4 4v4h-8 M4 17a2 2 0 1 0 4 0 M16 17a2 2 0 1 0 4 0',
  phone:
    'm5 3 4 4-2 3c2 3 4 5 7 7l3-2 4 4c-1 4-5 3-8 1A26 26 0 0 1 4 11C2 7 2 4 5 3Z',
  refresh:
    'M20 8a8 8 0 0 0-14-3L3 8 M3 3v5h5 M4 16a8 8 0 0 0 14 3l3-3 M21 21v-5h-5',
  list: 'M8 5h13 M8 12h13 M8 19h13 M3 5h.01 M3 12h.01 M3 19h.01',
  briefcase: 'M3 7h18v14H3z M8 7V3h8v4 M3 12c6 3 12 3 18 0 M10 13v3h4v-3',
  logout: 'M10 3H4v18h6 M10 12h12 M17 7l5 5-5 5',
  chart: 'M3 3v18h18 M7 16v-4 M12 16V7 M17 16v-6',
  filter: 'M3 4h18l-7 8v8l-4-2v-6z',
} as const
export type IconName = keyof typeof paths
export function Icon({
  name,
  size = 20,
  ...props
}: SVGProps<SVGSVGElement> & { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d={paths[name]} />
    </svg>
  )
}
