import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ExternalLink, Pencil, Play, Plus, Search, Trash2, Video, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import Sidebar from '../components/Sidebar';
import { formatDate } from '../lib/saas';
import { PLATFORM_LABELS, parseVideo } from '../lib/video';

const MANAGERS = ['pastor', 'admin', 'supervisor', 'lider_homem', 'lider_mulher', 'desenvolvedor'];
const normalize = (s) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const errorText = (error) => error.message.replace(/^ASSINATURA_INATIVA:\s*/, '');

function Modal({ title, onClose, wide, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={wide ? onClose : undefined}>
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

function Player({ video, onClose }) {
  const info = parseVideo(video.url);
  return (
    <Modal title={video.title} onClose={onClose} wide>
      {info?.embed && (
        <iframe
          src={info.embed}
          title={video.title}
          className="w-full aspect-video max-h-[65dvh] bg-black"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          allowFullScreen
        />
      )}
      <div className="p-4 md:p-5 grid gap-4">
        {video.description && <p className="text-slate-300 text-sm whitespace-pre-wrap break-words">{video.description}</p>}
        {info && (
          <a href={info.url} target="_blank" rel="noopener noreferrer"
            className={`inline-flex items-center justify-center gap-2 font-semibold rounded-lg px-4 py-2 sm:justify-self-start ${info.embed ? 'text-slate-300 bg-slate-800 hover:bg-slate-700 text-sm' : 'text-white bg-red-600 hover:bg-red-500'}`}>
            <ExternalLink className="w-4 h-4" /> {info.embed ? `Não abriu? Assistir no ${PLATFORM_LABELS[info.platform]}` : 'Assistir no site do vídeo'}
          </a>
        )}
      </div>
    </Modal>
  );
}

function VideoForm({ video, churchId, onClose, onSaved }) {
  const [url, setUrl] = useState(video?.url ?? '');
  const [title, setTitle] = useState(video?.title ?? '');
  const [description, setDescription] = useState(video?.description ?? '');
  const [saving, setSaving] = useState(false);
  const info = parseVideo(url);
  const input = 'w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white outline-none focus:border-red-500';

  const save = async (e) => {
    e.preventDefault();
    if (!info || !title.trim()) return;
    setSaving(true);
    const row = { title: title.trim(), url: info.url, platform: info.platform, description: description.trim() || null };
    const { data, error } = video
      ? await supabase.from('videos').update(row).eq('id', video.id).select('id')
      : await supabase.from('videos').insert({ ...row, church_id: churchId }).select('id');
    setSaving(false);
    if (error) return toast.error(errorText(error));
    if (!data?.length) return toast.error('Este vídeo não existe mais ou você não pode alterá-lo.');
    toast.success(video ? 'Vídeo atualizado.' : 'Vídeo publicado! A igreja foi avisada.');
    onSaved();
  };

  return (
    <Modal title={video ? 'Editar vídeo' : 'Publicar vídeo'} onClose={onClose}>
      <form onSubmit={save} className="p-4 md:p-5 grid gap-4">
        <label className="grid gap-1 text-sm text-slate-300">
          Link do vídeo
          <input value={url} onChange={(e) => setUrl(e.target.value)} required inputMode="url" autoCapitalize="none" placeholder="Cole aqui o link do YouTube ou Vimeo" className={input} />
          {url.trim() && !info && <span className="text-xs text-red-400">Link inválido. Copie o endereço completo do vídeo.</span>}
          {info?.embed && <span className="text-xs text-emerald-400">{PLATFORM_LABELS[info.platform]}: vai tocar dentro do app.</span>}
          {info && !info.embed && <span className="text-xs text-amber-300">Este link vai abrir fora do app, em outra aba.</span>}
        </label>
        <label className="grid gap-1 text-sm text-slate-300">
          Título
          <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder="Ex: Culto de domingo" className={input} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">
          Descrição (opcional)
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={3} className={input} />
        </label>
        <button disabled={saving || !info || !title.trim()} className="bg-red-600 hover:bg-red-500 text-white font-bold px-5 py-3 rounded-lg transition disabled:opacity-50">
          {saving ? 'Salvando...' : video ? 'Salvar' : 'Publicar'}
        </button>
      </form>
    </Modal>
  );
}

export default function VideosPage() {
  const { profile } = useAuth();
  const churchId = profile?.church_id;
  const canManage = churchId && MANAGERS.includes(profile?.role);
  const [videos, setVideos] = useState(null); // null = carregando
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null); // {} = novo vídeo
  // O vídeo aberto fica no endereço: avisos e o Dashboard levam direto a ele.
  const [params, setParams] = useSearchParams();
  const watchingId = params.get('assistir');

  const load = useCallback(async () => {
    if (!churchId) { setVideos([]); return; }
    const { data, error } = await supabase.from('videos').select('*').eq('church_id', churchId).order('created_at', { ascending: false });
    setFailed(Boolean(error));
    if (!error) setVideos(data);
  }, [churchId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
  }, [load]);

  const closePlayer = useCallback(() => setParams({}, { replace: true }), [setParams]);
  const closeForm = useCallback(() => setEditing(null), []);
  const watching = videos?.find((v) => v.id === watchingId);

  const remove = async (video) => {
    if (!window.confirm(`Remover "${video.title}" da lista? O vídeo original continua no site onde foi publicado.`)) return;
    const { data, error } = await supabase.from('videos').delete().eq('id', video.id).select('id');
    if (error) return toast.error(errorText(error));
    if (!data?.length) return toast.error('Você não pode remover este vídeo.');
    toast.success('Vídeo removido.');
    load();
  };

  const term = normalize(search.trim());
  const shown = (videos ?? []).filter((v) => !term || normalize(`${v.title} ${v.description ?? ''}`).includes(term));

  return (
    <Sidebar>
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-white mb-1">Vídeos</h1>
          <p className="text-slate-400">Cultos, estudos e recados da sua igreja</p>
        </div>
        {canManage && (
          <button onClick={() => setEditing({})} className="flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 text-white font-bold px-4 py-3 sm:py-2 rounded-lg transition">
            <Plus className="w-4 h-4" /> Publicar vídeo
          </button>
        )}
      </div>

      {videos?.length > 0 && (
        <label className="flex items-center gap-3 bg-slate-800 border border-slate-700 rounded-lg px-4 mb-6 max-w-md">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Pesquisar vídeos" aria-label="Pesquisar vídeos" className="w-full bg-transparent py-3 text-white outline-none" />
        </label>
      )}

      {watchingId && videos && !watching && (
        <p className="mb-6 text-sm text-amber-300">Este vídeo não está mais disponível.</p>
      )}

      {failed ? (
        <div className="text-slate-400">
          Não foi possível carregar os vídeos. <button onClick={load} className="text-red-400 underline">Tentar de novo</button>
        </div>
      ) : videos === null ? (
        <p className="text-slate-400">Carregando vídeos...</p>
      ) : shown.length === 0 ? (
        <div className="py-16 px-4 flex flex-col items-center text-center text-slate-400 border border-dashed border-slate-700 rounded-2xl">
          <Video className="w-12 h-12 mb-4 opacity-40" />
          <p className="font-bold text-white">{videos.length ? 'Nenhum vídeo encontrado' : 'Nenhum vídeo publicado ainda'}</p>
          {!videos.length && canManage && <p className="text-sm mt-1">Cole um link do YouTube para publicar o primeiro.</p>}
        </div>
      ) : (
        <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-6">
          {shown.map((v) => (
            <li key={v.id} className="bg-slate-800 border border-slate-700 rounded-2xl overflow-hidden flex flex-col">
              <button type="button" onClick={() => setParams({ assistir: v.id })} aria-label={`Assistir ${v.title}`}
                className="group h-32 md:h-36 w-full flex items-center justify-center bg-gradient-to-br from-red-950 via-slate-900 to-slate-800">
                <span className="w-14 h-14 rounded-full bg-red-600 group-hover:bg-red-500 group-hover:scale-110 transition flex items-center justify-center shadow-lg">
                  <Play className="w-6 h-6 text-white fill-white ml-0.5" />
                </span>
              </button>
              <div className="p-4 flex-1 flex flex-col">
                <h2 className="font-bold text-white line-clamp-2 break-words">{v.title}</h2>
                {v.description && <p className="text-sm text-slate-400 mt-1 line-clamp-2 break-words">{v.description}</p>}
                <div className="flex items-center justify-between gap-2 mt-auto pt-3">
                  <span className="text-xs text-slate-500">{formatDate(v.created_at)}</span>
                  {canManage && (
                    <span className="flex">
                      <button onClick={() => setEditing(v)} aria-label={`Editar ${v.title}`} className="p-2 text-slate-400 hover:text-white"><Pencil className="w-4 h-4" /></button>
                      <button onClick={() => remove(v)} aria-label={`Remover ${v.title}`} className="p-2 text-slate-400 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                    </span>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {watching && <Player video={watching} onClose={closePlayer} />}
      {editing && (
        <VideoForm video={editing.id ? editing : null} churchId={churchId} onClose={closeForm} onSaved={() => { closeForm(); load(); }} />
      )}
    </Sidebar>
  );
}
