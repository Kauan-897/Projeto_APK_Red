import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { brDate, localToday } from '../lib/grupos';
import { errorText } from '../lib/texto';
import Modal from './Modal';

const input = 'w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white outline-none focus:border-red-500';

function MeetingForm({ groupId, meeting, meetings, people, onClose, onSaved }) {
  const [date, setDate] = useState(meeting?.date ?? localToday());
  const [visitors, setVisitors] = useState(String(meeting?.visitors ?? 0));
  const [present, setPresent] = useState(() => new Set((meeting?.people ?? []).filter((p) => p.present).map((p) => p.id)));
  const [saving, setSaving] = useState(false);
  // Ao corrigir: quem estava registrado naquele dia + quem entrou no grupo depois.
  const recorded = meeting?.people ?? [];
  const list = [...recorded, ...people.filter((p) => !recorded.some((r) => r.id === p.id)).map((p) => ({ id: p.id, name: p.full_name }))];
  const repeated = !meeting && meetings.some((m) => m.date === date);

  const toggle = (id) => {
    const next = new Set(present);
    if (!next.delete(id)) next.add(id);
    setPresent(next);
  };

  const save = async (e) => {
    e.preventDefault();
    if (repeated) return;
    setSaving(true);
    const { error } = await supabase.rpc('save_group_meeting', {
      p_group: groupId, p_date: date, p_visitors: Number(visitors) || 0, p_present: [...present],
    });
    setSaving(false);
    if (error) return toast.error(errorText(error));
    toast.success('Presença salva.');
    onSaved();
  };

  return (
    <Modal title={meeting ? `Encontro de ${brDate(meeting.date)}` : 'Registrar encontro'} onClose={onClose}>
      <form onSubmit={save} className="p-4 md:p-5 grid gap-4">
        {!meeting && (
          <label className="grid gap-1 text-sm text-slate-300">Data
            <input type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} required className={input} />
            {repeated && <span className="text-xs text-amber-300">Já existe um encontro nesta data. Feche e toque no lápis para corrigir.</span>}
          </label>
        )}
        <fieldset>
          <legend className="text-sm text-slate-300 mb-2">Quem veio? ({present.size} de {list.length})</legend>
          <div className="grid gap-2">
            {list.map((p) => (
              <label key={p.id} className={`flex items-center gap-3 rounded-lg border px-4 py-3 cursor-pointer ${present.has(p.id) ? 'border-emerald-600 bg-emerald-600/10 text-white' : 'border-slate-700 text-slate-300'}`}>
                <input type="checkbox" checked={present.has(p.id)} onChange={() => toggle(p.id)} className="w-5 h-5 shrink-0 accent-emerald-500" />
                <span className="break-words min-w-0">{p.name ?? 'Sem nome'}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="grid gap-1 text-sm text-slate-300">Visitantes (só a quantidade)
          <input type="number" min="0" max="999" inputMode="numeric" value={visitors} onChange={(e) => setVisitors(e.target.value)} className={input} />
        </label>
        <button disabled={saving || repeated} className="bg-red-600 hover:bg-red-500 text-white font-bold px-5 py-3 rounded-lg transition disabled:opacity-50">
          {saving ? 'Salvando...' : 'Salvar presença'}
        </button>
      </form>
    </Modal>
  );
}

// Encontros e presença: só aparece para quem cuida do grupo.
export default function GroupMeetings({ groupId, people, onChanged }) {
  const [meetings, setMeetings] = useState(null);
  const [editing, setEditing] = useState(null); // {} = novo encontro

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('group_meetings', { p_group: groupId });
    if (error) return toast.error(errorText(error));
    setMeetings(data);
  }, [groupId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  const closeForm = useCallback(() => setEditing(null), []);

  const remove = async (m) => {
    if (!window.confirm(`Apagar o encontro de ${brDate(m.date)} e a presença dele?`)) return;
    const { error } = await supabase.rpc('delete_group_meeting', { p_meeting: m.id });
    if (error) return toast.error(errorText(error));
    toast.success('Encontro apagado.');
    load();
    onChanged();
  };

  return (
    <section className="bg-slate-800/60 border border-slate-700 rounded-2xl p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-bold text-white">Encontros</h2>
        <button onClick={() => setEditing({})} disabled={!meetings} className="flex items-center gap-2 bg-red-600 hover:bg-red-500 text-white text-sm font-bold px-4 py-2 rounded-lg disabled:opacity-50">
          <Plus className="w-4 h-4" /> Registrar presença
        </button>
      </div>
      {meetings === null ? <p className="text-sm text-slate-400">Carregando...</p>
        : meetings.length === 0 ? <p className="text-sm text-slate-400">Nenhum encontro registrado ainda.</p>
          : (
            <ul className="divide-y divide-slate-700">
              {meetings.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-white font-medium">{brDate(m.date)}</p>
                    <p className="text-sm text-slate-400">
                      {m.people.filter((p) => p.present).length} de {m.people.length} presentes{m.visitors > 0 && ` · ${m.visitors} visitante${m.visitors > 1 ? 's' : ''}`}
                    </p>
                  </div>
                  <span className="flex shrink-0">
                    <button onClick={() => setEditing(m)} aria-label={`Corrigir encontro de ${brDate(m.date)}`} className="p-2 text-slate-400 hover:text-white"><Pencil className="w-4 h-4" /></button>
                    <button onClick={() => remove(m)} aria-label={`Apagar encontro de ${brDate(m.date)}`} className="p-2 text-slate-400 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                  </span>
                </li>
              ))}
            </ul>
          )}
      {editing && (
        <MeetingForm groupId={groupId} meeting={editing.id ? editing : null} meetings={meetings} people={people}
          onClose={closeForm} onSaved={() => { closeForm(); load(); onChanged(); }} />
      )}
    </section>
  );
}
