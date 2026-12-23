import React from 'react';
import { AUDIT_LABELS, auditDetail, formatDateTime } from '../lib/audit';

// Lista do registro de operações (o que foi feito, quando e por quem).
export default function AuditList({ items, empty = 'Nenhuma operação registrada.' }) {
  if (items.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-700">
      {items.map((a) => {
        const detail = auditDetail(a);
        return (
          <li key={a.id} className="py-3 text-sm">
            <p className="text-slate-200 break-words"><b className="font-semibold">{AUDIT_LABELS[a.action] ?? a.action}</b>{detail && ` · ${detail}`}</p>
            <p className="text-xs text-slate-500 mt-0.5">{formatDateTime(a.at)}{a.actor && ` · ${a.actor}`}</p>
          </li>
        );
      })}
    </ul>
  );
}
