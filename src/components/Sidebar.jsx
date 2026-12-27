import React, { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { 
  LayoutDashboard, 
  CalendarDays, 
  Users, 
  CalendarClock, 
  UsersRound, 
  Video, 
  Bell, 
  UserPlus, 
  UserCircle, 
  LogOut,
  CreditCard,
  ShieldCheck,
  Menu,
  X,
  Download,
  DatabaseBackup,
  LifeBuoy,
  MessageCircleQuestion
} from 'lucide-react';
import AccessBanner from './AccessBanner';
import NoticeBanner from './NoticeBanner';
import SupportBanner from './SupportBanner';
import { useNotifications } from '../hooks/useNotifications';
import { useInstall } from '../lib/install';

export default function Sidebar({ children }) {
  const { logout, profile, support } = useAuth();
  const { items, unread, markRead } = useNotifications({ limit: 1 });
  const { mode: installMode, install } = useInstall();
  const [open, setOpen] = useState(false); // menu do celular
  const [showIosHelp, setShowIosHelp] = useState(false);
  const unreadLabel = unread > 99 ? '99+' : unread;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const isChurchAdmin = ['pastor', 'admin'].includes(profile?.role);
  const canInvite = ['pastor', 'admin', 'supervisor', 'lider_homem', 'lider_mulher'].includes(profile?.role);

  const menuItems = [
    profile?.role === 'desenvolvedor' && { name: 'Painel admin', path: '/admin', icon: ShieldCheck },
    { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { name: 'Eventos', path: '/eventos', icon: CalendarDays },
    { name: 'Membros', path: '/membros', icon: Users },
    { name: 'Escalas', path: '/escalas', icon: CalendarClock },
    { name: 'Pequenos Grupos', path: '/grupos', icon: UsersRound },
    { name: 'Vídeos', path: '/videos', icon: Video },
    !support && { name: 'Dúvidas', path: '/duvidas', icon: MessageCircleQuestion },
    { name: 'Notificações', path: '/notificacoes', icon: Bell, badge: unread > 0 ? unreadLabel : null },
    canInvite && { name: 'Convites', path: '/convites', icon: UserPlus },
    !support && { name: isChurchAdmin ? 'Assinatura' : 'Plano da igreja', path: '/assinatura', icon: CreditCard },
    ['pastor', 'admin', 'supervisor'].includes(profile?.role) && { name: 'Backup', path: '/backup', icon: DatabaseBackup },
    isChurchAdmin && { name: 'Suporte', path: '/suporte', icon: LifeBuoy },
    !support && { name: 'Meus dados', path: '/meus-dados', icon: UserCircle },
  ].filter(Boolean);

  return (
    <div className="flex flex-col h-dvh bg-[#0f172a] text-slate-300 font-sans overflow-hidden">
    <SupportBanner />
    <div className="flex flex-col md:flex-row flex-1 min-h-0">
      {/* Barra do topo (celular) */}
      <header className="md:hidden shrink-0 flex items-center justify-between bg-[#1e293b] border-b border-slate-800 px-2 pt-[env(safe-area-inset-top)]">
        <button type="button" onClick={() => setOpen(true)} aria-label="Abrir menu" aria-expanded={open} className="p-3 text-slate-200">
          <Menu className="w-6 h-6" />
        </button>
        <span className="font-bold text-white">Igreja Digital</span>
        <Link to="/notificacoes" aria-label={unread > 0 ? `Notificações: ${unread} não lidas` : 'Notificações'} className="relative p-3 text-slate-200">
          <Bell className="w-6 h-6" />
          {unread > 0 && (
            <span className="absolute top-1 right-0.5 bg-red-500 text-white text-[10px] font-bold px-1.5 rounded-full">{unreadLabel}</span>
          )}
        </Link>
      </header>

      {open && <div className="md:hidden fixed inset-0 z-40 bg-black/60" onClick={() => setOpen(false)} />}

      {/* Menu: fixo no computador, gaveta no celular */}
      <aside className={`${open ? 'flex' : 'hidden'} md:flex fixed md:static inset-y-0 left-0 z-50 w-72 max-w-[85vw] md:w-64 bg-[#1e293b] flex-col border-r border-slate-800 shrink-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]`}>
        <div className="p-6 flex-1 min-h-0 overflow-y-auto">
          {/* Logo / Título */}
          <div className="flex items-center gap-3 mb-8 text-white">
            <div className="w-10 h-10 bg-red-500 rounded-xl flex items-center justify-center">
              <span className="font-bold text-xl">IG</span>
            </div>
            <div>
              <h2 className="font-bold text-lg leading-tight">Igreja Digital</h2>
              <p className="text-xs text-slate-400">Sistema de Gestão</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Fechar menu" className="md:hidden ml-auto p-2 text-slate-400">
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navegação */}
          <nav className="flex flex-col gap-2">
            {menuItems.map((item) => (
              <NavLink
                key={item.name}
                to={item.path}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-4 py-3 rounded-xl transition-colors ${
                    isActive
                      ? 'bg-red-500 text-white shadow-lg shadow-red-500/20'
                      : 'hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <item.icon className="w-5 h-5" />
                <span className="font-medium text-sm">{item.name}</span>
                {item.badge && (
                  <span className="ml-auto bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Botão de Sair no Rodapé da Sidebar */}
        <div className="px-6 py-4 border-t border-slate-800">
          {installMode && (
            <button
              onClick={() => (installMode === 'ios' ? setShowIosHelp(!showIosHelp) : install())}
              className="flex items-center gap-3 px-4 py-3 w-full rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white transition-colors text-left font-medium text-sm"
            >
              <Download className="w-5 h-5" />
              Instalar app
            </button>
          )}
          {installMode === 'ios' && showIosHelp && (
            <p className="px-4 pb-3 text-xs text-slate-400">
              No Safari, toque em <b className="text-slate-200">Compartilhar</b> e depois em <b className="text-slate-200">Adicionar à Tela de Início</b>.
            </p>
          )}
          <button
            onClick={logout}
            className="flex items-center gap-3 px-4 py-3 w-full rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white transition-colors text-left font-medium text-sm"
          >
            <LogOut className="w-5 h-5" />
            Sair
          </button>
        </div>
      </aside>

      {/* Área Principal de Conteúdo */}
      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-[#0f172a] p-4 md:p-8 pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-8">
        <AccessBanner />
        {unread > 0 && <NoticeBanner refreshKey={`${items[0]?.id}-${unread}`} onRead={markRead} />}
        {children}
      </main>
    </div>
    </div>
  );
}
