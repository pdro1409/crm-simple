import { createClient } from '@supabase/supabase-js'
import { env } from './env'
import type { Database } from './tipos-db'

export const supabase = createClient<Database>(
  env.supabaseUrl || 'http://localhost:54321',
  env.supabaseAnonKey || 'chave-ausente',
  {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  },
)
