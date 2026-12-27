import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ChevronRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatDateTime } from '../lib/audit';
import { pendingReports, questionStatus } from '../lib/duvidas';
import { errorText } from '../lib/texto';
import { useNotifications } from '../hooks/useNotifications';
import QuestionForm from '../components/QuestionForm';
import QuestionThread from '../components/QuestionThread';
import Sidebar from '../components/Sidebar';

function QuestionItems({ title, questions, onOpen }) {
  return (
    <section className="bg-slate-800/60 border border-slate-700 rounded-2xl p-4 md:p-5 mb-5 max-w-3xl">
      <h2 className="font-bold text-white mb-4">{title}</h2>
      {questions.length === 0 ? <p className="text-sm text-slate-400">Você ainda não enviou nenhuma dúvida.</p> : (
        <ul className="grid grid-cols-1 gap-3">
          {questions.map((q) => {
            const status = questionStatus(q);
            return (
              <li key={q.id}>
                <button type="button" onClick={() => onOpen(q.id)} className="w-full text-left flex items-center gap-3 bg-slate-900/60 border border-slate-700 hover:border-red-500 rounded-xl p-4 transition">
                  <span className="flex-1 min-w-0">
                    <span className={`block font-semibold break-words ${q.closed ? 'text-slate-400' : 'text-white'}`}>{q.title}</span>
                    <span className="block text-sm text-slate-300 truncate">{q.messages.at(-1).body}</span>
                    <span className="block text-sm text-slate-400 break-words">{q.side !== 'membro' && `${q.asker ?? 'Conta excluída'} · `}{formatDateTime(q.updated_at)}</span>
                    <span className="flex flex-wrap gap-2 mt-2">
                      <span className={`text-xs px-2 py-0.5 rounded-full border ${status.tone}`}>{status.label}</span>
                      {pendingReports(q) && <span className="text-xs px-2 py-0.5 rounded-full border bg-red-950 text-red-300 border-red-800">Denúncia para analisar</span>}
                    </span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-slate-500 shrink-0" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// Membro pergunta; responsáveis respondem. As regras de quem lê ficam no banco.
export default function QuestionsPage() {
  const [questions, setQuestions] = useState(null);
  const [asking, setAsking] = useState(false);
  const [params, setParams] = useSearchParams();
  // Chegou aviso novo (ex.: resposta): a lista se atualiza sozinha.
  const { items } = useNotifications({ limit: 1 });
  const lastNotice = items[0]?.id;

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('question_list');
    if (error) return toast.error(errorText(error));
    setQuestions(data);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load, lastNotice]);

  const openQuestion = (id) => setParams(id ? { duvida: id } : {});
  const received = questions?.filter((q) => q.side !== 'membro') ?? [];
  const mine = questions?.filter((q) => q.side === 'membro') ?? [];
  const open = questions?.find((q) => q.id === params.get('duvida'));

  return (
    <Sidebar>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-6 max-w-3xl">
        <div>
          <h1 className="text-2xl font-bold text-white mb-1">Dúvidas</h1>
          <p className="text-slate-400 text-sm">Pergunte aos responsáveis da igreja. O pastor vê todas as dúvidas.</p>
        </div>
        <button type="button" onClick={() => setAsking(true)} className="bg-red-600 hover:bg-red-500 text-white font-bold px-5 py-2.5 rounded-lg text-sm">Tirar uma dúvida</button>
      </div>
      {!questions && <p className="text-slate-400">Carregando...</p>}
      {received.length > 0 && <QuestionItems title="Para responder" questions={received} onOpen={openQuestion} />}
      {questions && <QuestionItems title="Minhas dúvidas" questions={mine} onOpen={openQuestion} />}
      {open && <QuestionThread key={open.id} question={open} onClose={() => openQuestion(null)} onChange={load} />}
      {asking && <QuestionForm onClose={() => setAsking(false)} onSent={(id) => { setAsking(false); load(); openQuestion(id); }} />}
    </Sidebar>
  );
}
