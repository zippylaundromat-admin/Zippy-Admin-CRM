import fs from 'node:fs'
import path from 'node:path'
const base = process.env.AUDIT_URL || 'http://127.0.0.1:4174'
const endpoint = process.env.AUDIT_CDP || 'http://127.0.0.1:9236'
const out = path.resolve('test-results/audit')
fs.mkdirSync(out, { recursive: true })
const targets = await (await fetch(`${endpoint}/json`)).json()
const target = targets.find(item => item.type === 'page')
if (!target) throw new Error('Start isolated Chrome with remote debugging on port 9236 first.')
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }))
let serial = 0
const pending = new Map(), errors = [], checks = [], overflows = []
socket.onmessage = event => { const data = JSON.parse(event.data); if (data.id) { const entry = pending.get(data.id); if (entry) { clearTimeout(entry.timer); pending.delete(data.id); data.error ? entry.reject(Error(data.error.message)) : entry.resolve(data.result) } } else if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails) }
export function call(method, params = {}) { return new Promise((resolve, reject) => { const id = ++serial; const timer = setTimeout(() => { pending.delete(id); reject(Error(`CDP timeout: ${method}`)) }, 15000); pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params })) }) }
export async function evaluate(expression) { const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text); return result.result.value }
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
export async function until(expression, timeout = 7000) { const start = Date.now(); let last; while (Date.now() - start < timeout) { try { if (await evaluate(expression)) return } catch (error) { last = error.message } await pause(60) } throw Error(`Timed out: ${expression} ${last || ''}`) }
export async function goto(route) { await call('Page.navigate', { url: `${base}${route}` }); await until(`location.pathname === ${JSON.stringify(route.split('?')[0])} && document.readyState === 'complete' && !!document.querySelector('h1')`); await evaluate('document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))') }
export async function workspace(name) { await call('Page.navigate', { url: `${base}/login` }); await until(`!!document.getElementById('login-identity')`); await evaluate(`sessionStorage.setItem('zippy.demo.workspace.v1',${JSON.stringify(name)})`) }
export async function viewport(width, height = width < 720 ? 850 : 1000) { await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await pause(50) }
export async function fill(selector, value) { await evaluate(`(() => { const e=document.querySelector(${JSON.stringify(selector)}); if(!e)throw Error('Missing field: '+${JSON.stringify(selector)}); const prototype = e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype,'value').set.call(e,${JSON.stringify(String(value))}); e.dispatchEvent(new Event(e instanceof HTMLSelectElement ? 'change' : 'input',{bubbles:true})); })()`); await pause(50) }
export async function clickText(text, selector = 'button') { await evaluate(`(() => { const items=[...document.querySelectorAll(${JSON.stringify(selector)})]; const e=items.find(e=>e.textContent.trim()===${JSON.stringify(text)}&&!e.disabled&&e.getClientRects().length); if(!e)throw Error('Missing enabled action: '+${JSON.stringify(text)}); e.click() })()`); await pause(100) }
export async function shot(name) { const result = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(result.data, 'base64')) }
export async function check(name, action) { try { await action(); checks.push({ name, passed: true }); console.log(`PASS ${name}`) } catch (error) { checks.push({ name, passed: false, error: error.message }); console.log(`FAIL ${name}: ${error.message}`); await shot(`failure-${checks.length}`).catch(() => {}) } }
export async function overflow(route, width) { const data = await evaluate(`(() => ({width:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth,heading:document.querySelector('h1')?.textContent,error:/Unexpected Application Error|Minified React error|Something went wrong/.test(document.body.innerText),outside:[...document.querySelectorAll('main *')].filter(e=>{const r=e.getBoundingClientRect(); return r.width>0&&r.right>innerWidth+2&&!e.closest('.admin-table-scroll,.crm-table-scroll,.m3-json,.admin-sidebar,.crm-rail')}).slice(0,8).map(e=>({tag:e.tagName,class:e.className,right:Math.round(e.getBoundingClientRect().right),width:Math.round(e.getBoundingClientRect().width)}))}))()`); if(data.scroll>width+2||data.body>width+2||data.error) overflows.push({route,width,...data}); return data }
await call('Runtime.enable'); await call('Page.enable')
export async function finish(extra = {}) { const report = { at: new Date().toISOString(), base, browser: (await call('Browser.getVersion')).product, checks, overflows, runtimeErrors: errors, ...extra }; fs.writeFileSync(path.join(out, extra.name ? `${extra.name}-audit.json` : 'browser-audit.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ checks: checks.length, failed: checks.filter(row => !row.passed).length, overflows: overflows.length, runtimeErrors: errors.length, ...extra })); socket.close(); return report }
if (process.argv.includes('--sweep')) {
  await viewport(1440)
  const admin = ['/dashboard','/branches','/customers','/catalogue','/orders','/orders/new','/billing','/delivery','/payments','/payments/collections','/wallet','/staff','/inventory','/expenses','/offers','/franchise','/reports','/permissions','/audit-logs','/settings','/staff-accounts',...['support','reviews','referrals','privacy','kyc','advances'].map(queue=>`/service-desk/${queue}`)]
  const crm = ['/crm/dashboard','/crm/customers','/crm/orders','/crm/orders/new','/crm/billing','/crm/tracking','/crm/delivery','/crm/payments','/crm/wallet','/crm/collections','/crm/expenses','/crm/staff','/crm/inventory','/crm/offers','/crm/reports','/crm/tasks']
  const sitemap = { admin: new Set(admin), crm: new Set(crm) }
  for (const [name, routes] of Object.entries({ admin, crm })) {
    await workspace(name)
    for (const route of routes) { await check(`${name} route ${route}`, async () => { await goto(route); const data = await overflow(route,1440); if(data.error)throw Error('Router/render error'); const links=await evaluate(`[...document.querySelectorAll('main a[href]')].map(e=>e.getAttribute('href')).filter(h=>h?.startsWith('/')&&!h.startsWith('/login')&&h!=='/')`); links.filter(link=>name==='crm'?link.startsWith('/crm/'):!link.startsWith('/crm/')).forEach(link=>sitemap[name].add(link)) }) }
  }
  for (const [name, set] of Object.entries(sitemap)) { await workspace(name); for(const route of [...set].filter(route=>!(name==='crm'?crm:admin).includes(route))) await check(`${name} detail ${route}`, async()=>{await goto(route);const data=await overflow(route,1440);if(data.error)throw Error('Detail render error')}) }
  const routesOut = Object.fromEntries(Object.entries(sitemap).map(([name,routes])=>[name,[...routes]])); fs.writeFileSync(path.join(out,'routes.json'),JSON.stringify(routesOut,null,2))
  for (const width of [320,375,768,1024,1920]) { await viewport(width); for (const [name,routes] of Object.entries(routesOut)) { await workspace(name); for(const route of routes) {await goto(route);await overflow(route,width)} console.log(`SCANNED ${name}: ${routes.length} routes @ ${width}px`) } }
  for(const name of ['admin','crm']) {await workspace(name);for(const width of [320,1440]) {await viewport(width);await goto(name==='crm'?'/crm/dashboard':'/dashboard');await shot(`${name}-dashboard-${width}`)}}
  await finish({routes:routesOut, widths:[320,375,768,1024,1440,1920]})
}
