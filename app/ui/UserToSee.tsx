'use client';

// Liste « À voir » du jour d'une personne, sur sa page (demande d'Arthur du 2026-12-07, à la place
// de la page « Suggestions ») : les films que lit la carte « Suggéré pour vous » de l'accueil de
// l'app, dans leur ordre, tels qu'enregistrés. L'app recalcule la liste à la première ouverture
// de l'accueil de chaque jour (Paris) ; « Calculer » la recalcule tout de suite pour n'importe
// qui (demande d'Arthur du 2026-12-07), comme cette première ouverture : croix du jour remises à
// zéro. API : GET /admin/users/{id}/to-see et POST …/to-see/compute (movietime-api,
// src/handlers/toSeeToday.js).

import { useEffect, useState } from 'react';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Button from '@mui/material/Button';
import { getApiUrl, useApiEnv } from '@/app/lib/api-env';

type Status = 'current' | 'skipped' | 'ranked' | null;
type ToSeeItem = {
  id: number;
  title: string | null;
  poster_path: string | null;
  release_date: string | null;
  vote_average: number | null;
  status: Status;
};
type ToSeeData = {
  day: string | null;
  today: boolean;
  counts: { liked: number; knownByModel: number | null };
  items: ToSeeItem[];
};

const POSTER_BASE = 'https://image.tmdb.org/t/p/w154';
// Premiers films affichés : la carte n'en montre qu'un par appui sur la croix
const FIRST_SHOWN = 40;

const STATUS_LABELS: Record<Exclude<Status, null>, string> = {
  current: 'sur la carte',
  skipped: 'passé (croix)',
  ranked: 'rangé depuis',
};
const STATUS_CLASSES: Record<Exclude<Status, null>, string> = {
  current: 'bg-emerald-600 text-white',
  skipped: 'bg-slate-500 text-white',
  ranked: 'bg-blue-600 text-white',
};

const longDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

function Summary({ data }: { data: ToSeeData }) {
  const { liked, knownByModel } = data.counts;
  const known =
    knownByModel === null ? 'modèle indisponible' : `${knownByModel} connu${knownByModel > 1 ? 's' : ''} du modèle`;
  const likedText = `${liked} coup${liked > 1 ? 's' : ''} de cœur (${known})`;
  if (!data.day) {
    return <p className="text-sm text-slate-600">Pas encore de liste : l’accueil n’a pas été ouvert depuis la carte. {likedText}.</p>;
  }
  if (data.items.length === 0) {
    return (
      <p className="text-sm text-slate-600">
        Liste du {longDay(data.day)} vide, carte cachée · {likedText} : il faut un coup de cœur connu du modèle.
      </p>
    );
  }
  const skipped = data.items.filter((item) => item.status === 'skipped').length;
  const ranked = data.items.filter((item) => item.status === 'ranked').length;
  const position = data.items.findIndex((item) => item.status === 'current');
  return (
    <p className="text-sm text-slate-600">
      Liste du {longDay(data.day)}
      {data.today ? '' : ' (pas d’ouverture aujourd’hui : recalculée à la prochaine)'} · {data.items.length} films ·{' '}
      {likedText}
      {data.today && (
        <>
          {' '}
          · {position >= 0 ? `film n° ${position + 1} sur la carte` : 'liste épuisée, carte cachée'} · {skipped} passé
          {skipped > 1 ? 's' : ''} à la croix · {ranked} rangé{ranked > 1 ? 's' : ''} depuis le calcul
        </>
      )}
    </p>
  );
}

