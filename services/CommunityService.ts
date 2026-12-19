import { AppState } from 'react-native';
import auth, { API_URL } from './AuthService';
import tamagoshiService from './TamagoshiService';
import type { NoteFont } from '../utils/noteFormatting';

// Notas livres (sem versículo) chegam sem livro, capítulo, texto do versículo e com verseNumbers = [].
export interface CommunityNote {
  id: number; author: string; bookName: string | null; chapterNumber: number | null; verseNumbers: number[];
  authorProfilePicture?: string | null; verseText?: string | null;
  text: string; font?: NoteFont; createdAt: string; likes: number; liked: boolean; own: boolean; comments?: number;
  isPrivate?: boolean; hidden?: boolean;
}
export type NoteKind = 'all' | 'verse' | 'free';
export type NoteScope = 'community' | 'mine';
export interface NoteQuery {
  sort?: 'popular' | 'recent'; page?: number; noteId?: string;
  scope?: NoteScope; kind?: NoteKind; bookId?: number | null;
}
export interface CommunityBook { bookId: number; name: string; count: number }
export interface CommunityComment {
  id: number; text: string; author: string | null; createdAt: string; own: boolean;
}
export interface CommunityNotification {
  id: number; noteId: number; unread: boolean; count: number; actor: string; createdAt: string; reference: string;
}
export type ReportReason = 'harassment' | 'hate' | 'threat' | 'sexual' | 'spam' | 'privacy';

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const token = auth.getToken();
  if (!token) throw new Error('Entre na sua conta para acessar a comunidade.');
  const response = await fetch(`${API_URL}/community${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const result = response.status === 204 ? { data: undefined } : await response.json();
  if (token !== auth.getToken()) throw new Error('A sessão mudou.');
  if (!response.ok) throw new Error(result.message || 'Não foi possível acessar a comunidade.');
  return result.data as T;
}

const listeners = new Set<() => void>();
let snapshot = { unread: 0, revision: 0 };
let unreadRequest = 0;
let openMineNext = false;
function publish(unread = snapshot.unread) {
  snapshot = { unread, revision: snapshot.revision + 1 };
  listeners.forEach(listener => listener());
}

export const community = {
  snapshot: () => snapshot,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  notes(query: NoteQuery) {
    const params = new URLSearchParams({ sort: query.sort ?? 'popular', page: String(query.page ?? 1) });
    if (query.noteId) params.set('noteId', query.noteId);
    if (query.scope === 'mine') params.set('scope', 'mine');
    if (query.kind && query.kind !== 'all') params.set('kind', query.kind);
    if (query.bookId != null) params.set('bookId', String(query.bookId));
    return request<{ notes: CommunityNote[]; hasMore: boolean }>(`/notes?${params}`);
  },
  async books(scope: NoteScope) {
    return (await request<{ books: CommunityBook[] }>(`/books?scope=${scope}`)).books;
  },
  // Depois de criar uma nota livre, a Comunidade abre em "Minhas notas" para ela aparecer na hora.
  showMineNext() { openMineNext = true; },
  takeShowMineNext() { const value = openMineNext; openMineNext = false; return value; },
  like(id: number, liked: boolean) {
    return request<{ liked: boolean; likes: number }>(`/notes/${id}/like`, liked ? 'PUT' : 'DELETE');
  },
  report(id: number, reason: ReportReason) {
    return request<{ alreadyReported: boolean }>(`/notes/${id}/report`, 'POST', { reason });
  },
  // Registra o compartilhamento: o servidor dá os pontos ao Tamagoshi de quem compartilhou.
  share(id: number) {
    return request<{ awarded: boolean; points: number; reason: 'already_shared' | 'daily_limit' | null }>(`/notes/${id}/share`, 'POST');
  },
  comments(id: number, before?: number) {
    return request<{ comments: CommunityComment[]; nextBefore: number | null }>(`/notes/${id}/comments${before === undefined ? '' : `?before=${before}`}`);
  },
  addComment(id: number, text: string) {
    return request<CommunityComment>(`/notes/${id}/comments`, 'POST', { text });
  },
  deleteComment(id: number, commentId: number) {
    return request<void>(`/notes/${id}/comments/${commentId}`, 'DELETE');
  },
  notifications: () => request<{ items: CommunityNotification[]; unread: number }>('/notifications'),
  async markRead(item: CommunityNotification) {
    await request(`/notifications/${item.noteId}/read`, 'PUT', { through: item.id });
    void community.refreshUnread();
  },
  async refreshUnread() {
    const version = ++unreadRequest;
    try {
      const result = auth.getToken() ? await request<{ unread: number }>('/notifications/unread') : { unread: 0 };
      if (version === unreadRequest) publish(result.unread);
    } catch { /* Reconnect or refresh will retry. */ }
  },
};

export function connectCommunity() {
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let backoff = 1000;
  let updateScore = false;
  const schedule = (score: boolean) => {
    updateScore ||= score;
    if (scheduled) return;
    scheduled = setTimeout(() => {
      scheduled = undefined;
      const userId = auth.getUser()?.id;
      if (updateScore && userId != null) void tamagoshiService.sync(userId).catch(() => {});
      updateScore = false;
      void community.refreshUnread();
    }, 160);
  };
  const close = () => {
    clearTimeout(retry);
    clearTimeout(scheduled);
    scheduled = undefined;
    updateScore = false;
    const previous = socket;
    socket = undefined;
    previous?.close();
  };
  const open = () => {
    const token = auth.getToken();
    if (!token || socket || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
    const current = new WebSocket(`${API_URL.replace(/^http/i, 'ws').replace(/\/$/, '')}/community/ws`);
    socket = current;
    current.onopen = () => { if (socket === current) current.send(JSON.stringify({ token })); };
    current.onmessage = ({ data }) => {
      if (socket !== current || token !== auth.getToken()) return;
      try {
        const event = JSON.parse(data);
        if (event.type === 'ready') { backoff = 1000; schedule(true); }
        if (event.type === 'community-change') schedule(event.score === true);
      } catch { /* Ignore unrecognized messages. */ }
    };
    current.onerror = () => { if (socket === current) current.close(); };
    current.onclose = ({ code }) => {
      if (socket !== current) return;
      socket = undefined;
      if (code === 1008) return;
      retry = setTimeout(open, backoff);
      backoff = Math.min(backoff * 2, 30000);
    };
  };
  const reset = () => {
    close();
    unreadRequest++;
    backoff = 1000;
    publish(0);
    void community.refreshUnread();
    open();
  };
  const unsubscribe = auth.subscribeToSession(reset);
  const appState = AppState.addEventListener('change', state => {
    if (state === 'active') { open(); schedule(false); }
    else close();
  });
  void auth.init();
  reset();
  return () => { close(); unsubscribe(); appState.remove(); };
}
