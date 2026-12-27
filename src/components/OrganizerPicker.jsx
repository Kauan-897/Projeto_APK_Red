import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorText } from '../lib/texto';

// Escolhe os organizadores. value: [{ id, name }]
export default function OrganizerPicker({ value, onChange }) {
  const [people, setPeople] = useState([]);

  useEffect(() => {
    supabase.rpc('organizer_candidates').then(({ data, error }) => {
      if (error) toast.error(errorText(error));
      else setPeople(data);
    });
  }, []);

  return (
    <div className="grid gap-2 text-sm text-slate-300 w-full min-w-0">
      <label htmlFor="organizadores">Organizadores (opcional)</label>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((p) => (
            <li key={p.id} className="flex items-center gap-1 bg-slate-700 text-white rounded-full pl-3 pr-1 py-1 min-w-0">
              <span className="break-words min-w-0">{p.name ?? 'Sem nome'}</span>
              <button type="button" onClick={() => onChange(value.filter((x) => x.id !== p.id))} aria-label={`Tirar ${p.name ?? 'pessoa'} da organização`} className="p-1 text-slate-300 hover:text-white"><X className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {value.length < 10 && (
        <select id="organizadores" value="" className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm outline-none focus:border-red-500"
          onChange={(e) => { const p = people.find((x) => x.id === e.target.value); if (p) onChange([...value, { id: p.id, name: p.full_name }]); }}>
          <option value="">Adicionar pessoa...</option>
          {people.filter((p) => !value.some((x) => x.id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name ?? 'Sem nome'}</option>)}
        </select>
      )}
      <p className="text-xs text-slate-400">Recebem as dúvidas do evento, junto com o pastor. Aparecem a liderança e membros com 18 anos ou mais no cadastro.</p>
    </div>
  );
}
