'use client';

// Mode « pas à pas » de la liste « À voir » (demande d'Arthur du 2026-12-06 : « une variante que je
// comprends complètement »). On part du modèle « goûts proches » seul (étape 1) et chaque étape
// ajoute une seule chose : un critère, une source, un filtre ou une règle de saga. La dernière
// étape est le calcul de la vraie liste. Chaque calcul compare l'étape à la précédente, sur les
// mêmes données : films entrés, sortis, qui ont bougé. Étapes définies par l'API (TO_SEE_STEPS,
// movietime-api src/handlers/toSee.js), lues avec les réglages.

import { useState } from 'react';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Slider from '@mui/material/Slider';
import { getApiUrl, type ApiEnv } from '@/app/lib/api-env';

export type Step = { label: string; help: string; keys: string[] };
type SchemaEntry = { key: string; label: string; help: string; min: number; max: number; step: number };
type Item = {
  id: number;
  title: string | null;
  poster_path: string | null;
  release_date: string | null;
  vote_average: number | null;
  vote_count: number | null;
  score: number;
  contributions: Record<string, number>;
};
type Result = { step: number; previous: Item[] | null; current: Item[] };

const POSTER_BASE = 'https://image.tmdb.org/t/p/w154';
const SIZE = 20;

const fmt = (value: number) => String(value).replace('.', ',');

function Poster({ item, rank, badge }: { item: Item; rank: number; badge?: { text: string; className: string } }) {
  const parts = Object.entries(item.contributions)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key} ${value > 0 ? '+' : ''}${fmt(value)}`)
    .join(' · ');
  return (
    <div className="flex flex-col gap-1 text-xs" title={parts}>
      <div className="relative">
        {item.poster_path ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${POSTER_BASE}${item.poster_path}`} alt="" className="w-full rounded" loading="lazy" />
        ) : (
          <div className="flex aspect-[2/3] w-full items-center justify-center rounded bg-slate-200 text-slate-500">
            sans affiche
          </div>
        )}
        <span className="absolute left-1 top-1 rounded bg-slate-900/80 px-1 font-semibold text-white">{rank}</span>
        {badge && <span className={`absolute right-1 top-1 rounded px-1 font-semibold ${badge.className}`}>{badge.text}</span>}
      </div>
      <span className="line-clamp-2 font-semibold">{item.title ?? `#${item.id}`}</span>
      <span className="text-slate-500">
        {(item.release_date || '????').slice(0, 4)} · {item.vote_count ?? '?'} votes · score {fmt(item.score)}
      </span>
      <span className="text-slate-500">{parts}</span>
    </div>
  );
}

