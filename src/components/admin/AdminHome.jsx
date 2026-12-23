import React from 'react';
import { ChevronRight } from 'lucide-react';
import { churchAlerts, churchNumbers } from '../../lib/admin';
import { formatPrice } from '../../lib/saas';

export default function AdminHome({ churches, onOpen }) {
  const n = churchNumbers(churches);
  const attention = churches.map((c) => ({ ...c, alerts: churchAlerts(c) })).filter((c) => c.alerts.length > 0);
  const cards = [
    ['Entra por mês', formatPrice(n.monthly)],
    ['Assinaturas ativas', n.paying],
    ['Em teste grátis', n.trial],
    ['Pagamento pendente', n.late],
  ];

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-8">
        {cards.map(([label, value]) => (
          <div key={label} className="bg-slate-800/60 border border-slate-700 rounded-2xl p-4">
            <p className="text-xs md:text-sm text-slate-400">{label}</p>
            <p className="text-xl md:text-2xl font-bold text-white mt-1">{value}</p>
          </div>
        ))}
      </div>

      <h2 className="text-lg font-bold text-white mb-3">Precisa de atenção</h2>
      {attention.length === 0 ? (
        <p className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5 text-slate-400 text-sm">Tudo em dia. Nenhuma igreja precisa de você agora.</p>
      ) : (
        <ul className="grid gap-3">
          {attention.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onOpen(c.id)} className="w-full text-left flex items-center gap-3 bg-slate-800/60 border border-slate-700 hover:border-red-500 rounded-2xl p-4 transition">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-white break-words">{c.name}</span>
                  {c.alerts.map((a) => <span key={a} className="block text-sm text-amber-300">{a}</span>)}
                </span>
                <ChevronRight className="w-5 h-5 text-slate-500 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
