// Avisos da plataforma: textos usados no painel e no destaque das igrejas.
export const NOTICE_KINDS = {
  novidade: { label: 'Novidade', tone: 'border-sky-800 bg-sky-950/50 text-sky-100' },
  manutencao: { label: 'Manutenção', tone: 'border-amber-700/60 bg-amber-950/40 text-amber-100' },
  importante: { label: 'Importante', tone: 'border-red-700 bg-red-950/60 text-red-100' },
};

export const HIGHLIGHT_DAYS = [[0, 'Não, só nas notificações'], [1, 'Por 1 dia'], [3, 'Por 3 dias'], [7, 'Por 7 dias'], [30, 'Por 30 dias']];

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const reachText = (r) => `${plural(r.people, 'pessoa', 'pessoas')} de ${plural(r.churches, 'igreja', 'igrejas')}`;
