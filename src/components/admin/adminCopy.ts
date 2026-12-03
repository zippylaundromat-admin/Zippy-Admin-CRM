/** Short, literal Admin headings; record names and operational guidance pass through unchanged. */
const headings: Record<string, string> = {
  'Great care starts with a great team.': 'Staff',
  'Everyday essentials, always in view.': 'Inventory',
  'A little extra reason to smile.': 'Offers',
  'The right access, thoughtfully defined.': 'Roles & permissions',
  'Every expense, clearly accounted for.': 'Expenses',
  'Billing, without the guesswork.': 'Billing',
  'Pending collections.': 'Pending collections',
  'Franchise & royalty.': 'Franchise & royalty',
  'Audit logs.': 'Audit logs',
  'A closer connection': 'Customer profile',
  'Care preferences & notes': 'Customer notes',
  'Your branch network': 'Branch directory',
  'Your customer directory': 'Customer directory',
  'Your records': 'Records',
  'Your team, connected': 'Staff accounts',
  'Put care on the move.': 'Assign rider',
  'Bag & item tags.': 'Bag & item tags',
  'Rate & turnaround preview': 'Pricing & turnaround',
}
const decorativeEyebrows = new Set([
  'PEOPLE, THOUGHTFULLY SUPPORTED', 'A WELL-STOCKED WORKSPACE', 'PROMOTIONS WITH PURPOSE',
  'THOUGHTFUL SPENDING', 'THE RIGHT ACCESS, THOUGHTFULLY DEFINED', 'A CONNECTED BRANCH NETWORK',
  'EVERY BALANCE, CLEARLY IN VIEW', 'THOUGHTFUL RECORDS. CLEARER MONEY FLOW.',
  'A TRACEABLE BALANCE, FOR EVERY CUSTOMER', 'GROWING TOGETHER, CLEARLY',
  'A CLEARER VIEW OF YOUR BUSINESS', 'A CLEARER TRAIL OF CHANGE', 'A PLACE FOR EVERY PIECE',
  'THOUGHTFUL CARE, CLEARLY CATALOGUED',
])
const descriptions: Record<string, string> = {
  'A clear record, with every detail in one place.': '',
  'A clear view of the requests that need a human touch. All records are independent admin samples; no app data is connected.': 'Review customer issues, staff documents and requests using static data.',
  'Give your team a clear place to work. Manage CRM accounts, roles and branches with safe, static interactions.': 'Manage staff accounts, roles and branch access using static data.',
  'Bring your company-owned branches and franchise partners together.': 'Manage company branches and franchise locations.',
  'Manage branch teams, roles, attendance, leave and salary snapshots.': 'Manage staff, attendance, leave and payroll.',
  'Define role policies, assign them to staff and simulate view/manage access.': 'Manage role policies and staff access.',
  'Create scoped offers, validate eligibility and simulate capped usage.': 'Manage offers, eligibility and usage.',
  'Track supplies, reorder levels, suppliers and every stock movement.': 'Track stock levels, suppliers and movements.',
  'Open an order to review progress or record a collection.': '',
  'Open a customer to review their contact and order history.': '',
  'Open a wallet for its full cross-branch ledger and running balance.': '',
}
export const adminHeading = (text: string) => headings[text] ?? text
export const adminEyebrow = (text: string) => decorativeEyebrows.has(text) ? '' : text
export const adminDescription = (text: string) => descriptions[text] ?? text
