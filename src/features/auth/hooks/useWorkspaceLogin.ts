import { useEffect, useRef, useState } from 'react'
import { signInWorkspace } from '../utils/crmAuth'
import { firstAdminPath, readAdminSession } from '../utils/adminAuth'
import { validateField, type LoginField, type LoginValues } from '../utils/loginValidation'
import { readRememberedIdentity, rememberIdentity } from '../utils/rememberIdentity'
const emptyErrors: LoginValues = { identity: '', password: '' }
export function useWorkspaceLogin() {
  const [initialIdentity] = useState(readRememberedIdentity)
  const [values, setValues] = useState<LoginValues>({ identity: initialIdentity, password: '' })
  const [errors, setErrors] = useState<LoginValues>(emptyErrors)
  const [touched, setTouched] = useState({ identity: false, password: false })
  const [remember, setRemember] = useState(!!initialIdentity)
  const [status, setStatus] = useState<'idle' | 'loading' | 'error' | 'success'>('idle')
  const [workspace, setWorkspace] = useState<'admin' | 'crm'>('admin'), [failureMessage, setFailureMessage] = useState('')
  const [destinationPath, setDestinationPath] = useState('/dashboard')
  const busy = useRef(false), mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  function change(field: LoginField, value: string) {
    setValues(previous => ({ ...previous, [field]: value }))
    if (touched[field]) setErrors(previous => ({ ...previous, [field]: validateField(field, value) }))
    if (status === 'error') setStatus('idle')
  }
  function blur(field: LoginField) {
    setTouched(previous => ({ ...previous, [field]: true }))
    setErrors(previous => ({ ...previous, [field]: validateField(field, values[field]) }))
  }
  function submit(): LoginField | null {
    if (busy.current) return null
    const next = { identity: validateField('identity', values.identity), password: validateField('password', values.password) }
    setErrors(next); setTouched({ identity: true, password: true })
    if (next.identity) return 'identity'
    if (next.password) return 'password'
    busy.current = true; setStatus('loading'); setFailureMessage('')
    void signInWorkspace(values.identity, values.password).then(async destination => {
      const admin = destination === 'admin' ? await readAdminSession() : null
      if (destination === 'admin' && !admin) throw new Error('Unable to confirm your Admin permissions.')
      if (!mounted.current) return
      rememberIdentity(remember ? values.identity : null); setWorkspace(destination)
      setDestinationPath(destination === 'admin' ? firstAdminPath(admin!) : '/crm/dashboard')
      setValues(previous => ({ ...previous, password: '' })); setStatus('success')
    }).catch(problem => {
      if (mounted.current) { setFailureMessage(problem instanceof Error ? problem.message : 'Unable to sign in.'); setStatus('error') }
    }).finally(() => { busy.current = false })
    return null
  }
  return { values, workspace, destination: destinationPath, errors, remember, status, failureMessage,
    change, blur, submit, setRemember: (value: boolean) => { setRemember(value); if (!value) rememberIdentity(null) },
    reset: () => { setStatus('idle'); setErrors(emptyErrors); setTouched({ identity: false, password: false }) } }
}
