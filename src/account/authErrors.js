// Supabase Auth 错误码 → 界面提示
export const authErrors = {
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
