import { ROLE_LABELS, STATUS_LABELS, formatDate } from './saas';

// Registro de operações da igreja: nomes e detalhes em linguagem simples.
export const AUDIT_LABELS = {
  cargo_alterado: 'Cargo alterado',
  entrou_na_igreja: 'Entrou na igreja',
  saiu_da_igreja: 'Saiu da igreja',
  dados_exportados: 'Dados exportados',
  conta_excluida: 'Conta excluída',
  encarregado_definido: 'Encarregado definido',
  backup_baixado: 'Backup baixado',
  grupo_removido: 'Grupo removido',
  suporte_permitido: 'Suporte permitido por 24 horas',
  suporte_encerrado: 'Suporte encerrado pela igreja',
  suporte_entrou: 'Suporte entrou',
  suporte_saiu: 'Suporte saiu',
  suporte_alterou: 'Suporte alterou',
  assinatura_alterada: 'Assinatura alterada',
  igreja_alterada: 'Dados da igreja alterados',
  igreja_teste: 'Marca de igreja de teste',
  igreja_lixeira: 'Igreja foi para a lixeira',
  igreja_restaurada: 'Igreja restaurada',
};

const TABLES = {
  events: 'evento', schedules: 'escala', schedule_members: 'pessoa na escala', ministries: 'ministério',
  profile_ministries: 'pessoa no ministério', branches: 'congregação', videos: 'vídeo', attendance: 'presença',
  small_groups: 'grupo', small_group_members: 'pessoa no grupo', small_group_meetings: 'encontro do grupo',
  church_invites: 'convite', profiles: 'cadastro de membro',
};
const OPERATIONS = { insert: 'criou', update: 'mudou', delete: 'apagou' };

export const auditDetail = ({ action, details: d = {} }) => {
  if (action === 'suporte_alterou') return `${OPERATIONS[d.operacao] ?? d.operacao} ${TABLES[d.tabela] ?? d.tabela}${d.item ? `: ${d.item}` : ''}`;
  if (action === 'assinatura_alterada') return `${STATUS_LABELS[d.situacao] ?? d.situacao}${d.situacao === 'trialing' ? ` até ${formatDate(d.teste_ate)}` : ''}`;
  if (action === 'igreja_alterada') return `${d.nome}${d.pausada ? ' · pausada' : ''}`;
  if (action === 'igreja_teste') return `${d.ligado ? 'Ligada' : 'Desligada'}${d.motivo ? `: ${d.motivo}` : ''}`;
  if (d.de) return `${ROLE_LABELS[d.de] ?? d.de} → ${ROLE_LABELS[d.para] ?? d.para}`;
  return '';
};

export const formatDateTime = (iso) => (iso
  ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '—');
