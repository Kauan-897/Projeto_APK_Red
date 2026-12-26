// Pedidos de ajuda: textos usados pela igreja (/suporte) e pelo painel.
export const HELP_KINDS = {
  problema: 'Algo não funciona',
  duvida: 'Dúvida',
  pagamento: 'Pagamento ou plano',
  sugestao: 'Sugestão',
};

// A mesma situação é lida de lados opostos: quem precisa responder vê em destaque.
export const helpStatus = (request, isSupport) => {
  if (request.closed) return { label: 'Resolvido', tone: 'bg-slate-700 text-slate-300 border-slate-600' };
  if (request.waiting_support === isSupport) {
    return { label: isSupport ? 'Esperando você' : 'Respondido', tone: 'bg-amber-950 text-amber-300 border-amber-800' };
  }
  return { label: isSupport ? 'Esperando a igreja' : 'Aguardando o suporte', tone: 'bg-slate-900 text-slate-300 border-slate-600' };
};

export const waitingSupport = (requests) => requests.filter((r) => !r.closed && r.waiting_support);
