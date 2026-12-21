import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Church, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

// Primeira tela do admin da plataforma: administrar o sistema ou usar a própria igreja.
export default function ChooseArea({ onChooseChurch }) {
  const navigate = useNavigate();
  const { profile, logout } = useAuth();
  const card = 'w-full text-left p-6 rounded-2xl border border-slate-700 bg-slate-800/60 hover:border-red-500 transition';

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-red-950 via-slate-950 to-black p-4">
      <div className="w-full max-w-xl">
        <h1 className="text-3xl font-bold text-white mb-2">Olá{profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}!</h1>
        <p className="text-slate-400 mb-8">Como você quer entrar?</p>
        <div className="grid gap-4">
          <button className={card} onClick={() => navigate('/admin')}>
            <ShieldCheck className="w-7 h-7 text-red-400 mb-3" />
            <p className="text-white font-semibold text-lg">Painel do administrador</p>
            <p className="text-slate-400 text-sm">Igrejas, assinaturas, testes grátis e usuários do sistema.</p>
          </button>
          {profile?.church_id && (
            <button className={card} onClick={onChooseChurch}>
              <Church className="w-7 h-7 text-red-400 mb-3" />
              <p className="text-white font-semibold text-lg">Minha igreja</p>
              <p className="text-slate-400 text-sm">Eventos, membros e escalas, como um usuário da igreja.</p>
            </button>
          )}
        </div>
        <button onClick={logout} className="mt-8 flex items-center gap-2 text-slate-500 hover:text-white text-sm">
          <LogOut className="w-4 h-4" /> Sair
        </button>
      </div>
    </div>
  );
}
