import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatDateTime } from '../lib/audit';
import { HELP_KINDS, helpStatus } from '../lib/help';
import Modal from './Modal';

function HelpThread({ request, isSupport, extra, onClose, onChange }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const count = request.messages.length;

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);

  const run = async (promise, message) => {
    setBusy(true);
    const { error } = await promise;
    setBusy(false);
    if (error) { toast.error(error.message); return false; }
    toast.success(message);
    onChange();
    return true;
  };
  const send = async (e) => {
    e.preventDefault();
    if (await run(supabase.rpc('help_reply', { p_request: request.id, p_body: text }), 'Resposta enviada.')) setText('');
  };

  return (
    <Modal title={request.subject} onClose={onClose}>
      <div className="p-4 md:p-5 grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-400 break-words min-w-0">{isSupport && `${request.church_name} · `}{HELP_KINDS[request.kind]} · {helpStatus(request, isSupport).label}</p>
          {extra}
        </div>
        <ul className="grid gap-3">
          {request.messages.map((m) => {
            const mine = m.from_support === isSupport;
            return (
              <li key={m.id} className={`max-w-[90%] rounded-2xl px-4 py-3 ${mine ? 'justify-self-end bg-slate-700' : 'justify-self-start bg-slate-900 border border-slate-700'}`}>
                <p className="text-xs text-slate-400 mb-1">{m.author ?? (m.from_support ? 'Suporte' : 'Conta excluída')} · {formatDateTime(m.at)}</p>
                <p className="text-sm text-slate-100 whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</p>
              </li>
            );
          })}
        </ul>
        <form ref={end} onSubmit={send} className="grid gap-3">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} aria-label="Sua resposta"
            placeholder={request.closed ? 'Ainda precisa de ajuda? Responda para reabrir.' : 'Escreva sua resposta'}
            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white text-base md:text-sm outline-none focus:border-red-500" />
          <div className="flex flex-wrap justify-end gap-3">
            {!request.closed && (
              <button type="button" disabled={busy} onClick={async () => { if (await run(supabase.rpc('help_close', { p_request: request.id }), 'Pedido resolvido.')) onClose(); }}
                className="px-4 py-2.5 rounded-lg text-sm font-semibold bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white">Marcar como resolvido</button>
            )}
            <button disabled={busy || !text.trim()} className="px-5 py-2.5 rounded-lg text-sm font-bold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white">Responder</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

// Lista de pedidos e a conversa aberta. extra: ação ao lado do assunto, só no painel.
export default function HelpRequests({ requests, isSupport = false, openId, onOpen, onChange, empty, extra }) {
  const open = requests.find((r) => r.id === openId);
  return (
    <>
      {requests.length === 0 ? <p className="text-sm text-slate-400">{empty}</p> : (
        <ul className="grid gap-3">
          {requests.map((r) => {
            const status = helpStatus(r, isSupport);
            return (
              <li key={r.id}>
                <button type="button" onClick={() => onOpen(r.id)} className="w-full text-left flex items-center gap-3 bg-slate-900/60 border border-slate-700 hover:border-red-500 rounded-xl p-4 transition">
                  <span className="flex-1 min-w-0">
                    <span className={`block font-semibold break-words ${r.closed ? 'text-slate-400' : 'text-white'}`}>{r.subject}</span>
                    <span className="block text-sm text-slate-400 break-words">{isSupport ? r.church_name : HELP_KINDS[r.kind]} · {formatDateTime(r.updated_at)}</span>
                    <span className={`inline-block mt-2 text-xs px-2 py-0.5 rounded-full border ${status.tone}`}>{status.label}</span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-slate-500 shrink-0" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && <HelpThread key={open.id} request={open} isSupport={isSupport} extra={extra?.(open)} onClose={() => onOpen(null)} onChange={onChange} />}
    </>
  );
}
