import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'

// 当前 Supabase 登录会话：undefined = 还在确认，null = 未登录
export function useSession(onChange) {
  const [session, setSession] = useState(supabase ? undefined : null)
  const onChangeRef = useRef(onChange)

  useEffect(() => {
    onChangeRef.current = onChange
  })

  useEffect(() => {
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      onChangeRef.current?.(nextSession)
    })
    return () => subscription.unsubscribe()
  }, [])

  return session
}
