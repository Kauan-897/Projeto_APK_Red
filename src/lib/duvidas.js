// Dúvidas para os responsáveis: textos da página, do evento e do formulário.
export const TOPICS = {
  igreja: 'Sobre a igreja',
  grupos: 'Pequenos Grupos',
  ministerios: 'Ministérios e escalas',
  outro: 'Outro assunto',
};

export const questionStatus = (q) => {
  if (q.closed) return { label: 'Encerrada', tone: 'bg-slate-700 text-slate-300 border-slate-600' };
  const asked = q.side === 'membro';
  if (q.waiting_answer !== asked) {
    return { label: asked ? 'Respondida' : 'Esperando resposta', tone: 'bg-amber-950 text-amber-300 border-amber-800' };
  }
  return { label: asked ? 'Aguardando resposta' : 'Respondida', tone: 'bg-slate-900 text-slate-300 border-slate-600' };
};

export const pendingReports = (q) => q.messages.some((m) => m.reports?.some((r) => !r.reviewed));
