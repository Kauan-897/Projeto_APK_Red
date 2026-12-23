import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { LifeBuoy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { clearArea } from '../lib/area';
import { formatDateTime } from '../lib/audit';
import { useAuth } from '../hooks/useAuth';

// Faixa fixa enquanto o admin está em outra igreja. Confere a cada minuto se a igreja encerrou o acesso.
export default function SupportBanner() {
  const { support, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const churchId = support?.church_id;

  useEffect(() => {
    if (!churchId) return undefined;
    const timer = setInterval(async () => {
      const { data, error } = await supabase.rpc('support_status');
      if (error || data) return;
      toast('O acesso de suporte terminou.');
      clearArea();
      await refreshProfile();
      navigate('/admin');
    }, 60000);
    return () => clearInterval(timer);
  }, [churchId, refreshProfile, navigate]);

  if (!support) return null;

  const leave = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('admin_end_support');
    setBusy(false);
    if (error) return toast.error(error.message);
    clearArea();
    await refreshProfile();
    navigate(`/admin?aba=igrejas&igreja=${churchId}`);
  };

  return (
    <div role="status" className="shrink-0 flex items-center gap-3 bg-amber-400 text-slate-950 px-4 py-2 text-sm">
      <LifeBuoy className="w-5 h-5 shrink-0" />
      <p className="flex-1 min-w-0 break-words">Você está em: <b>{support.church_name}</b><span className="hidden sm:inline"> · até {formatDateTime(support.until)} · tudo fica registrado</span></p>
      <button type="button" onClick={leave} disabled={busy} className="shrink-0 bg-slate-950 hover:bg-slate-800 disabled:opacity-50 text-white font-bold px-3 py-1.5 rounded-lg">Sair</button>
    </div>
  );
}
