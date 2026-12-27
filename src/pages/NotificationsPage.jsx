import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CalendarClock, CalendarDays, CheckCheck, CreditCard, Church, DatabaseBackup, LifeBuoy, Megaphone, MessageCircleQuestion, ShieldAlert, Users, UsersRound, Video, X } from 'lucide-react';
import Sidebar from '../components/Sidebar';
import { useNotifications } from '../hooks/useNotifications';

const ICONS = {
  escala_atribuida: CalendarClock,
  escala_aprovada: CalendarClock,
  escala_voluntario: CalendarClock,
  escala_recusada: CalendarClock,
  lembrete_escala: CalendarClock,
  evento_novo: CalendarDays,
  lembrete_evento: CalendarDays,
  ministerio_pedido: Users,
  ministerio_aprovado: Users,
  teste_acabando: CreditCard,
  diferenca_plano: CreditCard,
  video_novo: Video,
  grupo_pedido: UsersRound,
  grupo_aprovado: UsersRound,
  grupo_lider: UsersRound,
  lembrete_grupo: UsersRound,
  lembrete_backup: DatabaseBackup,
  aparelho_novo: ShieldAlert,
  evento_organizador: CalendarDays,
  duvida_nova: MessageCircleQuestion,
  duvida_resposta: MessageCircleQuestion,
  duvida_denuncia: ShieldAlert,
  aviso_plataforma: Megaphone,
  ajuda_pedido: LifeBuoy,
  ajuda_resposta: LifeBuoy,
  suporte_permitido: LifeBuoy,
  suporte_entrou: LifeBuoy,
  igreja_teste: LifeBuoy,
  igreja_lixeira: Church,
  igreja_restaurada: Church,
};

const timeAgo = (iso) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
};

export default function NotificationsPage() {
  const navigate = useNavigate();
  const { items, unread, markRead, remove } = useNotifications({ limit: 100 });

  const open = async (n) => {
    if (!n.read_at) await markRead([n.id]);
    if (n.link) navigate(n.link);
  };

  return (
    <Sidebar>
      <div className="flex items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Notificações</h1>
          <p className="text-slate-400 text-sm">{unread > 0 ? `${unread} não lida(s)` : 'Tudo em dia'}</p>
        </div>
        {unread > 0 && (
          <button onClick={() => markRead()} className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white text-sm font-semibold px-4 py-2 rounded-lg">
            <CheckCheck className="w-4 h-4" /> Marcar todas como lidas
          </button>
        )}
      </div>

      <div className="grid gap-2 max-w-3xl">
        {items.map((n) => {
          const Icon = ICONS[n.kind] ?? Bell;
          return (
            <div key={n.id}
              className={`group flex items-start gap-4 rounded-xl border px-4 py-3 transition cursor-pointer
                ${n.read_at ? 'border-slate-800 bg-slate-800/30 hover:bg-slate-800/60' : 'border-red-900/60 bg-red-950/20 hover:bg-red-950/40'}`}
              onClick={() => open(n)}>
              <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${n.read_at ? 'text-slate-500' : 'text-red-400'}`} />
              <div className="flex-1 min-w-0">
                <p className={`text-sm ${n.read_at ? 'text-slate-300' : 'text-white font-semibold'}`}>{n.title}</p>
                {n.body && <p className="text-sm text-slate-400 whitespace-pre-wrap break-words">{n.body}</p>}
                <p className="text-xs text-slate-500 mt-1">{timeAgo(n.created_at)}</p>
              </div>
              {!n.read_at && <span className="w-2 h-2 rounded-full bg-red-500 mt-2 shrink-0" />}
              <button title="Apagar" onClick={(e) => { e.stopPropagation(); remove(n.id); }}
                aria-label="Apagar" className="md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 text-slate-500 hover:text-red-400 transition">
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
        {items.length === 0 && (
          <div className="text-center py-16 text-slate-500">
            <Bell className="w-12 h-12 mx-auto mb-3 opacity-30" />
            Nenhuma notificação ainda. Avisos de escalas, ministérios e eventos aparecem aqui.
          </div>
        )}
      </div>
    </Sidebar>
  );
}
