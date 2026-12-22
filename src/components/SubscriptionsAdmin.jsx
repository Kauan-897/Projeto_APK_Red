import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { STATUS_LABELS, daysUntil, formatDate, formatPrice, functionError, planDiffCents } from '../lib/saas';
import PlanChangesAdmin from './PlanChangesAdmin';

// Painel do admin da plataforma: situação de cada igreja e ajuste do teste grátis.
export default function SubscriptionsAdmin() {
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState({});
  const [docs, setDocs] = useState({});
  const [plans, setPlans] = useState([]);
  const [changes, setChanges] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data: subs, error }, { data: profiles }, { data: billing }, { data: planList }, { data: planChanges }] = await Promise.all([
      supabase.from('church_subscriptions').select('*, churches(name), plans(name, member_limit, price_cents)').order('created_at', { ascending: false }),
      supabase.from('profiles').select('church_id'),
      supabase.rpc('admin_billing_docs'),
      supabase.from('plans').select('*').eq('active', true).order('sort_order'),
      supabase.from('plan_changes')
        .select('*, churches(name), from:plans!plan_changes_from_plan_fkey(name), to:plans!plan_changes_to_plan_fkey(name)')
        .neq('status', 'sem_diferenca').order('created_at', { ascending: false }).limit(30),
    ]);
    if (error) return toast.error(error.message);
    setRows(subs ?? []);
    setPlans(planList ?? []);
    setChanges(planChanges ?? []);
    const c = {};
    (profiles ?? []).forEach((p) => { if (p.church_id) c[p.church_id] = (c[p.church_id] ?? 0) + 1; });
    setCounts(c);
    setDocs(Object.fromEntries((billing ?? []).map((b) => [b.church_id, b.masked])));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  const update = async (churchId, patch, msg) => {
    const { error } = await supabase.from('church_subscriptions').update(patch).eq('church_id', churchId);
    if (error) return toast.error(error.message);
    toast.success(msg);
    load();
  };

  // Estende/encurta o teste a partir do fim atual (ou de hoje, se já venceu).
  const shiftTrial = (row, days) => {
    const base = row.trial_ends_at && new Date(row.trial_ends_at) > new Date() ? new Date(row.trial_ends_at) : new Date();
    base.setDate(base.getDate() + days);
    update(row.church_id, { status: 'trialing', trial_ends_at: base.toISOString() },
      `Teste ${days > 0 ? 'estendido' : 'encurtado'} até ${base.toLocaleDateString('pt-BR')}`);
  };

  const setTrialDate = (row, value) => {
    if (!value) return;
    update(row.church_id, { status: 'trialing', trial_ends_at: new Date(`${value}T23:59:59`).toISOString() }, 'Data do teste definida');
  };

  const toggleCourtesy = (row) => {
    if (row.status === 'courtesy') {
      update(row.church_id, { status: 'trialing', trial_ends_at: new Date(Date.now() + 7 * 86400000).toISOString() },
        'Cortesia removida: 7 dias de teste para regularizar');
    } else if (window.confirm(`Liberar ${row.churches?.name} como cortesia (sem cobrança, sem prazo)?`)) {
      update(row.church_id, { status: 'courtesy' }, 'Igreja liberada como cortesia');
    }
  };

  const changeDoc = async (row) => {
    const value = window.prompt(`Novo CPF ou CNPJ de cobrança de ${row.churches?.name}.\nConfirme antes que o documento é mesmo da igreja ou do responsável.`);
    if (!value) return;
    const { error } = await supabase.rpc('admin_set_billing_doc', { target_church: row.church_id, new_doc: value });
    if (error) return toast.error(error.message);
    toast.success('Documento corrigido. O Asaas é atualizado na próxima assinatura ou troca de plano.');
    load();
  };

  // Troca o plano na hora; se ficar mais caro, a diferença aparece abaixo para cobrar ou dispensar.
  const changePlan = async (row, planId) => {
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return;
    const diff = planDiffCents(row.plans?.price_cents ?? 0, plan.price_cents, row.current_period_end);
    if (!window.confirm(`Mudar ${row.churches?.name} de ${row.plans?.name} para ${plan.name}?\n\nVale agora. A próxima mensalidade será de ${formatPrice(plan.price_cents)}.${
      diff > 0 ? `\nDiferença sugerida deste mês: ${formatPrice(diff)} (você decide se cobra).` : ''}`)) return;
    setBusy(true);
    const { error } = await supabase.functions.invoke('asaas-admin', { body: { action: 'change_plan', church_id: row.church_id, plan_id: planId } });
    setBusy(false);
    if (error) return toast.error(await functionError(error));
    toast.success(`${row.churches?.name} agora está no plano ${plan.name}.`);
    load();
  };

  const canChangePlan = (r) => r.status === 'active' && r.asaas_subscription_id && new Date(r.current_period_end) > new Date();

  const btn = 'px-2 py-1 rounded-md text-xs font-semibold transition';

  return (
    <div className="bg-slate-800 p-6 rounded-xl border border-slate-700">
      <h3 className="text-xl font-bold mb-1 text-white">Assinaturas das igrejas</h3>
      <p className="text-slate-400 text-sm mb-4">Estenda ou encurte o teste grátis de cada igreja, ou libere como cortesia.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-300">
          <thead className="bg-slate-900 text-slate-400 text-xs uppercase">
            <tr>
              <th className="px-3 py-3">Igreja</th>
              <th className="px-3 py-3">Situação</th>
              <th className="px-3 py-3">Plano</th>
              <th className="px-3 py-3">Membros</th>
              <th className="px-3 py-3">Cobrança</th>
              <th className="px-3 py-3">Teste até</th>
              <th className="px-3 py-3">Pago até</th>
              <th className="px-3 py-3">Ajustar teste</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const left = daysUntil(r.trial_ends_at);
              return (
                <tr key={r.church_id} className="border-b border-slate-700">
                  <td className="px-3 py-3 text-white font-medium">{r.churches?.name}</td>
                  <td className="px-3 py-3">{STATUS_LABELS[r.status]}</td>
                  <td className="px-3 py-3">
                    {canChangePlan(r) ? (
                      <select value={r.plan_id ?? ''} disabled={busy} onChange={(e) => changePlan(r, e.target.value)}
                        aria-label={`Plano de ${r.churches?.name}`}
                        className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs text-white">
                        {!r.plan_id && <option value="">—</option>}
                        {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    ) : (r.plans?.name ?? '—')}
                  </td>
                  <td className="px-3 py-3">{counts[r.church_id] ?? 0}{r.plans?.member_limit ? ` / ${r.plans.member_limit}` : ''}</td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {docs[r.church_id] ?? '—'}{' '}
                    <button onClick={() => changeDoc(r)} className="text-xs text-red-400 hover:text-red-300 underline">Corrigir</button>
                  </td>
                  <td className="px-3 py-3">
                    {formatDate(r.trial_ends_at)}
                    {r.status === 'trialing' && left !== null && (
                      <span className={`ml-1 text-xs ${left > 0 ? 'text-slate-500' : 'text-red-400'}`}>({left > 0 ? `${left}d` : 'vencido'})</span>
                    )}
                  </td>
                  <td className="px-3 py-3">{formatDate(r.current_period_end)}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button onClick={() => shiftTrial(r, -7)} className={`${btn} bg-slate-700 hover:bg-slate-600`}>−7d</button>
                      <button onClick={() => shiftTrial(r, 7)} className={`${btn} bg-slate-700 hover:bg-slate-600`}>+7d</button>
                      <button onClick={() => shiftTrial(r, 30)} className={`${btn} bg-slate-700 hover:bg-slate-600`}>+30d</button>
                      <input type="date" onChange={(e) => setTrialDate(r, e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs text-white" title="Definir data exata" />
                      <button onClick={() => toggleCourtesy(r)}
                        className={`${btn} ${r.status === 'courtesy' ? 'bg-amber-700 hover:bg-amber-600' : 'bg-emerald-800 hover:bg-emerald-700'}`}>
                        {r.status === 'courtesy' ? 'Tirar cortesia' : 'Cortesia'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan="8" className="px-3 py-6 text-center text-slate-500">Nenhuma igreja.</td></tr>}
          </tbody>
        </table>
      </div>
      <PlanChangesAdmin changes={changes} onDone={load} />
    </div>
  );
}
