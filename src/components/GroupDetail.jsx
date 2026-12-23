import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeft, Check, Clock, MapPin, Pencil, Trash2, UsersRound, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorText } from '../lib/texto';
import { leadersText, mapsLink, whenText } from '../lib/grupos';
import GroupForm from './GroupForm';
import GroupMeetings from './GroupMeetings';

export default function GroupDetail({ group, members, myId, canManage, onBack, onChanged }) {
  const inside = group.my_status === 'ativo';
  const canSeePeople = inside || group.can_lead;
  const [people, setPeople] = useState([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadPeople = useCallback(async () => {
    if (!canSeePeople) return;
    const { data, error } = await supabase.rpc('group_people', { p_group: group.id });
    if (error) return toast.error(errorText(error));
    setPeople(data);
  }, [group.id, canSeePeople]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loadPeople é assíncrono; o setState ocorre após o await
    loadPeople();
  }, [loadPeople]);

  const closeForm = useCallback(() => setEditing(false), []);

  const run = async (fn, args, message) => {
    setBusy(true);
    const { error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) { toast.error(errorText(error)); return false; }
    toast.success(message);
    await onChanged();
    return true;
  };

  const act = async (...args) => { if (await run(...args)) loadPeople(); };
  const leave = () => window.confirm(`Sair do grupo ${group.name}?`) && run('leave_group', { p_group: group.id }, 'Você saiu do grupo.');
  const removeGroup = async () => {
    if (!window.confirm(`Remover o grupo ${group.name}? Participantes e histórico de presença serão apagados, sem volta.`)) return;
    if (await run('delete_group', { p_group: group.id }, 'Grupo removido.')) onBack();
  };
  const removePerson = (p) => window.confirm(`Tirar ${p.full_name} do grupo?`)
    && act('remove_group_member', { p_group: group.id, p_profile: p.id }, 'Pessoa retirada do grupo.');

  const pending = people.filter((p) => p.status === 'pendente');
  const active = people.filter((p) => p.status === 'ativo');
  const available = members.filter((m) => !people.some((p) => p.id === m.id));

  return (
    <div className="grid gap-6 max-w-4xl">
      <div>
        <button onClick={onBack} className="flex items-center gap-2 text-slate-400 hover:text-white mb-4"><ArrowLeft className="w-4 h-4" /> Todos os grupos</button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl md:text-3xl font-bold text-white break-words min-w-0">{group.name}</h1>
          {group.can_lead && (
            <span className="flex gap-2">
              <button onClick={() => setEditing(true)} className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"><Pencil className="w-4 h-4" /> Editar</button>
              {canManage && <button onClick={removeGroup} disabled={busy} aria-label="Remover grupo" className="bg-slate-800 hover:bg-red-950 text-red-400 p-2 rounded-lg"><Trash2 className="w-5 h-5" /></button>}
            </span>
          )}
        </div>
      </div>

      <section className="bg-slate-800/60 border border-slate-700 rounded-2xl p-4 md:p-6 grid gap-3 text-slate-300">
        <p className="flex items-center gap-3"><Clock className="w-4 h-4 shrink-0 text-slate-500" /> {whenText(group)}</p>
        <p className="flex items-center gap-3"><UsersRound className="w-4 h-4 shrink-0 text-slate-500" /> {leadersText(group)}</p>
        {(group.address || group.neighborhood) && (
          <div className="flex items-start gap-3">
            <MapPin className="w-4 h-4 mt-1 shrink-0 text-slate-500" />
            <div className="min-w-0 break-words">
              {[group.address, group.neighborhood].filter(Boolean).join(' · ')}
              {group.address && <a href={mapsLink(`${group.address} ${group.neighborhood ?? ''}`)} target="_blank" rel="noopener noreferrer" className="block text-sm text-red-400 hover:text-red-300">Abrir no mapa</a>}
              {!canSeePeople && <p className="text-sm text-slate-500">O endereço completo aparece quando você fizer parte do grupo.</p>}
            </div>
          </div>
        )}
        {group.description && <p className="whitespace-pre-wrap break-words">{group.description}</p>}
        {!inside && (
          <button disabled={busy} onClick={() => (group.my_status
            ? run('leave_group', { p_group: group.id }, 'Pedido cancelado.')
            : run('join_group', { p_group: group.id }, 'Pedido enviado! Você será avisado quando for aprovado.'))}
            className={`mt-2 sm:justify-self-start px-5 py-3 rounded-lg font-bold disabled:opacity-50 ${group.my_status ? 'bg-slate-700 hover:bg-slate-600 text-white' : 'bg-red-600 hover:bg-red-500 text-white'}`}>
            {group.my_status ? 'Aguardando aprovação · Cancelar pedido' : 'Quero participar'}
          </button>
        )}
        {inside && <button onClick={leave} disabled={busy} className="mt-2 justify-self-start text-sm text-slate-400 hover:text-white underline">Sair do grupo</button>}
      </section>

      {pending.length > 0 && (
        <section className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 md:p-6">
          <h2 className="text-lg font-bold text-amber-200 mb-3">Pedidos para participar</h2>
          <ul className="grid gap-3">
            {pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-white break-words min-w-0">{p.full_name ?? 'Sem nome'}</span>
                <span className="flex gap-2">
                  <button disabled={busy} onClick={() => act('add_group_member', { p_group: group.id, p_profile: p.id }, 'Pedido aprovado.')} className="flex items-center gap-1 bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold px-3 py-2 rounded-lg disabled:opacity-50"><Check className="w-4 h-4" /> Aprovar</button>
                  <button disabled={busy} onClick={() => act('remove_group_member', { p_group: group.id, p_profile: p.id }, 'Pedido recusado.')} className="bg-slate-700 hover:bg-slate-600 text-white text-sm font-semibold px-3 py-2 rounded-lg disabled:opacity-50">Recusar</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canSeePeople && (
        <section className="bg-slate-800/60 border border-slate-700 rounded-2xl p-4 md:p-6">
          <h2 className="text-lg font-bold text-white mb-4">Participantes ({active.length})</h2>
          <ul className="divide-y divide-slate-700">
            {active.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2 min-h-12">
                <span className="text-slate-200 break-words min-w-0">
                  {p.full_name ?? 'Sem nome'} {p.role === 'lider' && <span className="ml-1 bg-red-500/20 text-red-300 text-[10px] font-bold px-2 py-0.5 rounded-full">LÍDER</span>}
                </span>
                {group.can_lead && p.id !== myId && (p.role !== 'lider' || canManage) && (
                  <button onClick={() => removePerson(p)} disabled={busy} aria-label={`Tirar ${p.full_name} do grupo`} className="p-2 text-slate-500 hover:text-red-400 shrink-0"><X className="w-4 h-4" /></button>
                )}
              </li>
            ))}
          </ul>
          {group.can_lead && available.length > 0 && (
            <select value="" disabled={busy} aria-label="Adicionar participante"
              onChange={(e) => e.target.value && act('add_group_member', { p_group: group.id, p_profile: e.target.value }, 'Pessoa adicionada e avisada.')}
              className="mt-4 w-full sm:w-auto bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white">
              <option value="">Adicionar participante...</option>
              {available.map((m) => <option key={m.id} value={m.id}>{m.full_name ?? 'Sem nome'}</option>)}
            </select>
          )}
        </section>
      )}

      {group.can_lead && <GroupMeetings groupId={group.id} people={active} onChanged={onChanged} />}

      {editing && <GroupForm group={group} members={members} canManage={canManage} onClose={closeForm} onSaved={() => { closeForm(); onChanged(); loadPeople(); }} />}
    </div>
  );
}
