import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { HELP_KINDS } from '../lib/help';
import Modal from './Modal';

const field = 'bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm outline-none focus:border-red-500 w-full';

// canAllow: falso quando o suporte já pode entrar ou a igreja está desativada.
export default function HelpForm({ canAllow, onClose, onSent }) {
  const [form, setForm] = useState({ kind: 'problema', subject: '', body: '', allow: false });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc('help_open', {
      p_kind: form.kind, p_subject: form.subject, p_body: form.body, p_allow_support: canAllow && form.allow,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success('Pedido enviado. Avisaremos quando houver resposta.');
    onSent();
  };

  return (
    <Modal title="Pedir ajuda" onClose={onClose}>
      <form onSubmit={submit} className="p-4 md:p-5 grid gap-4">
        <label className="grid gap-1 text-sm text-slate-300">Sobre o que é?
          <select value={form.kind} onChange={set('kind')} className={field}>
            {Object.entries(HELP_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-slate-300">Assunto
          <input value={form.subject} onChange={set('subject')} required minLength={3} maxLength={80} placeholder="Ex.: a escala de domingo não aparece" className={field} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">O que aconteceu?
          <textarea value={form.body} onChange={set('body')} required rows={5} maxLength={2000} placeholder="Em qual tela foi e o que você esperava ver" className={field} />
          <span className="text-xs text-slate-500">Não escreva senhas nem dados pessoais dos membros.</span>
        </label>
        {canAllow && (
          <label className="flex items-start gap-3 text-sm text-slate-300">
            <input type="checkbox" checked={form.allow} onChange={set('allow')} className="mt-1 w-4 h-4 accent-red-600" />
            <span>Permitir que o suporte entre na igreja por 24 horas para corrigir</span>
          </label>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-lg text-sm font-semibold bg-slate-700 hover:bg-slate-600 text-white">Cancelar</button>
          <button disabled={busy} className="px-5 py-2.5 rounded-lg text-sm font-bold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white">Enviar pedido</button>
        </div>
      </form>
    </Modal>
  );
}
