import { Navigate } from 'react-router-dom'
import { AdminRoot } from '@/app/AdminRoot'
import { readDemoSession } from '../utils/demoSession'
export function AdminWorkspaceBoundary() { return readDemoSession() === 'admin' ? <AdminRoot /> : <Navigate to="/login" replace /> }
