// Monta o arquivo .zip do backup: um CSV por assunto, que abre direto no Excel.
import { strToU8, zipSync } from 'fflate';
import { ROLE_LABELS } from './saas';

// Texto que começa com = + - @ seria executado como fórmula pelo Excel.
const cell = (value) => {
  const text = String(value ?? '');
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

// "sep" ; e BOM: é o que o Excel em português espera para separar colunas e mostrar acentos.
export const toCsv = (rows) => {
  const headers = Object.keys(rows[0]);
  return '\ufeff' + [headers, ...rows.map((r) => headers.map((h) => r[h]))].map((r) => r.map(cell).join(';')).join('\r\n');
};

const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'igreja';

export function buildBackup(backup, now = new Date()) {
  const sheets = Object.entries(backup.planilhas).filter(([, rows]) => rows?.length);
  const readme = [
    `Backup de ${backup.igreja}`,
    `Feito em ${now.toLocaleString('pt-BR')}`,
    `Tipo: ${backup.escopo === 'completo' ? 'completo' : 'eventos, escalas e grupos'}`,
    '',
    ...(sheets.length ? sheets.map(([name, rows]) => `${name}.csv: ${rows.length} linha(s)`) : ['Ainda não há dados cadastrados.']),
    '',
    'Abra os arquivos .csv no Excel ou no Google Planilhas.',
    'Esta é uma cópia para consulta: ela não restaura o app sozinha.',
    '',
    'ATENÇÃO: contém dados pessoais e religiosos, protegidos pela LGPD.',
    'Guarde em local seguro, não envie por grupos de mensagem e apague as cópias antigas.',
  ].join('\r\n');

  const files = { 'LEIA-ME.txt': strToU8('\ufeff' + readme) };
  for (const [name, rows] of sheets) files[`${name}.csv`] = strToU8(toCsv(rows.map((r) => (r.Cargo ? { ...r, Cargo: ROLE_LABELS[r.Cargo] ?? r.Cargo } : r))));
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  return { name: `backup-${slug(backup.igreja)}-${day}.zip`, bytes: zipSync(files), sheets: sheets.length };
}

export function downloadFile(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
