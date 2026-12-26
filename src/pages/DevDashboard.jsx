import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { setArea } from '../lib/area';
import { waitingSupport } from '../lib/help';
import { useAuth } from '../hooks/useAuth';
import { useNotifications } from '../hooks/useNotifications';
import AdminHome from '../components/admin/AdminHome';
import ChurchList from '../components/admin/ChurchList';
import ChurchPage from '../components/admin/ChurchPage';
import AccountsAdmin from '../components/admin/AccountsAdmin';
import NoticesAdmin from '../components/admin/NoticesAdmin';
import HelpRequests from '../components/HelpRequests';
import PlanChangesAdmin from '../components/PlanChangesAdmin';

const TABS = [['inicio', 'Início'], ['igrejas', 'Igrejas'], ['ajuda', 'Ajuda'], ['avisos', 'Avisos'], ['cobrancas', 'Cobranças'], ['contas', 'Contas']];

// Painel do admin da plataforma. A igreja aberta e a aba ficam no endereço, para o botão voltar funcionar.
export default function DevDashboard() {
  const { profile, support, logout } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const tab = params.get('aba') ?? 'inicio';
  const openId = params.get('igreja');
  // Chegou aviso novo (ex.: pedido de ajuda): o painel se atualiza sozinho.
  const { items } = useNotifications({ limit: 1 });
  const lastNotice = items[0]?.id;

  const load = useCallback(async () => {
    const [{ data: churches, error }, { data: plans }, { data: changes }, { data: help, error: e2 }] = await Promise.all([
      supabase.rpc('admin_churches'),
      supabase.from('plans').select('*').eq('active', true).order('sort_order'),
      supabase.from('plan_changes')
        .select('*, churches(name), from:plans!plan_changes_from_plan_fkey(name), to:plans!plan_changes_to_plan_fkey(name)')
        .neq('status', 'sem_diferenca').order('created_at', { ascending: false }).limit(200),
      supabase.rpc('help_list'),
    ]);
    if (error ?? e2) return toast.error((error ?? e2).message);
    const waiting = waitingSupport(help);
    setData({ help, waiting: waiting.length, churches: (churches ?? []).map((c) => ({ ...c, help_waiting: waiting.filter((r) => r.church_id === c.id).length })), plans: plans ?? [], changes: changes ?? [] });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load, lastNotice]);

  const open = (id) => setParams({ aba: 'igrejas', igreja: id });
  const church = data?.churches.find((c) => c.id === openId);
  // A conversa abre por cima da aba Ajuda ou da página da igreja, sem sair de onde está.
  const openRequest = (id) => setParams({ ...(church ? { aba: 'igrejas', igreja: church.id } : { aba: 'ajuda' }), ...(id && { pedido: id }) });
  const helpProps = { isSupport: true, openId: params.get('pedido'), onOpen: openRequest, onChange: load };

  return (
    <div className="min-h-dvh bg-[#0f172a] text-slate-300">
      <div className="max-w-6xl mx-auto p-4 md:p-8">
        <header className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h1 className="text-2xl md:text-3xl font-bold text-white">Painel do administrador</h1>
          <div className="flex gap-2">
            {profile?.church_id && (
              <button type="button" onClick={() => { setArea('igreja'); navigate('/dashboard'); }} className="px-4 py-2 bg-slate-800 rounded-lg hover:bg-slate-700 text-sm font-medium">
                {support ? `Voltar para ${support.church_name}` : 'Ir para minha igreja'}
              </button>
            )}
            <button type="button" onClick={logout} className="px-4 py-2 bg-slate-800 rounded-lg hover:bg-slate-700 text-sm font-medium">Sair</button>
          </div>
        </header>

        <div role="tablist" className="flex justify-between sm:justify-start sm:gap-1 mb-6 border-b border-slate-700 overflow-x-auto overflow-y-hidden">
          {TABS.map(([id, title]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setParams({ aba: id })}
              className={`shrink-0 px-1 sm:px-5 py-3 text-[13px] sm:text-sm font-semibold border-b-2 transition ${tab === id ? 'border-red-500 text-white' : 'border-transparent text-slate-400 hover:text-white'}`}>
              {title}{id === 'ajuda' && data?.waiting > 0 && <span className="ml-1 bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full" aria-label={`${data.waiting} esperando resposta`}>{data.waiting}</span>}
            </button>
          ))}
        </div>

        {!data ? <p className="text-slate-500">Carregando...</p>
          : church ? <ChurchPage key={church.id} church={church} plans={data.plans} changes={data.changes.filter((c) => c.church_id === church.id)}
            help={<HelpRequests {...helpProps} requests={data.help.filter((r) => r.church_id === church.id)} empty="Esta igreja ainda não pediu ajuda." />} onBack={() => setParams({ aba: 'igrejas' })} onChange={load} />
            : tab === 'igrejas' ? <ChurchList churches={data.churches} onOpen={open} onChange={load} />
              : tab === 'ajuda' ? (
                <HelpRequests {...helpProps} requests={data.help} empty="Nenhum pedido de ajuda. Quando um pastor escrever, aparece aqui."
                  extra={(r) => <button type="button" onClick={() => open(r.church_id)} className="text-sm text-red-400 hover:text-red-300 underline">Abrir página da igreja</button>} />
              ) : tab === 'avisos' ? <NoticesAdmin />
                : tab === 'cobrancas' ? <PlanChangesAdmin changes={data.changes} onDone={load} />
                : tab === 'contas' ? <AccountsAdmin churches={data.churches} onChange={load} />
                  : <AdminHome churches={data.churches} onOpen={open} />}
      </div>
    </div>
  );
}
