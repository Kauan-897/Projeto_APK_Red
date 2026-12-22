import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { KeyRound } from 'lucide-react';
import { supabase } from '../lib/supabase';

// /redefinir-senha — aberta pelo link do e-mail de recuperação ou por quem
// já está logado e quer trocar a senha. A senha é digitada só pelo titular.
// O Supabase responde em inglês; traduz os casos comuns.
const errorMessage = (error) => ({
  same_password: 'A nova senha precisa ser diferente da atual.',
  weak_password: 'Senha fraca. Misture letras, números e símbolos.',
  reauthentication_needed: 'Por segurança, saia e use "Esqueci minha senha" na tela de login.',
}[error.code] ?? 'Não foi possível alterar a senha: ' + error.message);

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [hasSession, setHasSession] = useState(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // O link do e-mail traz a sessão de recuperação; o supabase-js a lê da URL.
    supabase.auth.getSession().then(({ data }) => setHasSession(!!data.session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || session) setHasSession(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password.length < 8) return toast.error('A senha precisa ter pelo menos 8 caracteres.');
    if (password !== confirm) return toast.error('As senhas não coincidem.');
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) return toast.error(errorMessage(error));
    toast.success('Senha alterada!');
    navigate('/dashboard', { replace: true });
  };

  const input = 'w-full bg-slate-950 border border-slate-700 rounded-lg px-4 py-3 text-white outline-none focus:border-red-500';

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-red-950 via-slate-950 to-black p-4">
      <div className="bg-slate-900/80 border border-red-900/40 rounded-2xl p-10 w-full max-w-md">
        <KeyRound className="w-10 h-10 text-red-400 mb-4" />
        <h1 className="text-2xl font-bold text-white mb-6">Nova senha</h1>

        {hasSession === null && <p className="text-slate-400">Verificando o link...</p>}

        {hasSession === false && (
          <>
            <p className="text-slate-300 mb-4">Este link expirou ou já foi usado. Peça um novo em "Esqueci minha senha".</p>
            <Link to="/login" className="text-red-400 hover:text-red-300">Voltar ao login</Link>
          </>
        )}

        {hasSession && (
          <form onSubmit={handleSubmit} className="grid gap-4">
            <input type="password" className={input} placeholder="Nova senha (mínimo 8 caracteres)" value={password}
              onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} required autoFocus />
            <input type="password" className={input} placeholder="Repita a nova senha" value={confirm}
              onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" minLength={8} required />
            <button disabled={saving} className="bg-red-600 hover:bg-red-500 text-white font-bold py-3 rounded-lg transition disabled:opacity-50">
              {saving ? 'Salvando...' : 'Salvar nova senha'}
            </button>
            <Link to="/dashboard" className="text-center text-sm text-slate-400 hover:text-white">Agora não</Link>
          </form>
        )}
      </div>
    </div>
  );
}
