import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { DatabaseBackup, Download, ShieldAlert } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import Sidebar from '../components/Sidebar';
import Modal from '../components/Modal';

const card = 'bg-slate-800/60 border border-slate-700 rounded-2xl p-4 md:p-6 mb-6';
const when = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

// Pede a senha de novo: o banco só entrega o backup a quem a digitou há poucos minutos.
function PasswordModal({ email, onClose, onDone }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { error: loginError } = await supabase.auth.signInWithPassword({ email, password });
      if (loginError) {
        toast.error(loginError.code === 'invalid_credentials' ? 'Senha incorreta.' : 'Não foi possível conferir a senha. Tente de novo em instantes.');
        return;
      }
      const { data, error } = await supabase.rpc('church_backup');
      if (error) {
        toast.error(error.message.replace(/^SENHA_NECESSARIA:\s*/, ''));
        return;
      }
      const { buildBackup, downloadFile } = await import('../lib/backup');
      const file = buildBackup(data);
      downloadFile(file.name, file.bytes);
      toast.success('Backup baixado. Guarde em um local seguro.');
      onDone();
    } catch {
      toast.error('Não foi possível gerar o arquivo. Confira a internet e tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Confirme sua senha" onClose={onClose}>
      <form onSubmit={submit} className="p-4 md:p-5 grid gap-4">
        <input type="email" value={email} readOnly autoComplete="username" className="sr-only" tabIndex={-1} aria-hidden="true" />
        <label className="grid gap-1 text-sm text-slate-300">Senha da sua conta
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white outline-none focus:border-red-500" />
        </label>
        <button disabled={busy} className="flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 text-white font-bold px-5 py-3 rounded-lg disabled:opacity-50">
          <Download className="w-4 h-4" /> {busy ? 'Preparando...' : 'Baixar backup'}
        </button>
      </form>
    </Modal>
  );
}

export default function BackupPage() {
  const { profile } = useAuth();
  const [status, setStatus] = useState(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('backup_status');
    setFailed(Boolean(error) || !data);
    if (data) setStatus(data);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  const close = useCallback(() => setAsking(false), []);

  const changeFrequency = async (e) => {
    const frequency = e.target.value;
    const { error } = await supabase.rpc('set_backup_frequency', { p_frequency: frequency });
    if (error) return toast.error(error.message);
    setStatus((s) => ({ ...s, frequency }));
    toast.success('Lembrete atualizado.');
  };

  const full = status?.escopo === 'completo';

  return (
    <Sidebar>
      <h1 className="text-3xl font-bold text-white mb-1">Backup</h1>
      <p className="text-slate-400 mb-6">Uma cópia dos dados da igreja no seu computador ou celular</p>

      {failed ? (
        <div className="text-slate-400">Não foi possível carregar. <button onClick={load} className="text-red-400 underline">Tentar de novo</button></div>
      ) : !status ? (
        <p className="text-slate-400">Carregando...</p>
      ) : (
        <div className="max-w-3xl">
          <section className={card}>
            <h2 className="text-lg font-bold text-white mb-2 flex items-center gap-2"><DatabaseBackup className="w-5 h-5 text-slate-400" /> Baixar agora</h2>
            <p className="text-sm text-slate-300 mb-2">
              {full
                ? 'Inclui membros, ministérios, eventos, escalas, presenças, grupos, filiais e vídeos.'
                : 'Inclui eventos, escalas e grupos. O backup completo é feito pelo pastor ou administrador.'}
              {' '}São planilhas em um arquivo .zip, que abrem no Excel.
            </p>
            <p className="text-sm text-slate-400 mb-4">Último backup seu: <b className="text-slate-200">{status.last_backup_at ? when(status.last_backup_at) : 'nenhum ainda'}</b></p>
            <button onClick={() => setAsking(true)} className="w-full sm:w-auto flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 text-white font-bold px-5 py-3 rounded-lg">
              <Download className="w-4 h-4" /> Fazer backup
            </button>
            <p className="mt-4 flex gap-3 rounded-xl border border-amber-700/60 bg-amber-950/40 px-4 py-3 text-sm text-amber-100">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <span>O arquivo tem dados pessoais dos membros. Guarde em um local seguro, não envie em grupos de mensagem e apague as cópias antigas. É uma cópia para consulta: não restaura o app sozinha.</span>
            </p>
          </section>

          <section className={card}>
            <label className="grid gap-2 text-sm text-slate-300">
              <span className="text-lg font-bold text-white">Lembrar de fazer backup</span>
              <select value={status.frequency} onChange={changeFrequency} className="sm:max-w-xs bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white">
                <option value="semanal">Toda semana</option>
                <option value="mensal">Todo mês</option>
                <option value="desligado">Não lembrar</option>
              </select>
            </label>
          </section>

          {full && status.history.length > 0 && (
            <section className={card}>
              <h2 className="text-lg font-bold text-white mb-3">Quem baixou</h2>
              <ul className="divide-y divide-slate-700 text-sm">
                {status.history.map((h) => (
                  <li key={h.at} className="py-3 flex flex-wrap justify-between gap-x-4 gap-y-1">
                    <span className="text-slate-200 break-words min-w-0">{h.name ?? 'Conta excluída'}{h.escopo === 'parcial' && ' (parcial)'}</span>
                    <span className="text-slate-400">{when(h.at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {asking && <PasswordModal email={profile.email} onClose={close} onDone={() => { close(); load(); }} />}
    </Sidebar>
  );
}
