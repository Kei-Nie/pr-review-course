import { useLayoutEffect, useRef, useState } from 'react'
import Sheet from '../Sheet.jsx'
import { supabase } from '../supabase.js'
import { authErrors } from './authErrors.js'

const modes = { signIn: 'signin', signUp: 'signup' }

export default function AuthForm({ onDismiss }) {
  const [mode, setMode] = useState(modes.signIn)
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const [pending, setPending] = useState(false)
  const emailInput = useRef(null)
  const confirmationInput = useRef(null)
  const isSignUp = mode === modes.signUp
  const title = isSignUp ? '创建账号' : '登录'

  useLayoutEffect(() => {
    emailInput.current?.focus({ preventScroll: true })
  }, [mode])

  function switchMode() {
    setMode(isSignUp ? modes.signIn : modes.signUp)
    setError('')
    setMismatch(false)
    setMessage('')
  }

  async function submit(event) {
    event.preventDefault()
    if (pending) return

    const fields = new FormData(event.currentTarget)
    const password = fields.get('password')
    const confirmation = fields.get('confirmation')
    if (mode === 'signUp' && password !== confirmation) {
      setMismatch(true)
      confirmationInput.current.focus()
      return
    }

    const credentials = { email: email.trim(), password }
    setPending(true)
    setError('')
    setMessage('')

    try {
      const { data, error: authError } = isSignUp
        ? await supabase.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href },
          })
        : await supabase.auth.signInWithPassword(credentials)

      if (authError) {
        setError(authErrors[authError.code] ?? `${title}失败，请稍后重试。`)
        return
      }

      if (data.session) {
        onDismiss()
        return
      }

      if (isSignUp) {
        setMessage('请查看邮箱里的验证邮件，确认后再登录。')
        setMode(modes.signIn)
      } else {
        setError('登录未完成，请重试。')
      }
    } catch {
      setError(`${title}失败，请检查网络后重试。`)
    } finally {
      setPending(false)
    }
  }

  return (
    <Sheet title={title} onDismiss={onDismiss} initialFocusRef={emailInput} error={error}>
      {message && <p className="auth-notice" role="status">{message}</p>}
      <form key={mode} className="auth-form" onSubmit={submit} aria-busy={pending}>
        <div>
          <label className="field-label" htmlFor="auth-email">邮箱</label>
          <input className="auth-input" id="auth-email" ref={emailInput} type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </div>
        <div>
          <label className="field-label" htmlFor="auth-password">密码</label>
          <input className="auth-input" id="auth-password" name="password" type="password" autoComplete={isSignUp ? 'new-password' : 'current-password'} minLength={isSignUp ? 6 : undefined} onChange={() => setMismatch(false)} required />
        </div>
        {isSignUp && (
          <div>
            <label className="field-label" htmlFor="auth-confirmation">再次输入密码</label>
            <input className="auth-input" id="auth-confirmation" name="confirmation" ref={confirmationInput} type="password" autoComplete="new-password" onChange={() => setMismatch(false)} required aria-invalid={mismatch} aria-describedby={mismatch ? 'password-mismatch' : undefined} />
            {mismatch && <p className="field-error" role="alert" id="password-mismatch">两次输入的密码不一致。</p>}
          </div>
        )}
        <button className="primary-button" type="submit" disabled={pending}>{pending ? '处理中…' : title}</button>
      </form>
      <button type="button" className="auth-switch" disabled={pending} onClick={switchMode}>
        {isSignUp ? '已有账号？登录' : '还没有账号？创建账号'}
      </button>
    </Sheet>
  )
}
