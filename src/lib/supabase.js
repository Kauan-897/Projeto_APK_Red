import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://sua-url-do-supabase.supabase.co'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sua-anon-key'

// Link de "Esqueci minha senha": abre sempre a tela de nova senha, mesmo que o
// e-mail aponte para a página inicial. Precisa vir antes do createClient, que
// lê a sessão do endereço e apaga essa marca.
if (window.location.hash.includes('type=recovery') && window.location.pathname !== '/redefinir-senha') {
  window.history.replaceState(null, '', '/redefinir-senha' + window.location.hash)
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
