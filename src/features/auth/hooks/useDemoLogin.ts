import { setDemoSession } from '../utils/demoSession'
import { useEffect, useRef, useState } from 'react'
import { crmCredentials, demoCredentials, type DemoWorkspace } from '../data/demoCredentials'
import {
  workspaceForDemo,
  validateField,
  type LoginField,
  type LoginValues,
} from '../utils/loginValidation'
import {
  readRememberedIdentity,
  rememberIdentity,
} from '../utils/rememberIdentity'
const emptyErrors: LoginValues = { identity: '', password: '' }
export function useDemoLogin() {
  const [initialIdentity] = useState(readRememberedIdentity)
  const [values, setValues] = useState<LoginValues>({
    identity: initialIdentity,
    password: '',
  })
  const [errors, setErrors] = useState<LoginValues>(emptyErrors)
  const [touched, setTouched] = useState({ identity: false, password: false })
  const [remember, updateRemember] = useState(!!initialIdentity)
  const [status, setStatus] = useState<
    'idle' | 'loading' | 'error' | 'success'
  >('idle')
  const [workspace, setWorkspace] = useState<DemoWorkspace>('admin')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => {
      setDemoSession(null)
      return () => { if (timer.current !== null) clearTimeout(timer.current) }
    },
    [],
  )
  function change(field: LoginField, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
    if (touched[field])
      setErrors((previous) => ({
        ...previous,
        [field]: validateField(field, value),
      }))
    if (status === 'error') setStatus('idle')
  }
  function blur(field: LoginField) {
    setTouched((previous) => ({ ...previous, [field]: true }))
    setErrors((previous) => ({
      ...previous,
      [field]: validateField(field, values[field]),
    }))
  }
  function submit(): LoginField | null {
    if (timer.current !== null) return null
    const nextErrors = {
      identity: validateField('identity', values.identity),
      password: validateField('password', values.password),
    }
    setErrors(nextErrors)
    setTouched({ identity: true, password: true })
    if (nextErrors.identity) return 'identity'
    if (nextErrors.password) return 'password'
    setStatus('loading')
    timer.current = setTimeout(() => {
      timer.current = null
      const destination = workspaceForDemo(values)
      if (!destination) {
        setStatus('error')
        return
      }
      setDemoSession(destination)
      setWorkspace(destination)
      rememberIdentity(remember ? values.identity : null)
      setValues((previous) => ({ ...previous, password: '' }))
      setStatus('success')
    }, 1100)
    return null
  }
  function fillDemo(target: DemoWorkspace = 'admin') {
    if (timer.current !== null) return
    setValues({
      identity: target === 'crm' ? crmCredentials.email : demoCredentials.email,
      password: demoCredentials.password,
    })
    setErrors(emptyErrors)
    setTouched({ identity: false, password: false })
    setStatus('idle')
  }
  return {
    values,
    workspace,
    destination: workspace === 'crm' ? '/crm/dashboard' : '/dashboard',
    errors,
    remember,
    status,
    change,
    blur,
    submit,
    fillDemo,
    setRemember: (value: boolean) => {
      updateRemember(value)
      if (!value) rememberIdentity(null)
    },
    reset: () => {
      setStatus('idle')
      setErrors(emptyErrors)
      setTouched({ identity: false, password: false })
    },
  }
}
