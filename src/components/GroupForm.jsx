import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { WEEKDAYS } from '../lib/grupos';
import { errorText } from '../lib/texto';
import Modal from './Modal';

const input = 'w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white outline-none focus:border-red-500';
const label = 'grid gap-1 text-sm text-slate-300';

// Criar ou editar um grupo. Só a gestão da igreja (canManage) escolhe os líderes.
export default function GroupForm({ group, members, canManage, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: group?.name ?? '', description: group?.description ?? '', weekday: group?.weekday ?? '',
    time: group?.start_time ?? '', neighborhood: group?.neighborhood ?? '', address: group?.address ?? '',
  });
  const [leaders, setLeaders] = useState(group?.leaders ?? []);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    const { data, error } = await supabase.rpc('save_group', {
      p_id: group?.id ?? null, p_name: form.name, p_description: form.description,
      p_weekday: form.weekday === '' ? null : Number(form.weekday), p_time: form.time || null,
      p_neighborhood: form.neighborhood, p_address: form.address,
      p_leaders: canManage ? leaders.map((l) => l.id) : null,
    });
    setSaving(false);
    if (error) return toast.error(errorText(error));
    toast.success(group ? 'Grupo atualizado.' : 'Grupo criado.');
    onSaved(data);
  };

  return (
    <Modal title={group ? 'Editar grupo' : 'Novo grupo'} onClose={onClose}>
      <form onSubmit={save} className="p-4 md:p-5 grid gap-4">
        <label className={label}>Nome do grupo
          <input value={form.name} onChange={set('name')} required minLength={2} maxLength={80} placeholder="Ex: Grupo do Centro" className={input} />
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label className={label}>Dia
            <select value={form.weekday} onChange={set('weekday')} className={input}>
              <option value="">A combinar</option>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </label>
          <label className={label}>Horário
            <input type="time" value={form.time} onChange={set('time')} className={input} />
          </label>
        </div>
        <label className={label}>Bairro
          <input value={form.neighborhood} onChange={set('neighborhood')} maxLength={80} className={input} />
          <span className="text-xs text-slate-500">Todos da igreja veem.</span>
        </label>
        <label className={label}>Endereço completo
          <input value={form.address} onChange={set('address')} maxLength={200} className={input} />
          <span className="text-xs text-slate-500">Só os participantes e quem cuida do grupo veem.</span>
        </label>
        <label className={label}>Descrição (opcional)
          <textarea value={form.description} onChange={set('description')} maxLength={500} rows={2} className={input} />
        </label>
        {canManage && (
          <div className={label}>
            <label htmlFor="grupo-lider">Líderes</label>
            {leaders.length > 0 && (
              <ul className="flex flex-wrap gap-2 mb-1">
                {leaders.map((l) => (
                  <li key={l.id} className="flex items-center gap-1 bg-slate-700 text-white rounded-full pl-3 pr-1 py-1">
                    {l.name ?? 'Sem nome'}
                    <button type="button" onClick={() => setLeaders(leaders.filter((x) => x.id !== l.id))} aria-label={`Tirar ${l.name} da liderança`} className="p-1 text-slate-300 hover:text-white"><X className="w-4 h-4" /></button>
                  </li>
                ))}
              </ul>
            )}
            <select id="grupo-lider" value="" className={input}
              onChange={(e) => { const m = members.find((x) => x.id === e.target.value); if (m) setLeaders([...leaders, { id: m.id, name: m.full_name }]); }}>
              <option value="">Adicionar líder...</option>
              {members.filter((m) => !leaders.some((l) => l.id === m.id)).map((m) => <option key={m.id} value={m.id}>{m.full_name ?? 'Sem nome'}</option>)}
            </select>
          </div>
        )}
        <button disabled={saving} className="bg-red-600 hover:bg-red-500 text-white font-bold px-5 py-3 rounded-lg transition disabled:opacity-50">
          {saving ? 'Salvando...' : 'Salvar'}
        </button>
      </form>
    </Modal>
  );
}
