import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { UsersRound } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorText } from '../lib/texto';
import OrganizerPicker from './OrganizerPicker';

// Quem organiza o evento, com edição para a liderança.
export default function EventOrganizers({ eventId, canManage }) {
  const [people, setPeople] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('event_organizers_list', { p_event: eventId });
    if (error) return toast.error(errorText(error));
    setPeople(data);
  }, [eventId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('set_event_organizers', { p_event: eventId, p_people: draft.map((p) => p.id) });
    setBusy(false);
    if (error) return toast.error(errorText(error));
    toast.success('Organizadores atualizados.');
    setDraft(null);
    load();
  };

  if (!people || (people.length === 0 && !canManage)) return null;
  return (
    <div className="flex items-start gap-4">
      <UsersRound className="w-5 h-5 shrink-0 text-slate-400" />
      {draft ? (
        <div className="grid gap-3 flex-1 min-w-0">
          <OrganizerPicker value={draft} onChange={setDraft} />
          <div className="flex gap-3">
            <button type="button" onClick={() => setDraft(null)} className="px-4 py-2 rounded-lg font-semibold bg-slate-700 hover:bg-slate-600 text-white">Cancelar</button>
            <button type="button" disabled={busy} onClick={save} className="px-4 py-2 rounded-lg font-bold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white">Salvar</button>
          </div>
        </div>
      ) : (
        <div className="min-w-0">
          <p className="break-words">{people.length > 0 ? `Organização: ${people.map((p) => p.name ?? 'Sem nome').join(', ')}` : 'Sem organizadores'}</p>
          {canManage && <button type="button" onClick={() => setDraft(people)} className="text-red-400 hover:text-red-300 underline py-1">{people.length > 0 ? 'Alterar' : 'Escolher organizadores'}</button>}
        </div>
      )}
    </div>
  );
}
