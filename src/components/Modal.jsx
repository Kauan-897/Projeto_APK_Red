import React, { useEffect } from 'react';
import { X } from 'lucide-react';

// Janela sobre a tela. closeOnBackdrop: só em janelas sem formulário, para um
// toque fora não apagar o que foi digitado.
export default function Modal({ title, onClose, wide, closeOnBackdrop, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={closeOnBackdrop ? onClose : undefined}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className={`bg-[#1e293b] w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} rounded-2xl shadow-xl border border-slate-700 max-h-[90dvh] overflow-y-auto`}>
        <div className="flex justify-between items-start gap-3 p-4 md:p-5 border-b border-slate-800">
          <h3 className="font-bold text-white text-lg break-words min-w-0">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Fechar" className="text-slate-400 hover:text-white p-1 shrink-0"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
