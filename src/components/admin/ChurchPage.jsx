import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, LogIn } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { setArea } from '../../lib/area';
import { churchBadge } from '../../lib/admin';
import { formatDateTime } from '../../lib/audit';
import { ROLE_LABELS, formatDate, formatPrice, functionError, planDiffCents } from '../../lib/saas';
import { useAuth } from '../../hooks/useAuth';
import AuditList from '../AuditList';
import Modal from '../Modal';
import PlanChangesAdmin from '../PlanChangesAdmin';

const card = 'bg-slate-800/60 border border-slate-700 rounded-2xl p-5';
const btn = 'px-3 py-2 rounded-lg text-sm font-semibold transition disabled:opacity-50 bg-slate-700 hover:bg-slate-600 text-white';
const field = 'bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm outline-none focus:border-red-500';
const USAGE = { eventos: 'Eventos', escalas: 'Escalas', grupos: 'Grupos', videos: 'Vídeos' };

function Info({ label, children }) {
  return <div><dt className="text-xs text-slate-500">{label}</dt><dd className="text-sm text-slate-200 mt-0.5 break-words">{children}</dd></div>;
}

function TrashModal({ church, onClose, onDone }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc('admin_trash_church', { p_church: church.id, p_name: typed });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success('Igreja na lixeira por 30 dias.');
    onDone();
  };
  return (
    <Modal title="Excluir igreja" onClose={onClose}>
      <form onSubmit={submit} className="p-4 md:p-5 grid gap-4">
        <p className="text-sm text-slate-300">
          A igreja fica 30 dias na lixeira, só para leitura, e o pastor é avisado. Depois disso os dados dela são apagados e não há como recuperar.
        </p>
        <label className="grid gap-1 text-sm text-slate-300">
          <span>Para confirmar, digite <b className="text-white">{church.name}</b></span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus className={field} />
        </label>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className={btn}>Cancelar</button>
          <button disabled={busy || typed.trim() !== church.name.trim()} className="px-4 py-2 rounded-lg text-sm font-bold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white">Mover para a lixeira</button>
        </div>
      </form>
    </Modal>
  );
}

