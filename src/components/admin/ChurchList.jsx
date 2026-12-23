import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { churchBadge } from '../../lib/admin';
import { formatDate } from '../../lib/saas';

const normalize = (s) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function ChurchList({ churches, onOpen, onChange }) {
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const found = churches.filter((c) => normalize(c.name).includes(normalize(query.trim())));

  const create = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('churches').insert({ name: name.trim() });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success('Igreja criada. Agora crie a conta do pastor na aba Contas.');
    setName('');
    setAdding(false);
    onChange();
  };

  return (
    <>
      <div className="flex flex-wrap gap-3 mb-4">
        <label className="flex-1 min-w-[200px] flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-3 focus-within:border-red-500">
          <Search className="w-4 h-4 text-slate-500 shrink-0" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar igreja" aria-label="Buscar igreja"
            className="w-full min-w-0 bg-transparent py-2.5 text-white outline-none" />
        </label>
        <button type="button" onClick={() => setAdding(!adding)} className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white font-semibold px-4 py-2.5 rounded-lg text-sm">
          <Plus className="w-4 h-4" /> Nova igreja
        </button>
      </div>

      {adding && (
        <form onSubmit={create} className="flex flex-wrap gap-3 mb-4 bg-slate-800/60 border border-slate-700 rounded-2xl p-4">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da igreja" aria-label="Nome da igreja" required autoFocus
            className="flex-1 min-w-[200px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-white outline-none focus:border-red-500" />
          <button disabled={busy} className="bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-lg text-sm">Criar</button>
        </form>
      )}

      <ul className="grid gap-3">
        {found.map((c) => {
          const badge = churchBadge(c);
          return (
            <li key={c.id}>
              <button type="button" onClick={() => onOpen(c.id)} className="w-full text-left flex items-center gap-3 bg-slate-800/60 border border-slate-700 hover:border-red-500 rounded-2xl p-4 transition">
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white break-words min-w-0">{c.name}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full border ${badge.tone}`}>{badge.label}</span>
                    {c.is_test && <span className="text-xs px-2 py-0.5 rounded-full border border-slate-600 text-slate-300">De teste</span>}
                  </span>
                  <span className="block text-sm text-slate-400 mt-1">
                    {c.plan_name ?? 'Sem plano'} · {c.members}{c.member_limit ? ` de ${c.member_limit}` : ''} {c.members === 1 && !c.member_limit ? 'membro' : 'membros'} · último uso {c.last_used_at ? formatDate(c.last_used_at) : 'nunca'}
                  </span>
                </span>
                <ChevronRight className="w-5 h-5 text-slate-500 shrink-0" />
              </button>
            </li>
          );
        })}
        {found.length === 0 && <li className="text-sm text-slate-500 py-6 text-center">Nenhuma igreja encontrada.</li>}
      </ul>
    </>
  );
}
