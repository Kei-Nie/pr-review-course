import { useState } from 'react'
import Sheet from '../Sheet.jsx'
import { supabase } from '../supabase.js'

export default function SignedInAccount({ email, onDismiss }) {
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
