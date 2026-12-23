import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../../lib/supabase';
import { generateTempPassword } from '../../lib/password';
import { ROLE_LABELS } from '../../lib/saas';

const field = 'w-full min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-white text-sm outline-none focus:border-red-500';
const label = 'grid gap-1 content-start min-w-0 text-sm text-slate-300';
const EMPTY = { name: '', email: '', role: 'pastor', church: '' };

// Contas de liderança e contas sem igreja. Membros aparecem só em modo suporte.
export default function AccountsAdmin({ churches, onChange }) {
  const [accounts, setAccounts] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [created, setCreated] = useState(null); // conta recém-criada, com a senha provisória
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_profiles');
    if (error) return toast.error(error.message);
    setAccounts(data ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    const password = generateTempPassword();
    const { error } = await supabase.rpc('admin_create_user', {
      new_email: form.email, new_password: password, new_fullname: form.name, new_role: form.role, new_church_id: form.church,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    setCreated({ email: form.email, password });
    setForm(EMPTY);
    load();
    onChange();
  };

  return (
    <div className="grid gap-5">
      <section className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5">
        <h2 className="font-bold text-white mb-1">Criar conta</h2>
        <p className="text-sm text-slate-400 mb-4">Para igrejas novas, sem responsável, e igrejas de teste. Nas outras, o pastor convida as pessoas pelo app.</p>
        <form onSubmit={create} className="grid sm:grid-cols-2 gap-4">
          <label className={label}>Nome completo<input value={form.name} onChange={set('name')} required className={field} /></label>
          <label className={label}>E-mail<input type="email" value={form.email} onChange={set('email')} required className={field} /></label>
          <label className={label}>Igreja
            <select value={form.church} onChange={set('church')} required className={field}>
              <option value="">Escolha</option>
              {churches.filter((c) => !c.deletes_at).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className={label}>Cargo
            <select value={form.role} onChange={set('role')} className={field}>
              {['pastor', 'admin', 'supervisor', 'lider_homem', 'lider_mulher', 'membro'].map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
          <button disabled={busy} className="sm:col-span-2 justify-self-start bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-lg text-sm">Criar conta</button>
        </form>
        {created && (
          <div className="mt-4 rounded-lg border border-emerald-800 bg-emerald-950/50 p-4 text-sm text-emerald-100 break-words">
            Conta <b>{created.email}</b> criada. Senha provisória: <b className="font-mono select-all">{created.password}</b>
            <p className="text-emerald-300/80 mt-1">Anote agora: ela não aparece de novo. Peça para a pessoa trocar no primeiro acesso.</p>
          </div>
        )}
      </section>

      <section className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5">
        <h2 className="font-bold text-white mb-1">Líderes e contas sem igreja</h2>
        <p className="text-sm text-slate-400 mb-3">Os membros de cada igreja só aparecem quando você entra nela em modo suporte.</p>
        <ul className="divide-y divide-slate-700">
          {accounts.map((a) => (
            <li key={a.id} className="py-3 text-sm md:flex md:items-center md:gap-4">
              <p className="text-slate-200 md:flex-1 min-w-0 break-words">{a.full_name || 'Sem nome'}<span className="block text-slate-400 break-all">{a.email}</span></p>
              <p className="text-slate-400 md:w-72 break-words">{ROLE_LABELS[a.role] ?? a.role} · {a.church_name ?? 'sem igreja'}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
