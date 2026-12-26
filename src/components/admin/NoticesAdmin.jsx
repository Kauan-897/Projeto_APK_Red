import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../../lib/supabase';
import { HIGHLIGHT_DAYS, NOTICE_KINDS, plural, reachText } from '../../lib/avisos';
import { formatDate } from '../../lib/saas';
import NoticeCard from '../NoticeCard';

const field = 'bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm outline-none focus:border-red-500 w-full';
const EMPTY = { kind: 'novidade', title: '', body: '', target: 'lideranca_teste', days: 3 };
const TARGETS = [
  ['lideranca_teste', 'Igrejas de teste: liderança'],
  ['todos_teste', 'Igrejas de teste: todos'],
  ['lideranca', 'Todas as igrejas: liderança'],
  ['todos', 'Todas as igrejas: todos'],
];
const targetOf = (n) => n.audience + (n.only_test ? '_teste' : '');

export default function NoticesAdmin() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const load = useCallback(async () => {
    const { data: result, error } = await supabase.rpc('announce_list');
    if (error) return toast.error(error.message);
    setData(result);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  if (!data) return <p className="text-slate-500">Carregando...</p>;
  const reach = data.reach[form.target];

  const send = async (e) => {
    e.preventDefault();
    if (!window.confirm(`Enviar "${form.title.trim()}" para ${reachText(reach)}?`)) return;
    setBusy(true);
    const { data: total, error } = await supabase.rpc('announce_send', {
      p_kind: form.kind, p_title: form.title, p_body: form.body,
      p_audience: form.target.replace('_teste', ''), p_only_test: form.target.endsWith('_teste'), p_highlight_days: Number(form.days),
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(`Aviso enviado para ${plural(total, 'pessoa', 'pessoas')}.`);
    setForm(EMPTY);
    load();
  };

  const cancel = async (n) => {
    if (!window.confirm(`Cancelar "${n.title}"?\nEle some para todas as pessoas, até para quem já viu.`)) return;
    const { error } = await supabase.rpc('announce_cancel', { p_id: n.id });
    if (error) return toast.error(error.message);
    toast.success('Aviso cancelado.');
    load();
  };

  const reuse = (n) => {
    setForm({ ...EMPTY, kind: n.kind, title: n.title, body: n.body });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="grid lg:grid-cols-2 gap-6 items-start">
      <form onSubmit={send} className="bg-slate-800/60 border border-slate-700 rounded-2xl p-4 md:p-5 grid gap-4 min-w-0">
        <h2 className="text-lg font-bold text-white">Novo aviso</h2>
        <label className="grid gap-1 text-sm text-slate-300">Tipo
          <select value={form.kind} onChange={set('kind')} className={field}>
            {Object.entries(NOTICE_KINDS).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-slate-300">Título
          <input value={form.title} onChange={set('title')} required minLength={3} maxLength={80} placeholder="Ex.: manutenção no sábado à noite" className={field} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">Mensagem
          <textarea value={form.body} onChange={set('body')} required rows={4} maxLength={1000} placeholder="O que muda, quando e se a pessoa precisa fazer algo" className={field} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">Quem recebe
          <select value={form.target} onChange={set('target')} className={field}>
            {TARGETS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <span className="text-xs text-slate-400">{reach.people === 0 ? 'Ninguém receberia este aviso.' : `Vai para ${reachText(reach)}.`}{form.target.startsWith('lideranca') && ' Liderança: pastores e administradores.'}</span>
        </label>
        <label className="grid gap-1 text-sm text-slate-300">Destacar no topo das telas?
          <select value={form.days} onChange={set('days')} className={field}>
            {HIGHLIGHT_DAYS.map(([days, label]) => <option key={days} value={days}>{label}</option>)}
          </select>
        </label>
        {(form.title.trim() || form.body.trim()) && (
          <div className="grid gap-1 min-w-0">
            <p className="text-sm text-slate-300">Como vai aparecer</p>
            <NoticeCard kind={form.kind} title={form.title} body={form.body} />
          </div>
        )}
        <button disabled={busy || reach.people === 0} className="justify-self-end px-5 py-2.5 rounded-lg text-sm font-bold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white">Enviar aviso</button>
      </form>

      <section className="min-w-0">
        <h2 className="text-lg font-bold text-white mb-3">Avisos enviados</h2>
        {data.items.length === 0 ? (
          <p className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5 text-slate-400 text-sm">Nenhum aviso ainda. Envie o primeiro só para as igrejas de teste e veja como fica.</p>
        ) : (
          <ul className="grid gap-3">
            {data.items.map((n) => (
              <li key={n.id} className={`bg-slate-800/60 border border-slate-700 rounded-2xl p-4 min-w-0 ${n.cancelled ? 'opacity-60' : ''}`}>
                <p className="text-xs text-slate-400">{NOTICE_KINDS[n.kind].label} · {formatDate(n.created_at)}{n.cancelled && ' · Cancelado'}</p>
                <p className="font-semibold text-white break-words">{n.title}</p>
                <p className="text-sm text-slate-300 whitespace-pre-wrap break-words">{n.body}</p>
                <p className="text-xs text-slate-400 mt-2">{TARGETS.find(([id]) => id === targetOf(n))[1]}</p>
                {!n.cancelled && <p className="text-xs text-slate-400">Visto por {n.seen} de {plural(n.recipients, 'pessoa', 'pessoas')}</p>}
                <div className="flex gap-4 mt-2 text-sm">
                  <button type="button" onClick={() => reuse(n)} className="py-1 text-slate-300 hover:text-white underline">Usar de novo</button>
                  {!n.cancelled && <button type="button" onClick={() => cancel(n)} className="py-1 text-red-400 hover:text-red-300 underline">Cancelar aviso</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
