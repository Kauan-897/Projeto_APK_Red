import React from 'react';
import { Megaphone, X } from 'lucide-react';
import { NOTICE_KINDS } from '../lib/avisos';

// Aparência do aviso em destaque. Sem onClose, serve de prévia no painel.
export default function NoticeCard({ kind, title, body, onClose }) {
  const { label, tone } = NOTICE_KINDS[kind] ?? NOTICE_KINDS.novidade;
  return (
    <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${tone}`}>
      <Megaphone className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0 break-words">
        <p><span className="sr-only">{label}: </span><b>{title}</b></p>
        <p className="whitespace-pre-wrap opacity-90">{body}</p>
      </div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Fechar aviso" className="shrink-0 -m-1.5 p-2.5 rounded-lg hover:bg-white/10">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
