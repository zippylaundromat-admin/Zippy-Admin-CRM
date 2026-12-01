/** Public static preview accounts, never a production authentication boundary. */
export const demoCredentials = { email: 'admin@gmail.com', username: 'zippyadmin', mobile: '9876543210', password: '12345' } as const
export const crmCredentials = { email: 'crm@gmail.com', password: '12345' } as const
export type DemoWorkspace = 'admin' | 'crm'
