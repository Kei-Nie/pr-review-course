import { useLayoutEffect, useRef, useState } from 'react'
import Sheet from './Sheet.jsx'
import { supabase } from './supabase.js'

const authErrors = {
  email_address_not_authorized: '此邮箱暂时无法接收项目的验证邮件。',
  email_address_invalid: '请输入有效的邮箱地址。',
  email_not_confirmed: '请先通过邮箱中的验证链接确认账号。',
  invalid_credentials: '邮箱或密码不正确。',
  over_email_send_rate_limit: '发送验证邮件过于频繁，请稍后重试。',
  over_request_rate_limit: '操作过于频繁，请稍后重试。',
  signup_disabled: '项目暂未开放注册。',
  user_already_exists: '此邮箱已有账号，请登录。',
  weak_password: '密码不符合项目要求，请使用更长、更复杂的密码。',
}

function AuthForm({ onDismiss }) {
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const [pending, setPending] = useState(false)
  const emailInput = useRef(null)
  const confirmationInput = useRef(null)
  const isSignUp = mode === 'signup'
  const title = isSignUp ? '创建账号' : '登录'

  useLayoutEffect(() => {
    emailInput.current?.focus({ preventScroll: true })
  }, [mode])

  function switchMode() {
    setMode(isSignUp ? 'signin' : 'signup')
    setError('')
    setMismatch(false)
    setMessage('')
  }

  async function submit(event) {
    event.preventDefault()
    if (pending) return

    const fields = new FormData(event.currentTarget)
    const password = fields.get('password')
    if (isSignUp && password !== fields.get('confirmation')) {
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
        setMode('signin')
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

function SignedInAccount({ email, onDismiss }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function signOut() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const { error: authError } = await supabase.auth.signOut({ scope: 'local' })
      if (authError) {
        setError('退出登录失败，请稍后重试。')
        return
      }
      // 共用电脑时，退出后不在这个浏览器里留下任何 Spendary 数据
      try {
        window.localStorage.clear()
      } catch {
        // 浏览器禁止访问存储时没什么可清的
      }
      onDismiss()
    } catch {
      setError('退出登录失败，请检查网络后重试。')
    } finally {
      setPending(false)
    }
  }

  return (
    <Sheet title="账号" onDismiss={onDismiss} error={error}>
      <p className="auth-notice auth-email">{email}</p>
      <button type="button" className="primary-button" disabled={pending} onClick={signOut}>{pending ? '正在退出…' : '退出登录'}</button>
    </Sheet>
  )
}

export default function Account({ session, panel, onPanelChange: setPanel }) {
  const dismiss = () => setPanel(null)

  return (
    <>
      <button type="button" className="account-button" disabled={Boolean(supabase) && session === undefined} onClick={() => setPanel(session ? 'account' : 'auth')}>
        {session ? '账号' : '登录'}
      </button>
      {panel === 'account' && session && <SignedInAccount email={session.user.email} onDismiss={dismiss} />}
      {panel === 'auth' && (supabase ? <AuthForm onDismiss={dismiss} /> : (
        <Sheet title="账号" onDismiss={dismiss}>
          <p className="auth-notice">此环境尚未配置 Supabase。</p>
        </Sheet>
      ))}
    </>
  )
}
