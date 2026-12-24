import Sheet from './Sheet.jsx'
import AuthForm from './account/AuthForm.jsx'
import SignedInAccount from './account/SignedInAccount.jsx'
import { supabase } from './supabase.js'

// 页头的「登录 / 账号」按钮和对应弹层；表单本身在 src/account/ 里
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
