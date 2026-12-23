// Pequenos Grupos: textos e datas.
export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const whenText = (g) =>
  [g.weekday !== null && WEEKDAYS[g.weekday], g.start_time && `às ${g.start_time}`].filter(Boolean).join(' ') || 'Dia a combinar';

export const leadersText = (g) => g.leaders.map((l) => l.name ?? 'Sem nome').join(' e ') || 'Sem líder';

// Datas do banco (AAAA-MM-DD) sem passar por fuso horário.
export const brDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');

export const localToday = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

export const mapsLink = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
