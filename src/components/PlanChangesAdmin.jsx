import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { formatDate, formatPrice, functionError } from '../lib/saas';

const LABELS = { pendente: 'A cobrar', gerando: 'Gerando...', cobrada: 'Aguardando pagamento', paga: 'Paga', dispensada: 'Dispensada' };

function Change({ change, onDone }) {
  const [value, setValue] = useState((change.suggested_cents / 100).toFixed(2).replace('.', ','));
  const [busy, setBusy] = useState(false);
  const open = ['pendente', 'gerando'].includes(change.status);
  const church = change.churches?.name;

  const charge = async () => {
    const cents = Math.round(Number(value.replace(/\./g, '').replace(',', '.')) * 100);
    if (!Number.isFinite(cents) || cents < 500) return toast.error('O menor valor que o Asaas aceita é R$ 5,00.');
    if (!window.confirm(`Gerar fatura de ${formatPrice(cents)} para ${church}?`)) return;
    setBusy(true);
    const { error } = await supabase.functions.invoke('asaas-admin', { body: { action: 'charge', change_id: change.id, cents } });
    setBusy(false);
    if (error) toast.error(await functionError(error));
    else toast.success('Fatura gerada. A igreja foi avisada no app.');
    onDone();
  };

  const waive = async () => {
    if (!window.confirm(`Dispensar a diferença de ${church}? Nada será cobrado.`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_waive_plan_change', { change_id: change.id });
    setBusy(false);
    if (error) toast.error(error.message);
    else toast.success('Diferença dispensada.');
    onDone();
  };

  return (
    <li className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-900/60 border border-slate-700 rounded-lg p-4">
      <div className="text-sm">
        <p className="text-white font-medium">{church}</p>
        <p className="text-slate-400">
          {change.from?.name ?? '—'} → {change.to?.name} · {formatDate(change.created_at)} · {change.by_platform ? 'feita por você' : 'feita pela igreja'}
        </p>
      </div>
      {open ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-sm text-slate-300">
            R$
            <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" aria-label={`Valor da diferença de ${church}`}
              className="w-24 bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-white" />
          </label>
          <button onClick={charge} disabled={busy} className="px-3 py-2 rounded-md text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white disabled:opacity-50">
            {change.status === 'gerando' ? 'Tentar de novo' : 'Gerar cobrança'}
          </button>
          {change.status === 'pendente' && (
            <button onClick={waive} disabled={busy} className="px-3 py-2 rounded-md text-xs font-semibold bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-50">Dispensar</button>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-300">
          {LABELS[change.status]}{change.charged_cents ? ` · ${formatPrice(change.charged_cents)}` : ''}
          {change.status === 'cobrada' && change.invoice_url && (
            <a href={change.invoice_url} target="_blank" rel="noopener noreferrer" className="ml-2 text-red-400 hover:text-red-300 underline">Ver fatura</a>
          )}
        </p>
      )}
    </li>
  );
}

// Diferenças de quem mudou para um plano mais caro com o mês já pago.
export default function PlanChangesAdmin({ changes, onDone }) {
  return (
    <div className="mt-8">
      <h4 className="text-lg font-bold text-white mb-1">Diferenças de plano</h4>
      <p className="text-slate-400 text-sm mb-4">
        Quando uma igreja paga muda para um plano mais caro, a diferença dos dias que faltam aparece aqui. Você ajusta o valor e cobra, ou dispensa.
      </p>
      {changes.length === 0
        ? <p className="text-sm text-slate-500">Nenhuma diferença por enquanto.</p>
        : <ul className="grid gap-3">{changes.map((c) => <Change key={`${c.id}-${c.status}`} change={c} onDone={onDone} />)}</ul>}
    </div>
  );
}
