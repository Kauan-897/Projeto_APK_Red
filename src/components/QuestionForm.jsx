import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { TOPICS } from '../lib/duvidas';
import { errorText } from '../lib/texto';
import Modal from './Modal';

const field = 'bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm outline-none focus:border-red-500 w-full';

// event: dúvida sobre um evento. Sem ele, a pessoa escolhe o assunto.
export default function QuestionForm({ event, onClose, onSent }) {
  const [info, setInfo] = useState(null);
  const [topic, setTopic] = useState('igreja');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const eventId = event?.id ?? null;

  useEffect(() => {
    supabase.rpc('question_info', { p_event: eventId }).then(({ data, error }) => {
      if (error) toast.error(errorText(error));
      else setInfo(data);
    });
  }, [eventId]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase.rpc('question_open', { p_topic: event ? 'evento' : topic, p_event: eventId, p_body: body });
    setBusy(false);
    if (error) return toast.error(errorText(error));
    toast.success('Dúvida enviada. Avisaremos quando responderem.');
    onSent(data);
  };

  return (
    <Modal title={event ? `Dúvida: ${event.title}` : 'Tirar uma dúvida'} onClose={onClose}>
      <div className="p-4 md:p-5 text-sm text-slate-300">
        {!info && <p className="text-slate-400">Carregando...</p>}
        {info && info.adult !== 'sim' && (
          <div className="grid gap-3">
            <p className="font-semibold text-white">Peça ao seu responsável para perguntar</p>
            <p>Só maiores de 18 anos enviam dúvidas pelo app.</p>
            {info.adult === 'sem_data' && (
              <p>Sua data de nascimento não está no cadastro. Se você já tem 18 anos, preencha em <Link to="/meus-dados" className="text-red-400 underline">Meus dados</Link>.</p>
            )}
          </div>
        )}
        {info?.adult === 'sim' && !info.enough && (
          <div className="grid gap-3">
            <p className="font-semibold text-white">Ainda não dá para enviar dúvidas</p>
            <p>Para a segurança de todos, a igreja precisa de pelo menos dois responsáveis, além de você, para receber. Fale com a liderança.</p>
          </div>
        )}
        {info?.adult === 'sim' && info.enough && (
          <form onSubmit={submit} className="grid gap-4">
            {!event && (
              <label className="grid gap-1">Assunto
                <select value={topic} onChange={(e) => setTopic(e.target.value)} className={field}>
                  {Object.entries(TOPICS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
            )}
            <label className="grid gap-1">Sua dúvida
              <textarea value={body} onChange={(e) => setBody(e.target.value)} required rows={4} maxLength={1000} className={field} />
            </label>
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-3">
              <p className="font-semibold text-white mb-1">Quem vai ler</p>
              <p className="break-words">{info.people.map((p) => `${p.name ?? 'Sem nome'}${p.organizer ? ' (organização)' : ''}`).join(', ')}</p>
              <p className="text-slate-400 mt-1">O pastor vê todas as dúvidas.</p>
            </div>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-lg font-semibold bg-slate-700 hover:bg-slate-600 text-white">Cancelar</button>
              <button disabled={busy || !body.trim()} className="px-5 py-2.5 rounded-lg font-bold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white">Enviar dúvida</button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
