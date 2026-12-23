import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { setArea } from '../lib/area';
import { useAuth } from '../hooks/useAuth';
import AdminHome from '../components/admin/AdminHome';
import ChurchList from '../components/admin/ChurchList';
import ChurchPage from '../components/admin/ChurchPage';
import AccountsAdmin from '../components/admin/AccountsAdmin';
import PlanChangesAdmin from '../components/PlanChangesAdmin';

const TABS = [['inicio', 'Início'], ['igrejas', 'Igrejas'], ['cobrancas', 'Cobranças'], ['contas', 'Contas']];

// Painel do admin da plataforma. A igreja aberta e a aba ficam no endereço, para o botão voltar funcionar.
export default function DevDashboard() {
  const { profile, support, logout } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const tab = params.get('aba') ?? 'inicio';
  const openId = params.get('igreja');

  const load = useCallback(async () => {
    const [{ data: churches, error }, { data: plans }, { data: changes }] = await Promise.all([
      supabase.rpc('admin_churches'),
      supabase.from('plans').select('*').eq('active', true).order('sort_order'),
      supabase.from('plan_changes')
        .select('*, churches(name), from:plans!plan_changes_from_plan_fkey(name), to:plans!plan_changes_to_plan_fkey(name)')
        .neq('status', 'sem_diferenca').order('created_at', { ascending: false }).limit(200),
    ]);
    if (error) return toast.error(error.message);
    setData({ churches: churches ?? [], plans: plans ?? [], changes: changes ?? [] });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  const open = (id) => setParams({ aba: 'igrejas', igreja: id });
  const church = data?.churches.find((c) => c.id === openId);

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

        <div role="tablist" className="grid grid-cols-4 sm:flex gap-1 mb-6 border-b border-slate-700">
          {TABS.map(([id, title]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setParams({ aba: id })}
              className={`px-1 sm:px-5 py-3 text-sm font-semibold border-b-2 -mb-px transition ${tab === id ? 'border-red-500 text-white' : 'border-transparent text-slate-400 hover:text-white'}`}>
              {title}
            </button>
          ))}
        </div>

        {!data ? <p className="text-slate-500">Carregando...</p>
          : church ? <ChurchPage key={church.id} church={church} plans={data.plans} changes={data.changes.filter((c) => c.church_id === church.id)} onBack={() => setParams({ aba: 'igrejas' })} onChange={load} />
            : tab === 'igrejas' ? <ChurchList churches={data.churches} onOpen={open} onChange={load} />
              : tab === 'cobrancas' ? <PlanChangesAdmin changes={data.changes} onDone={load} />
                : tab === 'contas' ? <AccountsAdmin churches={data.churches} onChange={load} />
                  : <AdminHome churches={data.churches} onOpen={open} />}
      </div>
    </div>
  );
}
