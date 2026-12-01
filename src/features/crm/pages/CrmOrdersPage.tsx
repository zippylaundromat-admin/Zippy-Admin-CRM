import { Link } from 'react-router-dom'
import { CrmOrderQueue } from '../components/CrmOrderQueue'
export function CrmOrdersPage() { return <><div className="crm-order-intro"><p>Start with a customer, choose their care, then follow every step through billing and handover.</p><Link to="/crm/orders/new" className="crm-button">Create an order</Link></div><CrmOrderQueue /></> }
