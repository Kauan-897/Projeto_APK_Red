import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clock, MapPin, Plus, Search, UsersRound } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import Sidebar from '../components/Sidebar';
import GroupDetail from '../components/GroupDetail';
import GroupForm from '../components/GroupForm';
import { brDate, leadersText, whenText } from '../lib/grupos';
import { normalize } from '../lib/texto';

const MANAGERS = ['pastor', 'admin', 'supervisor', 'desenvolvedor'];

function GroupCard({ group, onOpen }) {
  const badge = group.my_role === 'lider' ? 'Você lidera' : group.my_status === 'ativo' ? 'Você participa' : group.my_status === 'pendente' ? 'Pedido enviado' : null;
  return (
    <li>
      <button onClick={onOpen} className="w-full h-full text-left bg-slate-800 border border-slate-700 hover:border-slate-500 rounded-2xl p-5 flex flex-col gap-2 text-sm text-slate-400 transition">
        <span className="flex items-start justify-between gap-2 w-full">
          <span className="font-bold text-white text-lg break-words min-w-0">{group.name}</span>
          {badge && <span className="bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold px-2 py-1 rounded-full shrink-0">{badge}</span>}
        </span>
        <span className="flex items-center gap-2"><Clock className="w-4 h-4 shrink-0" /> {whenText(group)}</span>
        {group.neighborhood && <span className="flex items-center gap-2"><MapPin className="w-4 h-4 shrink-0" /> <span className="break-words min-w-0">{group.neighborhood}</span></span>}
        <span className="flex items-center gap-2"><UsersRound className="w-4 h-4 shrink-0" /> <span className="break-words min-w-0">{leadersText(group)} · {group.members} {group.members === 1 ? 'participante' : 'participantes'}</span></span>
        {group.can_lead && (
          <span className="mt-auto pt-3 border-t border-slate-700 w-full flex flex-wrap gap-x-4 gap-y-1">
            {group.pending > 0 && <span className="text-amber-300 font-semibold">{group.pending} {group.pending === 1 ? 'pedido' : 'pedidos'}</span>}
            <span>Frequência: <b className="text-slate-200">{group.attendance === null ? '—' : `${group.attendance}%`}</b></span>
            <span>Último encontro: <b className="text-slate-200">{brDate(group.last_meeting)}</b></span>
          </span>
        )}
      </button>
    </li>
  );
}

export default function GroupsPage() {
  const { profile } = useAuth();
  const canManage = Boolean(profile?.church_id) && MANAGERS.includes(profile?.role);
  const [groups, setGroups] = useState(null); // null = carregando
  const [members, setMembers] = useState([]);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  // O grupo aberto fica no endereço: os avisos levam direto a ele.
  const [params, setParams] = useSearchParams();
  const openId = params.get('grupo');

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('church_groups');
    setFailed(Boolean(error));
    if (!error) setGroups(data);
  }, []);

  const canPick = canManage || (groups ?? []).some((g) => g.can_lead);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);
  // A lista de membros só é buscada por quem pode adicionar pessoas.
  useEffect(() => {
    if (canPick) supabase.rpc('church_members').then(({ data }) => setMembers(data ?? []));
  }, [canPick]);

  const closeForm = useCallback(() => setCreating(false), []);
  const open = (id) => setParams({ grupo: id });
  const back = () => setParams({}, { replace: true });

  const current = groups?.find((g) => g.id === openId);
  if (current) {
    return (
      <Sidebar>
        <GroupDetail key={current.id} group={current} members={members} myId={profile?.id} canManage={canManage} onBack={back} onChanged={load} />
      </Sidebar>
    );
  }

  const term = normalize(search.trim());
  const shown = (groups ?? []).filter((g) => !term || normalize(`${g.name} ${g.neighborhood ?? ''} ${whenText(g)} ${leadersText(g)}`).includes(term));
  const mine = shown.filter((g) => g.my_status);
  const others = shown.filter((g) => !g.my_status);
  const list = (items) => <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-6">{items.map((g) => <GroupCard key={g.id} group={g} onOpen={() => open(g.id)} />)}</ul>;

  return (
    <Sidebar>
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-white mb-1">Pequenos Grupos</h1>
          <p className="text-slate-400">Encontre um grupo perto de você</p>
        </div>
        {canManage && (
          <button onClick={() => setCreating(true)} className="flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 text-white font-bold px-4 py-3 sm:py-2 rounded-lg transition">
            <Plus className="w-4 h-4" /> Novo grupo
          </button>
        )}
      </div>

      {groups?.length > 0 && (
        <label className="flex items-center gap-3 bg-slate-800 border border-slate-700 rounded-lg px-4 mb-6 max-w-md">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome, bairro, dia ou líder" aria-label="Pesquisar grupos" className="w-full bg-transparent py-3 text-white outline-none" />
        </label>
      )}
      {openId && groups && <p className="mb-6 text-sm text-amber-300">Este grupo não existe mais.</p>}

      {failed ? (
        <div className="text-slate-400">Não foi possível carregar os grupos. <button onClick={load} className="text-red-400 underline">Tentar de novo</button></div>
      ) : groups === null ? (
        <p className="text-slate-400">Carregando grupos...</p>
      ) : shown.length === 0 ? (
        <div className="py-16 px-4 flex flex-col items-center text-center text-slate-400 border border-dashed border-slate-700 rounded-2xl">
          <UsersRound className="w-12 h-12 mb-4 opacity-40" />
          <p className="font-bold text-white">{groups.length ? 'Nenhum grupo encontrado' : 'Nenhum grupo criado ainda'}</p>
        </div>
      ) : (
        <>
          {mine.length > 0 && <section className="mb-8"><h2 className="text-lg font-semibold text-white mb-4">Meus grupos</h2>{list(mine)}</section>}
          {others.length > 0 && <section>{mine.length > 0 && <h2 className="text-lg font-semibold text-white mb-4">Outros grupos</h2>}{list(others)}</section>}
        </>
      )}

      {creating && <GroupForm members={members} canManage onClose={closeForm} onSaved={async (id) => { closeForm(); await load(); open(id); }} />}
    </Sidebar>
  );
}