export function StepByStep({
  apiEnv,
  userId,
  steps,
  settings,
  schema,
}: {
  apiEnv: ApiEnv;
  userId: string | null | undefined;
  steps: Step[];
  settings: Record<string, number>;
  schema: SchemaEntry[];
}) {
  const [step, setStep] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Réglages changés dans le pas à pas seulement (curseurs de chaque étape), jamais mis en service.
  // Ils valent pour toutes les étapes : la comparaison avec l'étape précédente ne mesure que l'étape.
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const entryOf = new Map(schema.map((entry) => [entry.key, entry]));
  const labelOf = (key: string) => entryOf.get(key)?.label ?? key;
  const tried: Record<string, number> = { ...settings, ...overrides };
  // Modèle toujours au poids 1 (même règle que l'API) : les autres poids se lisent par rapport à lui
  const used: Record<string, number> = { ...tried, tasteWeight: 1 };
  const changed = Object.keys(overrides).filter((key) => overrides[key] !== settings[key]);

  const run = async (target: number) => {
    if (userId === undefined) return;
    setStep(target);
    setLoading(true);
    setError(null);
    try {
      const counts = target > 1 ? [target - 1, target] : [target];
      const response = await fetch(getApiUrl('/admin/suggestions/preview', apiEnv), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ list: 'toSee', userId, size: SIZE, variants: counts.map((count) => ({ settings: tried, steps: count })) }),
      });
      if (!response.ok) throw new Error(`Calcul impossible (${response.status})`);
      const data = await response.json();
      const lists: Item[][] = data.variants.map((variant: { items: Item[] }) => variant.items);
      setResult({ step: target, previous: target > 1 ? lists[0] : null, current: lists[lists.length - 1] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const shown = result && result.step === step ? result : null;
  const previousRank = new Map((shown?.previous ?? []).map((item, index) => [item.id, index + 1]));
  const currentIds = new Set((shown?.current ?? []).map((item) => item.id));
  const left = (shown?.previous ?? []).filter((item) => !currentIds.has(item.id));
  const current = steps[step - 1];

  return (
    <Paper className="mb-4 flex flex-col gap-3 p-4">
      <div>
        <h2 className="text-lg font-semibold">Pas à pas</h2>
        <p className="text-sm text-slate-600">
          De l’étape 1 (le modèle seul, à partir de tes coups de cœur) à la dernière (la vraie liste, sans les règles de saga, ni le retrait « probablement déjà vu », ni les recommandations TMDB, ni les suites de sagas), chaque étape ajoute
          une seule chose. Le calcul d’une étape la compare à la précédente, sur les mêmes données, avec les mêmes
          réglages. Le modèle pèse toujours 1 : un poids de 0,4 veut dire « 0,4 fois le modèle ». Autres réglages : ceux en service, sauf
          ceux changés avec les curseurs d’une étape (pour le pas à pas seulement, rien n’est mis en service). Survoler
          un film : ses points par critère.
        </p>
        {changed.length > 0 && (
          <p className="mt-1 text-sm">
            <b>Changés pour le pas à pas :</b>{' '}
            {changed.map((key) => `${labelOf(key)} ${fmt(settings[key])} → ${fmt(overrides[key])}`).join(' · ')}{' '}
            <Button size="small" onClick={() => setOverrides({})}>
              Revenir au réglage en service
            </Button>
          </p>
        )}
      </div>

      <ol className="flex flex-col gap-1 text-sm">
        {steps.map((entry, index) => (
          <li key={entry.label}>
            <button
              type="button"
              onClick={() => setStep(index + 1)}
              className={`text-left ${index + 1 === step ? 'font-semibold text-blue-700' : index + 1 < step ? 'text-slate-900' : 'text-slate-400'}`}
            >
              {index + 1}. {entry.label}
            </button>
          </li>
        ))}
      </ol>

      {current && (
        <div className="rounded border border-slate-200 bg-slate-50 p-3 text-sm">
          <p className="font-semibold">
            Étape {step} : {current.label}
            {step > 1 && <span className="font-normal text-slate-500"> (comparée à l’étape {step - 1})</span>}
          </p>
          <p>{current.help}</p>
          {current.keys.map((key) => {
            const entry = entryOf.get(key);
            if (!entry) return null;
            return (
              <div key={key} className="mt-2 max-w-md">
                <div className="flex justify-between">
                  <span className={overrides[key] !== undefined && overrides[key] !== settings[key] ? 'font-semibold text-blue-700' : ''}>
                    {entry.label}
                  </span>
                  <span className="tabular-nums">
                    {fmt(used[key])}
                    {used[key] !== settings[key] && <span className="text-slate-500"> (en service : {fmt(settings[key])})</span>}
                  </span>
                </div>
                <Slider
                  size="small"
                  min={entry.min}
                  max={entry.max}
                  step={entry.step}
                  value={tried[key]}
                  onChange={(_, next) => setOverrides((previous) => ({ ...previous, [key]: next as number }))}
                />
                <p className="text-xs text-slate-500">{entry.help}</p>
              </div>
            );
          })}
          <div className="mt-2 flex gap-2">
            <Button variant="contained" size="small" disabled={userId === undefined || loading} onClick={() => run(step)}>
              {loading ? <CircularProgress size={18} color="inherit" /> : `Calculer l’étape ${step}`}
            </Button>
            {step < steps.length && (
              <Button size="small" disabled={userId === undefined || loading} onClick={() => run(step + 1)}>
                Étape suivante
              </Button>
            )}
          </div>
          {userId === undefined && <p className="mt-1 text-slate-500">Choisir un compte en haut de la page.</p>}
        </div>
      )}

      {error && <p className="rounded bg-red-100 p-3 text-sm text-red-800">{error}</p>}

      {shown && (
        <div className="flex flex-col gap-3">
          {shown.previous && (
            <p className="text-sm">
              <b>Ce que l’étape {step} a changé :</b>{' '}
              {shown.current.filter((item) => !previousRank.has(item.id)).length} films entrés, {left.length} sortis,{' '}
              {
                shown.current.filter((item, index) => previousRank.has(item.id) && previousRank.get(item.id) !== index + 1)
                  .length
              }{' '}
              ont changé de place.
            </p>
          )}
          <div className={`grid gap-4 ${shown.previous ? 'md:grid-cols-2' : ''}`}>
            {shown.previous && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-500">Étape {step - 1} : {steps[step - 2].label}</h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2">
                  {shown.previous.map((item, index) => (
                    <Poster
                      key={item.id}
                      item={item}
                      rank={index + 1}
                      badge={currentIds.has(item.id) ? undefined : { text: 'sort', className: 'bg-red-600 text-white' }}
                    />
                  ))}
                </div>
              </div>
            )}
            <div>
              <h3 className="mb-2 text-sm font-semibold">Étape {step} : {current?.label}</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2">
                {shown.current.map((item, index) => {
                  const before = previousRank.get(item.id);
                  const badge = !shown.previous
                    ? undefined
                    : before === undefined
                      ? { text: 'nouveau', className: 'bg-green-600 text-white' }
                      : before !== index + 1
                        ? {
                            text: before > index + 1 ? `↑${before - index - 1}` : `↓${index + 1 - before}`,
                            className: before > index + 1 ? 'bg-green-100 text-green-800' : 'bg-orange-100 text-orange-800',
                          }
                        : undefined;
                  return <Poster key={item.id} item={item} rank={index + 1} badge={badge} />;
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </Paper>
  );
}
