import { useCallback, useEffect, useId, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './useAuth';

// Notificações do usuário logado, com atualização em tempo real (Supabase Realtime).
export function useNotifications({ limit = 50 } = {}) {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  // Cada uso do hook (sino do menu, página) precisa do próprio canal de tempo real.
  const instanceId = useId();

  const load = useCallback(async () => {
    if (!user) return;
    const [{ data }, { count }] = await Promise.all([
      supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(limit),
      supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
    ]);
    setItems(data ?? []);
    setUnread(count ?? 0);
  }, [user, limit]);

  useEffect(() => {
    if (!user) return undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load é assíncrono; o setState ocorre após o await
    load();
    const channel = supabase
      .channel(`notificacoes-${user.id}-${instanceId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `profile_id=eq.${user.id}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, load, instanceId]);

  const markRead = useCallback(async (ids = null) => {
    await supabase.rpc('mark_notifications_read', { ids });
    load();
  }, [load]);

  const remove = useCallback(async (id) => {
    await supabase.from('notifications').delete().eq('id', id);
    load();
  }, [load]);

  return { items, unread, markRead, remove, reload: load };
}
