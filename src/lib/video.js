// Entende o link colado e diz como tocar o vídeo.
// Devolve null se não for um link válido; senão { url, platform, embed }.
// embed é null quando o site não permite tocar dentro do app (abre em outra aba).

export const PLATFORM_LABELS = { youtube: 'YouTube', vimeo: 'Vimeo', link: 'site do vídeo' };

const YOUTUBE_HOSTS = ['youtube.com', 'youtube-nocookie.com', 'youtu.be'];

export function parseVideo(input) {
  const text = (input ?? '').trim();
  if (!text || /[\s"<>]/.test(text)) return null;
  let u;
  try {
    // Aceita o link sem "https://", como costuma vir ao copiar.
    u = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.') || u.username) return null;
  u.protocol = 'https:';
  const url = u.toString();
  if (url.length > 500) return null;

  const host = u.hostname.replace(/^(www|m|music|player)\./, '');
  const parts = u.pathname.split('/').filter(Boolean);

  if (YOUTUBE_HOSTS.includes(host)) {
    const id = host === 'youtu.be' ? parts[0]
      : ['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1]
        : u.searchParams.get('v');
    return {
      url,
      platform: 'youtube',
      embed: /^[\w-]{11}$/.test(id ?? '') ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1` : null,
    };
  }

  if (host === 'vimeo.com') {
    const i = parts.findIndex((p) => /^\d+$/.test(p));
    const hash = u.searchParams.get('h') ?? parts[i + 1]; // vídeo não listado
    const query = new URLSearchParams({ autoplay: '1', dnt: '1', ...(/^[\da-f]+$/i.test(hash ?? '') ? { h: hash } : {}) });
    return { url, platform: 'vimeo', embed: i >= 0 ? `https://player.vimeo.com/video/${parts[i]}?${query}` : null };
  }

  return { url, platform: 'link', embed: null };
}
