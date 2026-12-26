import { STATUS_LABELS, daysUntil } from './saas';

const TONES = {
  green: 'bg-emerald-950 text-emerald-300 border-emerald-800',
  amber: 'bg-amber-950 text-amber-300 border-amber-800',
  red: 'bg-red-950 text-red-300 border-red-800',
  slate: 'bg-slate-700 text-slate-300 border-slate-600',
};

// Situação da igreja em uma etiqueta, da mais grave para a mais comum.
export const churchBadge = (c) => {
  if (c.deletes_at) return { label: 'Na lixeira', tone: TONES.red };
  if (c.paused) return { label: 'Pausada', tone: TONES.red };
  if (c.status === 'trialing' && !c.has_access) return { label: 'Teste vencido', tone: TONES.red };
  if (c.status === 'past_due') return { label: STATUS_LABELS.past_due, tone: TONES.red };
  if (!c.has_access) return { label: 'Sem acesso', tone: TONES.red };
  if (c.status === 'trialing') return { label: STATUS_LABELS.trialing, tone: TONES.amber };
  if (c.status === 'active') return { label: STATUS_LABELS.active, tone: TONES.green };
  return { label: STATUS_LABELS[c.status] ?? c.status, tone: TONES.slate };
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// O que o admin precisa olhar, por igreja. Igrejas de teste não entram na conta.
export const churchAlerts = (c) => {
  const list = c.help_waiting > 0 ? [plural(c.help_waiting, 'pedido de ajuda esperando resposta', 'pedidos de ajuda esperando resposta')] : [];
  if (c.deletes_at) return [...list, `Será apagada de vez em ${plural(Math.max(0, daysUntil(c.deletes_at)), 'dia', 'dias')}`];
  if (c.support_until) list.push('Permitiu o suporte: você já pode entrar');
  if (c.is_test) return list;
  if (c.pending_charges > 0) list.push(plural(c.pending_charges, 'diferença de plano para cobrar', 'diferenças de plano para cobrar'));
  if (c.paused) return list;
  if (c.status === 'past_due') list.push('Pagamento pendente');
  if (c.status === 'trialing') {
    const days = daysUntil(c.trial_ends_at);
    if (days <= 0) list.push('Teste vencido');
    else if (days <= 7) list.push(`Teste acaba em ${plural(days, 'dia', 'dias')}`);
  }
  if (c.member_limit && c.members >= c.member_limit * 0.9) list.push(`Perto do limite: ${c.members} de ${c.member_limit} membros`);
  return list;
};

export const churchNumbers = (churches) => {
  const real = churches.filter((c) => !c.is_test && !c.deletes_at && !c.paused);
  const paying = real.filter((c) => c.status === 'active' && c.has_asaas && c.has_access);
  return {
    paying: paying.length,
    trial: real.filter((c) => c.status === 'trialing' && c.has_access).length,
    late: real.filter((c) => c.status === 'past_due').length,
    monthly: paying.reduce((sum, c) => sum + (c.price_cents ?? 0), 0),
  };
};
