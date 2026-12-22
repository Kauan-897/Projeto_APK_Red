import React, { useState } from 'react';
import { isValidCpfOrCnpj, maskCpfCnpj, onlyDigits } from '../lib/documentos';
import { lookupCnpj } from '../lib/brasilapi';

// Campo de CPF/CNPJ com máscara; para CNPJ mostra a razão social (dado público)
// para a pessoa conferir quem será cobrado.
export default function DocumentField({ label, value, onChange, required = false }) {
  const [company, setCompany] = useState(null);
  const [lookingUp, setLookingUp] = useState(false);
  const digits = onlyDigits(value);

  const handleChange = async (e) => {
    const masked = maskCpfCnpj(e.target.value);
    onChange(masked);
    setCompany(null);
    const d = onlyDigits(masked);
    if (d.length === 14 && isValidCpfOrCnpj(d)) {
      setLookingUp(true);
      setCompany({ doc: d, ...((await lookupCnpj(d)) ?? { notFound: true }) });
      setLookingUp(false);
    }
  };
  // Ignora a resposta de um número que já foi trocado.
  const info = company?.doc === digits ? company : null;

  return (
    <div className="grid gap-2">
      <label className="grid gap-1 text-sm text-slate-300 font-semibold">{label}
        <input className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-3 text-white font-normal outline-none focus:border-red-500"
          value={value} onChange={handleChange} placeholder="CPF ou CNPJ" inputMode="numeric" autoComplete="off" required={required} />
      </label>
      {digits.length >= 11 && !isValidCpfOrCnpj(value) && <p className="text-xs text-red-400">Número inválido. Confira os dígitos.</p>}
      {lookingUp && <p className="text-xs text-slate-400">Consultando o CNPJ na Receita Federal...</p>}
      {info && !info.notFound && !info.unavailable && (
        <div className="rounded-lg border border-slate-600 bg-slate-900/60 px-4 py-3 text-sm">
          <p className="text-white font-semibold break-words">{info.razaoSocial}</p>
          <p className="text-slate-400">
            {[info.nomeFantasia, info.cidade].filter(Boolean).join(' · ')}
            {info.situacao && (
              <span className={info.situacao === 'ATIVA' ? 'text-emerald-400' : 'text-amber-400'}> · Situação: {info.situacao}</span>
            )}
          </p>
        </div>
      )}
      {info?.notFound && <p className="text-xs text-amber-400">Não encontramos este CNPJ na Receita. Confira o número.</p>}
      {info?.unavailable && <p className="text-xs text-slate-400">Não foi possível consultar a Receita agora. Você pode continuar mesmo assim.</p>}
    </div>
  );
}
