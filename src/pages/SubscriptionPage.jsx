import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ExternalLink, Lock } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import Sidebar from '../components/Sidebar';
import { STATUS_LABELS, daysUntil, formatDate, formatPrice } from '../lib/saas';
import { isValidCpfOrCnpj } from '../lib/documentos';
import DocumentField from '../components/DocumentField';

export default function SubscriptionPage() {
  const { profile, access, refreshProfile } = useAuth();
  const canManage = ['pastor', 'admin'].includes(profile?.role);
  const [plans, setPlans] = useState([]);
  const [selected, setSelected] = useState(null);
  const [doc, setDoc] = useState('');
  const [loading, setLoading] = useState(false);
  // Documento de cobrança: { locked, masked }. Depois de definido, não muda pelo app.
  const [billing, setBilling] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [invoiceUrl, setInvoiceUrl] = useState(null);

  // No celular o formulário fica abaixo dos planos: leva a tela até ele.
  const formRef = useRef(null);
  useEffect(() => {
    if (selected) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selected]);

  const loadBilling = async () => {
    const { data, error } = await supabase.rpc('my_billing_doc');
    if (error) return toast.error('Não foi possível carregar os dados de cobrança. Recarregue a página.');
    setBilling(data);
  };

  useEffect(() => {
    refreshProfile();
    supabase.from('plans').select('*').eq('active', true).order('sort_order').then(({ data }) => setPlans(data ?? []));
    if (canManage) loadBilling();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carrega uma vez ao abrir a página
  }, []);

  const plan = plans.find((p) => p.id === selected);
  const currentPlan = plans.find((p) => p.id === access?.plan_id);
  // Mês já pago: trocar de plano não gera fatura agora.
  const isPaid = access?.status === 'active' && new Date(access.current_period_end) > new Date();
  const isUpgrade = plan && currentPlan && plan.price_cents > currentPlan.price_cents;
  const needsDoc = billing && !billing.locked;
  const canSubmit = plan && billing && (!needsDoc || (isValidCpfOrCnpj(doc) && agreed));

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    const { data, error } = await supabase.functions.invoke('asaas-checkout', {
      body: { plan_id: selected, ...(needsDoc ? { cpf_cnpj: doc } : {}) },
    });
    setLoading(false);
    if (error) {
      const body = await error.context?.json?.().catch(() => null);
      return toast.error(body?.error ?? error.message);
    }
    if (data?.invoiceUrl) {
      // No celular o navegador pode bloquear a aba nova; o botão "Abrir fatura" fica na tela.
      setInvoiceUrl(data.invoiceUrl);
      window.open(data.invoiceUrl, '_blank', 'noopener');
      toast.success('Fatura pronta! Após o pagamento, a assinatura é ativada automaticamente.');
    } else {
      toast.success(`Agora sua igreja está no plano ${plan.name}.`);
    }
    setSelected(null);
    loadBilling();
    refreshProfile();
  };

  const trialDays = daysUntil(access?.trial_ends_at);
  const members = access?.member_count ?? 0;

  return (
    <Sidebar>
      <h1 className="text-2xl font-bold text-white mb-6">Assinatura</h1>

      <div className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5 md:p-6 mb-8 grid grid-cols-2 lg:grid-cols-4 gap-6">
        <div>
          <p className="text-xs uppercase text-slate-500 font-semibold">Situação</p>
          <p className={`text-lg font-bold ${access?.has_access ? 'text-emerald-400' : 'text-red-400'}`}>
            {STATUS_LABELS[access?.status] ?? '—'}{!access?.has_access && ' (somente leitura)'}
          </p>
        </div>
        <div>
          <p className="text-xs uppercase text-slate-500 font-semibold">Plano</p>
          <p className="text-lg font-bold text-white">{access?.plan_name ?? 'Nenhum'}</p>
        </div>
        <div>
          <p className="text-xs uppercase text-slate-500 font-semibold">Membros</p>
          <p className="text-lg font-bold text-white">{members}{access?.member_limit ? ` / ${access.member_limit}` : ''}</p>
        </div>
        <div>
          <p className="text-xs uppercase text-slate-500 font-semibold">
            {access?.status === 'trialing' ? 'Teste termina em' : 'Pago até'}
          </p>
          <p className="text-lg font-bold text-white">
            {access?.status === 'trialing'
              ? `${formatDate(access?.trial_ends_at)}${trialDays > 0 ? ` (${trialDays} dias)` : ''}`
              : formatDate(access?.current_period_end)}
          </p>
        </div>
      </div>

      <h2 className="text-lg font-semibold text-white mb-4">Planos</h2>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
        {plans.map((p) => {
          const tooSmall = p.member_limit !== null && members > p.member_limit;
          const current = access?.plan_id === p.id;
          return (
            <button
              key={p.id}
              type="button"
              disabled={!canManage || tooSmall || (current && isPaid)}
              onClick={() => { setSelected(p.id); setInvoiceUrl(null); }}
              className={`text-left p-5 rounded-2xl border transition disabled:cursor-not-allowed ${tooSmall ? 'opacity-40' : ''}
                ${selected === p.id ? 'border-red-500 bg-red-500/10' : 'border-slate-700 bg-slate-800/60 hover:border-slate-500'}`}
            >
              <p className="text-white font-bold text-lg flex items-center gap-2">
                {p.name} {current && <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full">ATUAL</span>}
              </p>
              <p className="text-slate-400 text-sm mb-3">{p.member_limit ? `até ${p.member_limit} membros` : 'membros ilimitados'}</p>
              <p className="text-2xl font-bold text-white">{formatPrice(p.price_cents)}<span className="text-sm text-slate-400 font-normal">/mês</span></p>
              {tooSmall && <p className="text-xs text-amber-300 mt-2">Sua igreja já passou deste limite</p>}
            </button>
          );
        })}
      </div>

      {invoiceUrl && (
        <a href={invoiceUrl} target="_blank" rel="noopener noreferrer"
          className="mb-6 inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-600 text-white font-bold px-5 py-3 rounded-lg">
          <ExternalLink className="w-4 h-4" /> Abrir fatura
        </a>
      )}

      {!canManage && <p className="text-slate-400 text-sm">Somente o pastor ou administrador da igreja pode contratar ou trocar o plano.</p>}

      {canManage && plan && (
        <form ref={formRef} onSubmit={handleCheckout} className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5 md:p-6 grid gap-4 max-w-2xl">
          <div>
            <h3 className="text-white font-bold text-lg">
              {isPaid ? `${isUpgrade ? 'Fazer upgrade' : 'Mudar'} para o ${plan.name}` : `Assinar o ${plan.name}`}
            </h3>
            <p className="text-slate-400 text-sm">
              {isPaid
                ? `${plan.member_limit ? `O limite passa a ser de ${plan.member_limit} membros` : 'O limite de membros deixa de existir'} agora mesmo. Nada é cobrado hoje: a próxima fatura, a partir de ${formatDate(access.current_period_end)}, será de ${formatPrice(plan.price_cents)}.`
                : `${formatPrice(plan.price_cents)} por mês, por Pix, boleto ou cartão, processado pelo Asaas.`}
            </p>
          </div>

          {billing?.locked && (
            <p className="flex items-start gap-2 text-sm text-slate-300 bg-slate-900/60 border border-slate-700 rounded-lg px-4 py-3">
              <Lock className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
              <span>Cobrança em nome de <b className="text-white">{billing.masked ?? 'quem fez a primeira assinatura'}</b>. Por segurança, este documento não pode ser trocado aqui. Para corrigir, fale com o suporte.</span>
            </p>
          )}

          {needsDoc && (
            <>
              <DocumentField label="CNPJ da igreja (ou CPF do responsável)" value={doc} onChange={setDoc} required />
              <label className="flex items-start gap-3 text-sm text-slate-300 cursor-pointer">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0 accent-red-600" />
                <span>Sou o titular ou represento o dono deste documento e autorizo a cobrança. Sei que ele ficará fixo para esta igreja.</span>
              </label>
            </>
          )}

          <button disabled={loading || !canSubmit} className="flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 text-white font-bold px-5 py-3 rounded-lg transition disabled:opacity-50 sm:justify-self-start">
            <Check className="w-4 h-4" /> {loading ? 'Aguarde...' : isPaid ? (isUpgrade ? 'Confirmar upgrade' : 'Confirmar mudança') : 'Assinar e pagar'}
          </button>
        </form>
      )}
    </Sidebar>
  );
}
