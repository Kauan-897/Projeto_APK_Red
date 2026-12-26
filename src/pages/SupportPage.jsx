import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { formatDateTime } from '../lib/audit';
import { useAuth } from '../hooks/useAuth';
import { useNotifications } from '../hooks/useNotifications';
import AuditList from '../components/AuditList';
import HelpForm from '../components/HelpForm';
import HelpRequests from '../components/HelpRequests';
import Sidebar from '../components/Sidebar';

const card = 'bg-slate-800/60 border border-slate-700 rounded-2xl p-5 mb-5 max-w-3xl';

// Pastor e administrador: pedir ajuda, permitir, acompanhar e encerrar o acesso do suporte.
export default function SupportPage() {
  const [info, setInfo] = useState(null);
  const [requests, setRequests] = useState(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  const { access } = useAuth();
  // Chegou aviso novo (ex.: resposta do suporte): a lista se atualiza sozinha.
  const { items } = useNotifications({ limit: 1 });
  const lastNotice = items[0]?.id;

  const load = useCallback(async () => {
    const [{ data, error }, { data: help, error: e2 }] = await Promise.all([supabase.rpc('support_info'), supabase.rpc('help_list')]);
    if (error ?? e2) return toast.error((error ?? e2).message);
    setInfo(data);
    setRequests(help);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load, lastNotice]);

  const allow = async (value) => {
    setBusy(true);
    const { error } = await supabase.rpc('allow_support', { p_allow: value });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(value ? 'Suporte permitido por 24 horas.' : 'Acesso encerrado.');
    load();
  };

  const open = info?.allowed_until || info?.is_test;
  return (
    <Sidebar>
      <h1 className="text-2xl font-bold text-white mb-1">Suporte</h1>
      <p className="text-slate-400 text-sm mb-6">Escreva para a nossa equipe e, se precisar, permita que ela entre na sua igreja para corrigir.</p>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-bold text-white">Pedidos de ajuda</h2>
          <button type="button" disabled={!info} onClick={() => setAsking(true)} className="bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-lg text-sm">Pedir ajuda</button>
        </div>
        {requests && (
          <HelpRequests requests={requests} openId={params.get('pedido')} onOpen={(id) => setParams(id ? { pedido: id } : {})} onChange={load}
            empty="Nenhum pedido ainda. Conte o que aconteceu e a resposta chega aqui e nas notificações." />
        )}
      </section>

      <section className={card}>
        {info && (
          <>
            <p className="font-semibold text-white mb-1">
              {info.inside ? 'O suporte está na sua igreja agora' : open ? 'O suporte pode entrar' : 'O suporte não tem acesso'}
            </p>
            <p className="text-sm text-slate-400 mb-4">
              {info.is_test ? 'Sua igreja está marcada como de teste, e o suporte entra sem pedir. Se ela é real, encerre o acesso.'
                : info.allowed_until ? `O acesso termina sozinho em ${formatDateTime(info.allowed_until)}.`
                  : 'Ninguém da nossa equipe entra sem a sua permissão.'}
            </p>
            {open
              ? <button type="button" disabled={busy} onClick={() => allow(false)} className="bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-lg text-sm">Encerrar acesso</button>
              : <button type="button" disabled={busy} onClick={() => allow(true)} className="bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-lg text-sm">Permitir por 24 horas</button>}
          </>
        )}
      </section>

      <section className={card}>
        <h2 className="font-bold text-white mb-3">O que o suporte pode fazer</h2>
        <ul className="grid gap-2 text-sm text-slate-300 list-disc pl-5">
          <li>Ver e corrigir membros, eventos, escalas, grupos e vídeos.</li>
          <li>Não vê anotações pessoais, endereço, cônjuge, filhos nem convites, e não baixa o backup.</li>
          <li>Cada mudança fica registrada abaixo.</li>
        </ul>
      </section>

      <section className={card}>
        <h2 className="font-bold text-white mb-2">Histórico do suporte</h2>
        <AuditList items={info?.history ?? []} empty="O suporte nunca entrou na sua igreja." />
      </section>
      {asking && <HelpForm canAllow={!open && !access?.deletes_at} onClose={() => setAsking(false)} onSent={() => { setAsking(false); load(); }} />}
    </Sidebar>
  );
}
