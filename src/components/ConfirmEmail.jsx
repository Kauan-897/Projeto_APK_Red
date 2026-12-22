import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { MailCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

const RESEND_WAIT = 60; // segundos; o Supabase recusa reenvios seguidos

// Aviso exibido depois do cadastro (ou de um login com o e-mail ainda não confirmado).
// justSent: o e-mail acabou de sair, então o reenvio começa em espera.
export default function ConfirmEmail({ email, justSent, onBack }) {
  const [wait, setWait] = useState(justSent ? RESEND_WAIT : 0);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const resend = async () => {
    setSending(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email });
    setSending(false);
    if (error) {
      return toast.error(error.status === 429
        ? 'Muitos envios seguidos. Espere alguns minutos e tente de novo.'
        : 'Não foi possível reenviar: ' + error.message);
    }
    setWait(RESEND_WAIT);
    toast.success('E-mail reenviado!');
  };

  return (
    <div role="status">
      <MailCheck className="w-14 h-14 text-red-400 mx-auto mb-4" />
      <h2 className="text-2xl font-bold text-white mb-3">Confirme seu e-mail</h2>
      <p className="text-slate-300">{justSent ? 'Enviamos um link de confirmação para' : 'Falta confirmar o e-mail'}</p>
      <p className="text-white font-semibold break-all mb-4">{email}</p>
      <p className="text-slate-400 text-sm mb-6">
        Abra a mensagem e clique no link para ativar a conta. Se não encontrar, olhe também no spam ou lixo eletrônico.
      </p>
      <button type="button" onClick={onBack}
        className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold transition">
        Já confirmei, quero entrar
      </button>
      <button type="button" onClick={resend} disabled={sending || wait > 0}
        className="mt-4 text-sm text-red-300 hover:text-white disabled:text-slate-500 disabled:cursor-not-allowed">
        {wait > 0 ? `Reenviar e-mail em ${wait} s` : 'Reenviar e-mail'}
      </button>
    </div>
  );
}