export default function UserToSee({ userId }: { userId: string }) {
  const { apiEnv } = useApiEnv();
  const key = `${apiEnv}:${userId}`;
  const [result, setResult] = useState<{ key: string; data?: ToSeeData; error?: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [computing, setComputing] = useState(false);
  // Échec du calcul, à part : la liste lue reste affichée
  const [computeError, setComputeError] = useState<{ key: string; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(getApiUrl(`/admin/users/${encodeURIComponent(userId)}/to-see`, apiEnv), { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error ?? body?.message ?? `HTTP ${res.status}`);
        return body as ToSeeData;
      })
      .then((data) => !cancelled && setResult({ key: `${apiEnv}:${userId}`, data }))
      .catch((err) => !cancelled && setResult({ key: `${apiEnv}:${userId}`, error: err instanceof Error ? err.message : String(err) }));
    return () => {
      cancelled = true;
    };
  }, [apiEnv, userId]);

  const current = result?.key === key ? result : null;

  const compute = async () => {
    const skipped = current?.data?.today ? current.data.items.filter((item) => item.status === 'skipped').length : 0;
    const warning = skipped
      ? `\n\nLes ${skipped} film(s) passé(s) à la croix aujourd’hui reviendront dans la liste.`
      : '';
    if (!window.confirm(`Recalculer la liste du jour (${apiEnv === 'prod' ? 'PROD' : 'staging'}) ?${warning}`)) return;
    setComputing(true);
    setComputeError(null);
    try {
      const res = await fetch(getApiUrl(`/admin/users/${encodeURIComponent(userId)}/to-see/compute`, apiEnv), { method: 'POST' });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? body?.message ?? `HTTP ${res.status}`);
      setResult({ key, data: body as ToSeeData });
    } catch (err) {
      setComputeError({ key, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setComputing(false);
    }
  };

  const items = current?.data?.items ?? [];
  const shown = showAll ? items : items.slice(0, FIRST_SHOWN);

  return (
    <Paper elevation={0} className="rounded-xl p-5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-800">Suggéré pour vous · liste « À voir » du jour</h2>
        <Button variant="outlined" size="small" onClick={compute} disabled={computing || !current} sx={{ textTransform: 'none' }}>
          {computing ? 'Calcul…' : 'Calculer la liste'}
        </Button>
      </div>
      {current?.error && <p className="text-sm text-slate-600">Liste illisible : {current.error}</p>}
      {computeError?.key === key && <p className="mb-1 text-sm text-red-700">Calcul impossible : {computeError.message}</p>}
      {!current && <Skeleton variant="rounded" height={220} />}
      {current?.data && (
        <>
          <Summary data={current.data} />
          {shown.length > 0 && (
            <ol className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-3">
              {shown.map((item, index) => (
                <li key={item.id} className={`flex flex-col gap-1 ${item.status === 'ranked' || item.status === 'skipped' ? 'opacity-50' : ''}`}>
                  <div className="relative">
                    {item.poster_path ? (
                      // eslint-disable-next-line @next/next/no-img-element -- affiches TMDB externes
                      <img
                        src={`${POSTER_BASE}${item.poster_path}`}
                        alt={item.title ?? ''}
                        className={`w-full rounded ${item.status === 'current' ? 'ring-4 ring-emerald-500' : ''}`}
                        loading="lazy"
                      />
                    ) : (
                      <div className="aspect-[2/3] w-full rounded bg-slate-200" />
                    )}
                    <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-xs font-semibold tabular-nums text-white">
                      {index + 1}
                    </span>
                  </div>
                  <span className="line-clamp-2 text-xs font-semibold text-slate-800">{item.title ?? `#${item.id}`}</span>
                  <span className="text-xs text-slate-500">
                    {(item.release_date || '').slice(0, 4)}
                    {item.vote_average ? ` · ★ ${item.vote_average.toFixed(1)}` : ''}
                  </span>
                  {item.status && (
                    <span className={`self-start rounded px-1 text-[11px] ${STATUS_CLASSES[item.status]}`}>{STATUS_LABELS[item.status]}</span>
                  )}
                </li>
              ))}
            </ol>
          )}
          {items.length > FIRST_SHOWN && (
            <div className="mt-4 flex justify-center">
              <Button variant="outlined" size="small" onClick={() => setShowAll(!showAll)} sx={{ textTransform: 'none' }}>
                {showAll ? `Seulement les ${FIRST_SHOWN} premiers` : `Voir les ${items.length} films`}
              </Button>
            </div>
          )}
        </>
      )}
    </Paper>
  );
}
