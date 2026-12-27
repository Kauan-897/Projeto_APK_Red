import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Flag } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatDateTime } from '../lib/audit';
import { questionStatus } from '../lib/duvidas';
import { errorText } from '../lib/texto';
import Modal from './Modal';

const secondary = 'px-4 py-2.5 rounded-lg text-sm font-semibold bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white';
const primary = 'px-5 py-2.5 rounded-lg text-sm font-bold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white';
const field = 'w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white text-base md:text-sm outline-none focus:border-red-500';

export default function QuestionThread({ question: q, onClose, onChange }) {
  const [text, setText] = useState('');
  const [reporting, setReporting] = useState(null); // id da mensagem
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const count = q.messages.length;
  const asked = q.side === 'membro';
  const canWrite = asked || (q.side === 'responsavel' && !q.closed);

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);

  const run = async (name, args, message) => {
    setBusy(true);
    const { error } = await supabase.rpc(name, args);
    setBusy(false);
    if (error) { toast.error(errorText(error)); return false; }
    toast.success(message);
    onChange();
    return true;
  };
  const send = async (e) => {
    e.preventDefault();
    if (await run('question_reply', { p_question: q.id, p_body: text }, 'Mensagem enviada.')) setText('');
  };
  const report = async (e) => {
    e.preventDefault();
    if (await run('question_report', { p_message: reporting, p_reason: reason }, 'Denúncia enviada.')) { setReporting(null); setReason(''); }
  };

  return (
    <Modal title={q.title} onClose={onClose}>
      <div className="p-4 md:p-5 grid gap-4">
        <div className="text-sm text-slate-400 break-words">
          <p>{asked ? '' : `${q.asker ?? 'Conta excluída'} · `}{questionStatus(q).label}</p>
          <p>Quem lê: {(q.readers ?? []).map((n) => n ?? 'Sem nome').join(', ') || 'ninguém no momento'}</p>
        </div>
        <ul className="grid gap-3">
          {q.messages.map((m) => {
            const open = m.reports?.some((r) => !r.reviewed);
            return (
              <li key={m.id} className={`max-w-[90%] min-w-0 rounded-2xl px-4 py-3 ${m.mine ? 'justify-self-end bg-slate-700' : 'justify-self-start bg-slate-900 border border-slate-700'}`}>
                <p className="text-xs text-slate-400 mb-1">{m.author ?? 'Conta excluída'} · {formatDateTime(m.at)}</p>
                <p className="text-sm text-slate-100 whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</p>
                {!m.mine && (m.reported
                  ? <p className="text-xs text-slate-400 mt-2">Você denunciou esta mensagem</p>
                  : reporting !== m.id && (
                    <button type="button" onClick={() => { setReporting(m.id); setReason(''); }} className="mt-1 py-1 flex items-center gap-1 text-xs text-slate-400 hover:text-red-400">
                      <Flag className="w-3 h-3" /> Denunciar
                    </button>
                  ))}
                {reporting === m.id && (
                  <form onSubmit={report} className="grid gap-2 mt-3 pt-3 border-t border-slate-700">
                    <label className="grid gap-1 text-sm text-slate-300">O que aconteceu? (opcional)
                      <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} className={field} />
                    </label>
                    <p className="text-xs text-slate-400">O pastor ou outro responsável vai analisar. Quem escreveu não é avisado. Em caso de perigo, ligue 190.</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setReporting(null)} className={secondary}>Cancelar</button>
                      <button disabled={busy} className={primary}>Denunciar</button>
                    </div>
                  </form>
                )}
                {m.reports && (
                  <div className="mt-3 border border-red-900 bg-red-950/40 rounded-lg p-3 text-sm text-red-200 grid gap-2">
                    <p className="font-semibold">{open ? 'Mensagem denunciada' : 'Denúncia analisada'}</p>
                    {m.reports.filter((r) => r.reason).map((r, i) => <p key={i} className="[overflow-wrap:anywhere]">Motivo: {r.reason}</p>)}
                    {open && <button type="button" disabled={busy} onClick={() => run('question_review', { p_message: m.id }, 'Denúncia analisada.')} className={`${secondary} justify-self-start`}>Marcar como analisada</button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {q.side === 'analise' && <p className="text-sm text-slate-400">Você vê esta conversa só para analisar a denúncia.</p>}
        {q.side === 'responsavel' && q.closed && <p className="text-sm text-slate-400">Dúvida encerrada. Só quem perguntou pode reabrir.</p>}
        <div ref={end}>
          {canWrite && (
            <form onSubmit={send} className="grid gap-3">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} aria-label="Sua mensagem"
                placeholder={q.closed ? 'Ainda tem dúvida? Escreva para reabrir.' : asked ? 'Escreva sua mensagem' : 'Escreva sua resposta'} className={field} />
              <div className="flex flex-wrap justify-end gap-3">
                {!q.closed && (
                  <button type="button" disabled={busy} onClick={async () => { if (await run('question_close', { p_question: q.id }, 'Dúvida encerrada.')) onClose(); }} className={secondary}>Encerrar dúvida</button>
                )}
                <button disabled={busy || !text.trim()} className={primary}>{asked ? 'Enviar' : 'Responder'}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </Modal>
  );
}