export default function ChurchPage({ church, plans, changes, help, onBack, onChange }) {
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const [detail, setDetail] = useState(null);
  const [doc, setDoc] = useState(null);
  const [busy, setBusy] = useState(false);
  const [trashing, setTrashing] = useState(false);
  const badge = churchBadge(church);
  const deleted = Boolean(church.deletes_at);

  const load = useCallback(async () => {
    const [{ data, error }, { data: docs }] = await Promise.all([
      supabase.rpc('admin_church', { p_church: church.id }),
      supabase.rpc('admin_billing_docs'),
    ]);
    if (error) return toast.error(error.message);
    setDetail(data);
    setDoc((docs ?? []).find((d) => d.church_id === church.id)?.masked ?? null);
  }, [church.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  const reload = () => { load(); onChange(); };
  const run = async (promise, message) => {
    setBusy(true);
    const { error } = await promise;
    setBusy(false);
    if (error) { toast.error(await functionError(error)); return false; }
    if (message) toast.success(message);
    reload();
    return true;
  };

  const enter = async () => {
    if (!await run(supabase.rpc('admin_start_support', { p_church: church.id }))) return;
    setArea('igreja');
    await refreshProfile();
    navigate('/dashboard');
  };

  const updateSubscription = (patch, message) => run(supabase.from('church_subscriptions').update(patch).eq('church_id', church.id), message);
  const updateChurch = (patch, message) => run(supabase.from('churches').update(patch).eq('id', church.id), message);

  // Estende/encurta o teste a partir do fim atual (ou de hoje, se já venceu).
  const shiftTrial = (days) => {
    const base = church.trial_ends_at && new Date(church.trial_ends_at) > new Date() ? new Date(church.trial_ends_at) : new Date();
    base.setDate(base.getDate() + days);
    updateSubscription({ status: 'trialing', trial_ends_at: base.toISOString() }, `Teste até ${base.toLocaleDateString('pt-BR')}`);
  };
  const setTrialDate = (value) => value
    && updateSubscription({ status: 'trialing', trial_ends_at: new Date(`${value}T23:59:59`).toISOString() }, 'Data do teste definida');

  const toggleCourtesy = () => {
    if (church.status === 'courtesy') {
      updateSubscription({ status: 'trialing', trial_ends_at: new Date(Date.now() + 7 * 86400000).toISOString() }, 'Cortesia removida: 7 dias de teste para regularizar');
    } else if (window.confirm(`Liberar ${church.name} como cortesia (sem cobrança, sem prazo)?`)) {
      updateSubscription({ status: 'courtesy' }, 'Igreja liberada como cortesia');
    }
  };

  const changeDoc = () => {
    const value = window.prompt(`Novo CPF ou CNPJ de cobrança de ${church.name}.\nConfirme antes que o documento é mesmo da igreja ou do responsável.`);
    if (value) run(supabase.rpc('admin_set_billing_doc', { target_church: church.id, new_doc: value }), 'Documento corrigido. O Asaas é atualizado na próxima assinatura ou troca de plano.');
  };

  // Troca o plano na hora; se ficar mais caro, a diferença aparece na página para cobrar ou dispensar.
  const changePlan = (planId) => {
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return;
    const diff = planDiffCents(church.price_cents ?? 0, plan.price_cents, church.current_period_end);
    if (!window.confirm(`Mudar ${church.name} de ${church.plan_name} para ${plan.name}?\n\nVale agora. A próxima mensalidade será de ${formatPrice(plan.price_cents)}.${
      diff > 0 ? `\nDiferença sugerida deste mês: ${formatPrice(diff)} (você decide se cobra).` : ''}`)) return;
    run(supabase.functions.invoke('asaas-admin', { body: { action: 'change_plan', church_id: church.id, plan_id: planId } }), `Agora no plano ${plan.name}.`);
  };

  const rename = () => {
    const name = window.prompt('Novo nome da igreja:', church.name)?.trim();
    if (name && name !== church.name) updateChurch({ name }, 'Nome alterado');
  };
  const togglePause = () => {
    if (!church.paused && !window.confirm(`Pausar ${church.name}? A igreja só vai conseguir ler os dados, sem editar. A cobrança no Asaas não é cancelada.`)) return;
    updateChurch({ is_active: church.paused }, church.paused ? 'Igreja reativada' : 'Igreja pausada');
  };
  const toggleTest = () => {
    if (!church.is_test && !window.confirm(`Marcar ${church.name} como igreja de teste?\n\nUse só se todas as contas dela forem de teste: você poderá entrar sem pedir permissão. O pastor será avisado.`)) return;
    run(supabase.rpc('admin_set_test_church', { p_church: church.id, p_test: !church.is_test }), church.is_test ? 'Não é mais de teste' : 'Marcada como igreja de teste');
  };

  const canChangePlan = church.status === 'active' && church.has_asaas && new Date(church.current_period_end) > new Date();
  const canEnter = !deleted && (church.is_test || church.support_until);

  return (
    <div className="grid gap-5">
      <div>
        <button type="button" onClick={onBack} className="flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-3"><ArrowLeft className="w-4 h-4" /> Todas as igrejas</button>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-bold text-white break-words min-w-0">{church.name}</h2>
          <span className={`text-xs px-2 py-0.5 rounded-full border ${badge.tone}`}>{badge.label}</span>
          {church.is_test && <span className="text-xs px-2 py-0.5 rounded-full border border-slate-600 text-slate-300">De teste</span>}
        </div>
      </div>

      {deleted ? (
        <section className="rounded-2xl border border-red-800 bg-red-950/40 p-5 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-red-100">Esta igreja será apagada de vez em <b>{formatDate(church.deletes_at)}</b>.</p>
          <button type="button" disabled={busy} onClick={() => run(supabase.rpc('admin_restore_church', { p_church: church.id }), 'Igreja restaurada')} className={btn}>Restaurar igreja</button>
        </section>
      ) : (
        <section className={card}>
          <h3 className="font-bold text-white mb-1">Suporte</h3>
          <p className="text-sm text-slate-400 mb-4">
            {church.is_test ? 'Igreja de teste: você pode entrar sem pedir permissão.'
              : church.support_until ? `A igreja permitiu sua entrada até ${formatDateTime(church.support_until)}.`
                : 'Para entrar, peça ao pastor para abrir Suporte no menu do app e tocar em Permitir.'}
          </p>
          <button type="button" onClick={enter} disabled={busy || !canEnter} className="flex items-center gap-2 bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:hover:bg-red-600 text-white font-bold px-4 py-2.5 rounded-lg text-sm">
            <LogIn className="w-4 h-4" /> Entrar na igreja
          </button>
        </section>
      )}

      <section className={card}>
        <h3 className="font-bold text-white mb-3">Pedidos de ajuda</h3>
        {help}
      </section>

      <section className={card}>
        <h3 className="font-bold text-white mb-4">Assinatura</h3>
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
          <Info label="Plano">
            {canChangePlan ? (
              <select value={church.plan_id ?? ''} disabled={busy} onChange={(e) => changePlan(e.target.value)} aria-label="Plano" className={`${field} w-full`}>
                {!church.plan_id && <option value="">—</option>}
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            ) : (church.plan_name ?? '—')}
          </Info>
          <Info label="Membros">{church.members}{church.member_limit ? ` de ${church.member_limit}` : ''}</Info>
          <Info label="Teste até">{formatDate(church.trial_ends_at)}</Info>
          <Info label="Pago até">{formatDate(church.current_period_end)}</Info>
          <Info label="CPF ou CNPJ de cobrança">{doc ?? '—'}{' '}<button type="button" onClick={changeDoc} className="text-red-400 hover:text-red-300 underline text-xs">Corrigir</button></Info>
          <Info label="Criada em">{formatDate(church.created_at)}</Info>
          <Info label="Último uso">{church.last_used_at ? formatDateTime(church.last_used_at) : 'Nunca'}</Info>
        </dl>
        {!deleted && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-full text-xs text-slate-500">Ajustar o teste grátis</span>
            <button type="button" disabled={busy} onClick={() => shiftTrial(-7)} className={btn}>−7 dias</button>
            <button type="button" disabled={busy} onClick={() => shiftTrial(7)} className={btn}>+7 dias</button>
            <button type="button" disabled={busy} onClick={() => shiftTrial(30)} className={btn}>+30 dias</button>
            <input type="date" disabled={busy} onChange={(e) => setTrialDate(e.target.value)} aria-label="Definir a data do fim do teste" className={field} />
            <button type="button" disabled={busy} onClick={toggleCourtesy} className={btn}>{church.status === 'courtesy' ? 'Tirar cortesia' : 'Dar cortesia'}</button>
          </div>
        )}
        {changes.length > 0 && <PlanChangesAdmin changes={changes} onDone={reload} />}
      </section>

      <div className="grid md:grid-cols-2 gap-5">
        <section className={card}>
          <h3 className="font-bold text-white mb-3">Liderança</h3>
          <ul className="grid gap-3">
            {detail?.leaders.map((l) => (
              <li key={l.id} className="text-sm min-w-0">
                <p className="text-slate-200 break-words">{l.name || 'Sem nome'} <span className="text-slate-500">· {ROLE_LABELS[l.role] ?? l.role}</span></p>
                <p className="text-slate-400 break-all">{l.email}</p>
              </li>
            ))}
            {detail?.leaders.length === 0 && <li className="text-sm text-amber-300">Sem responsável. Crie a conta do pastor na aba Contas.</li>}
          </ul>
        </section>
        <section className={card}>
          <h3 className="font-bold text-white mb-3">Uso do app</h3>
          <dl className="grid grid-cols-2 gap-4">
            {Object.entries(USAGE).map(([key, label]) => <Info key={key} label={label}>{detail?.usage[key] ?? '…'}</Info>)}
          </dl>
        </section>
      </div>

      <section className={card}>
        <h3 className="font-bold text-white mb-2">Histórico</h3>
        <AuditList items={detail?.history ?? []} />
      </section>

      {!deleted && (
        <section className={card}>
          <h3 className="font-bold text-white mb-4">Ajustes da igreja</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={rename} className={btn}>Mudar nome</button>
            <button type="button" disabled={busy} onClick={togglePause} className={btn}>{church.paused ? 'Reativar' : 'Pausar'}</button>
            <button type="button" disabled={busy} onClick={toggleTest} className={btn}>{church.is_test ? 'Não é mais de teste' : 'Marcar como de teste'}</button>
            <button type="button" disabled={busy} onClick={() => setTrashing(true)} className="px-3 py-2 rounded-lg text-sm font-semibold border border-red-800 text-red-300 hover:bg-red-950">Excluir igreja</button>
          </div>
        </section>
      )}
      {trashing && <TrashModal church={church} onClose={() => setTrashing(false)} onDone={() => { setTrashing(false); reload(); }} />}
    </div>
  );
}
