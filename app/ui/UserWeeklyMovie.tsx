'use client';

// « Le film de la semaine » d'une personne, sur sa page (demande d'Arthur du 2026-12-08) : son
// interrupteur, ses appareils joignables et les films envoyés, du plus récent au plus ancien.
// « Envoyer maintenant » lui envoie tout de suite le film suivant (même déjà servie cette semaine
// ou interrupteur coupé ; jamais un film déjà envoyé). API : GET /admin/users/{id}/weekly-movie et
// POST …/weekly-movie/send (movietime-api, src/handlers/weeklyMovie.js).

import { useEffect, useState } from 'react';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Button from '@mui/material/Button';
import { getApiUrl, useApiEnv } from '@/app/lib/api-env';

type SentEntry = {
  movieId: number;
  title: string | null;
  poster_path: string | null;
  release_date: string | null;
  datetime: number;
  tokens: number;
  pushed: number;
  manual?: boolean;
  // Film de repli (sans liste « À voir ») : Top 100, populaires, « En ce moment »
  fallback?: boolean;
};
type WeeklyData = { enabled: boolean | null; tokens: number; sent: SentEntry[] };
type SendStatus = 'sent' | 'already_sent' | 'no_movie' | 'no_token' | 'disabled';

const POSTER_BASE = 'https://image.tmdb.org/t/p/w154';
const STATUS_TEXT: Record<SendStatus, string> = {
  sent: 'Envoyé',
  already_sent: 'Déjà servie cette semaine',
  no_movie: 'Rien à envoyer : liste et films de repli tous déjà envoyés ou rangés',
  no_token: 'Aucun appareil joignable',
  disabled: 'Interrupteur coupé',
};

const sentAt = (ms: number) =>
  new Date(ms).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });

function Summary({ data }: { data: WeeklyData }) {
  const switchText =
    data.enabled === null ? 'interrupteur jamais enregistré (app sans l’interrupteur, avant la 1.0.2)' : data.enabled ? 'interrupteur allumé' : 'interrupteur coupé';
  const devices = data.tokens === 0 ? 'aucun appareil joignable' : `${data.tokens} appareil${data.tokens > 1 ? 's' : ''} joignable${data.tokens > 1 ? 's' : ''}`;
  const count = data.sent.length === 0 ? 'aucun film envoyé' : `${data.sent.length} film${data.sent.length > 1 ? 's' : ''} envoyé${data.sent.length > 1 ? 's' : ''}`;
  return (
    <p className="text-sm text-slate-600">
      {switchText} · {devices} · {count}
    </p>
  );
}

export default function UserWeeklyMovie({ userId }: { userId: string }) {
  const { apiEnv } = useApiEnv();
  const key = `${apiEnv}:${userId}`;
  const [result, setResult] = useState<{ key: string; data?: WeeklyData; error?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ key: string; message: string; error: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(getApiUrl(`/admin/users/${encodeURIComponent(userId)}/weekly-movie`, apiEnv), { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error ?? body?.message ?? `HTTP ${res.status}`);
        return body as WeeklyData;
      })
      .then((data) => !cancelled && setResult({ key: `${apiEnv}:${userId}`, data }))
      .catch((err) => !cancelled && setResult({ key: `${apiEnv}:${userId}`, error: err instanceof Error ? err.message : String(err) }));
    return () => {
      cancelled = true;
    };
  }, [apiEnv, userId]);

  const current = result?.key === key ? result : null;

  const send = async () => {
    if (!window.confirm(`Envoyer tout de suite le film de la semaine à cette personne (${apiEnv === 'prod' ? 'PROD' : 'staging'}) ?\n\nElle recevra un vrai push sur ses appareils.`)) return;
    setSending(true);
    setSendResult(null);
    try {
      const res = await fetch(getApiUrl(`/admin/users/${encodeURIComponent(userId)}/weekly-movie/send`, apiEnv), { method: 'POST' });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? body?.message ?? `HTTP ${res.status}`);
      const status = body?.result?.status as SendStatus;
      const title = body?.result?.movie?.title;
      setResult({ key, data: { enabled: body.enabled, tokens: body.tokens, sent: body.sent } });
      const fallbackNote = body?.result?.fallback ? ' (repli : pas de liste « À voir »)' : '';
      setSendResult({ key, message: `${STATUS_TEXT[status] ?? status}${title ? ` : ${title}` : ''}${fallbackNote}`, error: status !== 'sent' });
    } catch (err) {
      setSendResult({ key, message: `Envoi impossible : ${err instanceof Error ? err.message : String(err)}`, error: true });
    } finally {
      setSending(false);
    }
  };

  const sent = current?.data?.sent ?? [];

  return (
    <Paper elevation={0} className="rounded-xl p-5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-800">Le film de la semaine · notifications du vendredi</h2>
        <Button variant="outlined" size="small" onClick={send} disabled={sending || !current?.data} sx={{ textTransform: 'none' }}>
          {sending ? 'Envoi…' : 'Envoyer maintenant'}
        </Button>
      </div>
      {current?.error && <p className="text-sm text-slate-600">Historique illisible : {current.error}</p>}
      {sendResult?.key === key && (
        <p className={`mb-1 text-sm ${sendResult.error ? 'text-red-700' : 'text-emerald-700'}`}>{sendResult.message}</p>
      )}
      {!current && <Skeleton variant="rounded" height={120} />}
      {current?.data && (
        <>
          <Summary data={current.data} />
          {sent.length > 0 && (
            <ol className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-3">
              {sent.map((entry) => (
                <li key={`${entry.movieId}-${entry.datetime}`} className="flex flex-col gap-1">
                  {entry.poster_path ? (
                    // eslint-disable-next-line @next/next/no-img-element -- affiches TMDB externes
                    <img src={`${POSTER_BASE}${entry.poster_path}`} alt={entry.title ?? ''} className="w-full rounded" loading="lazy" />
                  ) : (
                    <div className="aspect-[2/3] w-full rounded bg-slate-200" />
                  )}
                  <span className="line-clamp-2 text-xs font-semibold text-slate-800">{entry.title ?? `#${entry.movieId}`}</span>
                  <span className="text-xs text-slate-500">{sentAt(entry.datetime)}</span>
                  <span className="text-xs text-slate-500">
                    {entry.pushed}/{entry.tokens} push{entry.manual ? ' · depuis le dashboard' : ''}
                    {entry.fallback ? ' · repli (à découvrir)' : ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </Paper>
  );
}
