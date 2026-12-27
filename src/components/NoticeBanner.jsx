import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import NoticeCard from './NoticeCard';

// Aviso da plataforma no topo das telas. Mostra um por vez; fechar marca como lido.
// refreshKey muda quando chegam ou são lidas notificações.
export default function NoticeBanner({ refreshKey, onRead }) {
  const [notices, setNotices] = useState([]);

  useEffect(() => {
    let current = true;
    supabase.rpc('announce_active').then(({ data }) => { if (current) setNotices(data ?? []); });
    return () => { current = false; };
  }, [refreshKey]);

  const [notice] = notices;
  if (!notice) return null;
  const close = () => {
    setNotices((list) => list.slice(1));
    onRead([notice.notification_id]);
  };
  return <div className="mb-6"><NoticeCard {...notice} onClose={close} /></div>;
}
