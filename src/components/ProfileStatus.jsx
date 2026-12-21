import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

// Enquanto o perfil não chega: carregando ou, se a leitura falhou, um aviso com saída.
// Sem isto as telas ficavam em "Carregando..." para sempre.
export default function ProfileStatus() {
  const { profileError, refreshProfile, logout } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const retry = async () => {
    setRetrying(true);
    await refreshProfile();
    setRetrying(false);
  };

  if (!profileError) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-400">Carregando...</div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
      <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-2xl p-8 text-center">
        <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto mb-4" />
        <h1 className="text-xl font-bold text-white mb-2">Não conseguimos carregar seu perfil</h1>
        <p className="text-slate-400 text-sm mb-6">Verifique sua internet e tente de novo. Se continuar, avise o suporte.</p>
        <button onClick={retry} disabled={retrying}
          className="w-full bg-red-600 hover:bg-red-500 text-white font-bold py-3 rounded-lg transition disabled:opacity-50">
          {retrying ? 'Tentando...' : 'Tentar de novo'}
        </button>
        <button onClick={logout} className="mt-4 text-sm text-slate-400 hover:text-white">Sair</button>
      </div>
    </div>
  );
}
