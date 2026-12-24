import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
// 和团队其他 Vite 项目统一：URL 和 key 都用 VITE_SUPABASE_ 前缀加一个词
const publishableKey = import.meta.env.VITE_SUPABASE_KEY

export const supabase = url && publishableKey?.startsWith('sb_publishable_')
  ? createClient(url, publishableKey)
  : null
