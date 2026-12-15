'use client';

// Page « Modèles » (demande d'Arthur du 2026-12-14) : essayer plusieurs modèles de suggestion côte
// à côte à partir d'un ou plusieurs films, pour les comparer avant de les combiner. Les modèles
// sont créés sur le PC d'Arthur (movietime-api/tools/taste-model : entrainer.py, contenu.py) et
// déposés par deposer.py ; « prod » est celui de l'app. Lecture seule.
// API : GET /admin/taste-models, GET /admin/taste-models/try, GET /admin/movies/search
// (movietime-api, src/handlers/tasteModels.js).

import { useEffect, useRef, useState } from 'react';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { getApiUrl, useApiEnv, type ApiEnv } from '@/app/lib/api-env';

type Fiche = {
  description?: string;
  creeLe?: string;
  recette?: Record<string, unknown>;
  etiquettes?: number;
  banc?: { personnes: number; resultats: Record<string, { dejaVu: number; decouverte: number; vuApres: number }> };
};
type Model = { name: string; type: 'gouts' | 'contenu' | 'voisins'; fiche: Fiche | null; inApp?: boolean };
type Movie = { id: number; title: string | null; posterPath: string | null; releaseDate: string | null };
type Item = Movie & { score: number; reasons: Array<{ kind: string; name: string }> };
type Result = { model: string; type?: string; known?: number; skipped?: number; seed?: number; items: Item[]; error?: string; loadMs?: number; rankMs?: number };
type Ranking = 'close' | 'toSee';

const POSTER = 'https://image.tmdb.org/t/p/w154';
// Films à ajouter d'un clic (choisis par Arthur le 2026-12-14) ; affiche lue dans la réponse de l'essai
const QUICK_PICKS: Movie[] = [
  { id: 12144, title: 'Le Petit Dinosaure', posterPath: null, releaseDate: '1988' },
  { id: 155, title: 'The Dark Knight', posterPath: null, releaseDate: '2008' },
  { id: 601, title: 'E.T. l’extra-terrestre', posterPath: null, releaseDate: '1982' },
  { id: 637, title: 'La vie est belle', posterPath: null, releaseDate: '1997' },
  { id: 585, title: 'Monstres & Cie', posterPath: null, releaseDate: '2001' },
];
// Écran large (2026-12-15) : plus de limite de modèles ; colonnes de largeur fixe qui défilent de côté
const COLUMN_WIDTH = 256;
const KIND_LABELS: Record<string, string> = {
  real: 'réal.',
  scen: 'scén.',
  acteur: 'acteur',
  mot: 'thème',
  genre: 'genre',
  pays: 'pays',
  langue: 'langue',
  decennie: 'époque',
  avec: 'aimé avec',
  modele: 'modèle',
};
// Mélange (2026-12-15) : colonne calculée par l'API à partir des modèles cochés, chacun avec son poids ;
// tirage au hasard pondéré par le rang et le poids, les films proposés par plusieurs modèles s'additionnent.
// Poids de départ choisis le 2026-12-15 ; les autres modèles partent à 1
const MIX = 'mélange';
const DEFAULT_WEIGHTS: Record<string, number> = {
  'aimes-ensemble-cosinus': 3,
  'aimes-ensemble-prudent': 2,
  'contenu-a': 2,
  'gouts-niche': 1,
  'taste-vectors-v2': 1,
};
const MAX_WEIGHT = 9;
// Méthode de chaque sorte de modèle (2026-12-15) : seul l'ALS apprend, les deux autres comptent
const TYPE_LABELS: Record<Model['type'], string> = {
  gouts: 'modèle appris (ALS)',
  contenu: 'étiquettes (contenu)',
  voisins: 'comptage (aimés ensemble)',
};

async function getJson<T>(path: string, env: ApiEnv): Promise<T> {
  const res = await fetch(getApiUrl(path, env), { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? body?.message ?? `HTTP ${res.status}`);
  return body as T;
}

const year = (date: string | null) => (date || '').slice(0, 4);
const percent = (value: number) => `${(value * 100).toFixed(1)} %`;

function Poster({ movie, size = 'w-full' }: { movie: Movie; size?: string }) {
  return movie.posterPath ? (
    // eslint-disable-next-line @next/next/no-img-element -- affiches TMDB externes
    <img src={`${POSTER}${movie.posterPath}`} alt={movie.title ?? ''} className={`${size} rounded`} loading="lazy" />
  ) : (
    <div className={`${size} aspect-[2/3] rounded bg-slate-200`} />
  );
}

function ModelSummary({ model }: { model: Model }) {
  const method = TYPE_LABELS[model.type] ?? model.type;
  const banc = model.fiche?.banc?.resultats?.modele; // modèles « goûts » et « aimés ensemble »
  return (
    <span>
      {method}
      {banc ? ` · banc : ${percent(banc.dejaVu)} déjà vus, ${percent(banc.decouverte)} découvertes` : ''}
    </span>
  );
}

// Pastille du modèle qu'utilise l'app (nommé d'après son fichier, 2026-12-15)
function InAppBadge() {
  return <span className="ml-2 rounded-full bg-amber-300 px-2 py-0.5 align-middle text-[10px] font-bold text-slate-900">dans l’app</span>;
}

// Recherche de films (TMDB), un film choisi s'ajoute aux films de départ
function MovieSearch({ env, onPick }: { env: ApiEnv; onPick: (movie: Movie) => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; movies: Movie[] } | null>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      getJson<{ results?: Array<{ id: number; title: string; poster_path: string | null; release_date?: string }> }>(
        `/admin/movies/search?query=${encodeURIComponent(q)}`,
        env,
      )
        .then((body) => {
          if (cancelled) return;
          const movies = (body.results || []).slice(0, 8).map((m) => ({
            id: m.id,
            title: m.title,
            posterPath: m.poster_path,
            releaseDate: m.release_date || null,
          }));
          setFound({ query: q, movies });
        })
        .catch(() => !cancelled && setFound({ query: q, movies: [] }));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, env]);

  const shown = found && found.query === query.trim() && query.trim().length >= 2 ? found.movies : [];
  return (
    <div className="relative w-full max-w-md">
      <TextField
        size="small"
        fullWidth
        label="Ajouter un film"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        autoComplete="off"
      />
      {shown.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg">
          {shown.map((movie) => (
            <li key={movie.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-slate-100"
                onClick={() => {
                  onPick(movie);
                  setQuery('');
                }}
              >
                <Poster movie={movie} size="w-8" />
                <span className="font-medium text-slate-800">{movie.title}</span>
                <span className="text-slate-500">{year(movie.releaseDate)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function TasteModels() {
  const { apiEnv } = useApiEnv();
  const [models, setModels] = useState<{ env: ApiEnv; list?: Model[]; error?: string } | null>(null);
  const [chosen, setChosen] = useState<string[] | null>(null); // null : tous (jusqu'à 6)
  const [movies, setMovies] = useState<Movie[]>([]);
  const [ranking, setRanking] = useState<Ranking>('close');
  const [tab, setTab] = useState<string | null>(null); // téléphone : modèle affiché
  const resultsRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null); // écran large : colonnes qui défilent de côté
  const [opened, setOpened] = useState<Set<string>>(new Set()); // affiches dépliées : « modèle:id »
  // « Déjà vu » (2026-12-15) : films marqués dans les résultats, appliqués seulement au bouton Relancer
  // (on en marque plusieurs à la suite sans attendre un chargement à chaque fois)
  const [seen, setSeen] = useState<Movie[]>([]);
  const [applied, setApplied] = useState<number[]>([]);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [seed, setSeed] = useState(1);
  const [results, setResults] = useState<{ key: string; data?: Result[]; movies?: Movie[]; error?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getJson<{ models: Model[] }>('/admin/taste-models', apiEnv)
      .then((body) => !cancelled && setModels({ env: apiEnv, list: body.models }))
      .catch((err) => !cancelled && setModels({ env: apiEnv, error: err instanceof Error ? err.message : String(err) }));
    return () => {
      cancelled = true;
    };
  }, [apiEnv]);

  const list = models?.env === apiEnv ? models.list ?? [] : [];
  const selected = (chosen ?? list.map((model) => model.name)).filter((name) => list.some((m) => m.name === name));
  const weightOf = (name: string) => weights[name] ?? DEFAULT_WEIGHTS[name] ?? 1;
  const mix = selected.filter((name) => weightOf(name) > 0).map((name) => `${name}:${weightOf(name)}`).join(',');
  const columns = mix ? [MIX, ...selected] : selected;
  const key = `${apiEnv}|${movies.map((m) => m.id).join(',')}|${selected.join(',')}|${ranking}|${applied.join(',')}|${mix}|${seed}`;

  useEffect(() => {
    if (!movies.length || !selected.length) return;
    let cancelled = false;
    const path = `/admin/taste-models/try?movies=${movies.map((m) => m.id).join(',')}&models=${selected
      .map(encodeURIComponent)
      .join(',')}&ranking=${ranking}${applied.length ? `&exclude=${applied.join(',')}` : ''}${
      mix ? `&mix=${encodeURIComponent(mix)}&seed=${seed}` : ''
    }`;
    getJson<{ results: Result[]; movies: Movie[] }>(path, apiEnv)
      .then((body) => !cancelled && setResults({ key, data: body.results, movies: body.movies }))
      .catch((err) => !cancelled && setResults({ key, error: err instanceof Error ? err.message : String(err) }));
    return () => {
      cancelled = true;
    };
    // `key` résume films, modèles, classement et environnement
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const toggleModel = (name: string) => {
    const next = selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name];
    setChosen(next);
  };
  const current = results?.key === key ? results : null;
  // Affiche d'un film ajouté sans elle (raccourcis) : celle que renvoie l'essai
  const withPoster = (movie: Movie) =>
    movie.posterPath ? movie : { ...movie, posterPath: current?.movies?.find((m) => m.id === movie.id)?.posterPath ?? null };
  const seenIds = new Set(seen.map((m) => m.id));
  const pending = seen.length !== applied.length || applied.some((id) => !seenIds.has(id));
  const toggleSeen = (movie: Movie) =>
    setSeen((prev) => (prev.some((m) => m.id === movie.id) ? prev.filter((m) => m.id !== movie.id) : [...prev, movie]));
  const toggleOpened = (id: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Flèches (écran large) : une colonne et son espacement de plus ou de moins
  const scrollColumns = (direction: 1 | -1) => columnsRef.current?.scrollBy({ left: direction * (COLUMN_WIDTH + 16), behavior: 'smooth' });
  const activeTab = tab && columns.includes(tab) ? tab : columns[0];
  const setWeight = (name: string, value: number) =>
    setWeights((prev) => ({ ...prev, [name]: Math.max(0, Math.min(MAX_WEIGHT, value)) }));
  // Changer d'onglet ramène en haut des résultats si on était descendu dans la liste précédente
  const showTab = (name: string) => {
    setTab(name);
    const box = resultsRef.current;
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' });
  };
  const addMovie = (movie: Movie) => !movies.some((m) => m.id === movie.id) && setMovies([...movies, movie]);

  return (
    <div className="flex w-full max-w-6xl flex-col gap-4">
      <Paper elevation={0} className="rounded-xl p-5">
        <h1 className="mb-3 text-lg font-semibold text-slate-900">Modèles de suggestion</h1>
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="mb-2 text-sm font-semibold text-slate-800">Films de départ</h2>
            <div className="flex flex-wrap items-start gap-3">
              {movies.map((movie) => (
                <div key={movie.id} className="relative w-20">
                  <Poster movie={withPoster(movie)} />
                  <button
                    type="button"
                    aria-label={`Retirer ${movie.title}`}
                    className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-slate-900 text-xs font-bold text-white"
                    onClick={() => setMovies(movies.filter((m) => m.id !== movie.id))}
                  >
                    ×
                  </button>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-700">{movie.title}</p>
                </div>
              ))}
              <MovieSearch env={apiEnv} onPick={addMovie} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">Raccourcis :</span>
              {QUICK_PICKS.filter((pick) => !movies.some((m) => m.id === pick.id)).map((pick) => (
                <button
                  key={pick.id}
                  type="button"
                  onClick={() => addMovie(pick)}
                  className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  + {pick.title}
                </button>
              ))}
            </div>
            {seen.length > 0 && (
              <div className="mt-4">
                <h2 className="mb-2 text-sm font-semibold text-slate-800">
                  Déjà vus · {seen.length}
                  <span className="ml-2 text-xs font-normal text-slate-500">toucher pour retirer</span>
                </h2>
                <div className="flex flex-wrap gap-2">
                  {seen.map((movie) => (
                    <button
                      key={movie.id}
                      type="button"
                      aria-label={`Retirer ${movie.title} des déjà vus`}
                      onClick={() => toggleSeen(movie)}
                      className={`relative w-12 ${applied.includes(movie.id) ? '' : 'ring-2 ring-amber-400'} rounded`}
                    >
                      <Poster movie={movie} />
                      <span className="absolute inset-x-0 bottom-0 rounded-b bg-black/70 text-[9px] font-bold text-white">VU</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div>
            <h2 className="mb-2 text-sm font-semibold text-slate-800">Modèles</h2>
            {models?.error && <p className="text-sm text-red-700">Liste des modèles illisible : {models.error}</p>}
            {!models && <Skeleton variant="rounded" height={40} />}
            <div className="flex flex-wrap gap-2">
              {list.map((model) => {
                const on = selected.includes(model.name);
                return (
                  <button
                    key={model.name}
                    type="button"
                    onClick={() => toggleModel(model.name)}
                    className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                      on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="block font-semibold">
                      {model.name}
                      {model.inApp && <InAppBadge />}
                    </span>
                    <span className={`block text-xs ${on ? 'text-slate-300' : 'text-slate-500'}`}>
                      <ModelSummary model={model} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          {selected.length > 0 && (
            <div>
              <h2 className="mb-1 text-sm font-semibold text-slate-800">Mélange</h2>
              <p className="mb-2 text-xs text-slate-500">
                Les 30 premiers films de chaque modèle vont dans un pot ; un film pèse plus s’il est bien classé, si son
                modèle a un poids fort, et s’il est proposé par plusieurs modèles. Tirage au hasard selon ce poids. Poids 0 :
                le modèle n’entre pas dans le mélange.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {selected.map((name) => (
                  <span key={name} className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm">
                    <span className={weightOf(name) ? 'text-slate-800' : 'text-slate-400 line-through'}>{name}</span>
                    <button
                      type="button"
                      aria-label={`Baisser le poids de ${name}`}
                      onClick={() => setWeight(name, weightOf(name) - 1)}
                      className="h-7 w-7 rounded-md bg-slate-100 font-bold text-slate-800 hover:bg-slate-200"
                    >
                      −
                    </button>
                    <span className="w-4 text-center font-semibold tabular-nums">{weightOf(name)}</span>
                    <button
                      type="button"
                      aria-label={`Monter le poids de ${name}`}
                      onClick={() => setWeight(name, weightOf(name) + 1)}
                      className="h-7 w-7 rounded-md bg-slate-100 font-bold text-slate-800 hover:bg-slate-200"
                    >
                      +
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setSeed(Math.floor(Math.random() * 2 ** 31))}
                  className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700"
                >
                  Nouveau tirage
                </button>
                <span className="text-xs text-slate-500">tirage n°{seed}</span>
              </div>
            </div>
          )}
          <div className="flex items-center gap-3">
            <span className="text-sm text-slate-700">Classement des modèles « goûts »</span>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={ranking}
              onChange={(_, value: Ranking | null) => value && setRanking(value)}
            >
              <ToggleButton value="close" sx={{ textTransform: 'none' }}>
                Modèle seul (tuto)
              </ToggleButton>
              <ToggleButton value="toSee" sx={{ textTransform: 'none' }}>
                Liste « À voir » (+ note, récence)
              </ToggleButton>
            </ToggleButtonGroup>
          </div>
        </div>
      </Paper>

      {pending && (
        <button
          type="button"
          onClick={() => setApplied(seen.map((m) => m.id))}
          className="fixed bottom-4 right-4 z-20 rounded-full bg-amber-300 px-5 py-3 text-sm font-bold text-slate-900 shadow-lg"
        >
          Relancer · {seen.length} déjà vu{seen.length > 1 ? 's' : ''}
        </button>
      )}
      {!movies.length && <p className="text-sm text-slate-300">Ajoutez un ou plusieurs films pour voir ce que propose chaque modèle.</p>}
      {movies.length > 0 && current?.error && <p className="text-sm text-red-300">Essai impossible : {current.error}</p>}
      {movies.length > 0 && selected.length > 0 && (
        // Téléphone : un onglet par modèle, collé en haut de l'écran, et seulement les résultats de l'onglet choisi ;
        // écran large : un modèle par colonne, sans onglets
        <div ref={resultsRef} className="flex flex-col gap-3">
          <div className="sticky top-0 z-10 -mx-1 flex gap-2 overflow-x-auto bg-[#2a2827]/95 px-1 py-2 lg:hidden">
            {columns.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => showTab(name)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${
                  name === activeTab ? 'border-white bg-white text-slate-900' : 'border-slate-500 text-slate-200'
                }`}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="hidden items-center justify-end gap-2 lg:flex">
            <span className="text-xs text-slate-300">
              {columns.length} colonne{columns.length > 1 ? 's' : ''} · faire défiler
            </span>
            {([-1, 1] as const).map((direction) => (
              <button
                key={direction}
                type="button"
                aria-label={direction < 0 ? 'Colonnes précédentes' : 'Colonnes suivantes'}
                onClick={() => scrollColumns(direction)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-lg font-bold text-slate-900 hover:bg-slate-200"
              >
                {direction < 0 ? '‹' : '›'}
              </button>
            ))}
          </div>
          <div ref={columnsRef} className="grid grid-cols-1 gap-4 lg:flex lg:snap-x lg:items-start lg:overflow-x-auto lg:pb-2">
          {columns.map((name) => {
            const result = current?.data?.find((r) => r.model === name);
            return (
              <Paper
                key={name}
                elevation={0}
                className={`rounded-xl p-4 lg:block lg:w-64 lg:shrink-0 lg:snap-start ${name === activeTab ? '' : 'hidden'}`}
              >
                <h3 className="text-sm font-semibold text-slate-900">
                  {name}
                  {list.find((m) => m.name === name)?.inApp && <InAppBadge />}
                </h3>
                {list.find((m) => m.name === name) && (
                  <p className="text-xs text-slate-500">{TYPE_LABELS[list.find((m) => m.name === name)!.type]}</p>
                )}
                {name === MIX && (
                  <p className="text-xs text-slate-500">
                    tirage pondéré · n°{result?.seed ?? seed} · source de chaque film dans ses détails
                  </p>
                )}
                {/* Fonctionnement du modèle (fiche écrite à sa création, tools/taste-model) */}
                {/* Fermé de base (2026-12-15) : sur téléphone, les films d'abord */}
                {list.find((m) => m.name === name)?.fiche?.description && (
                  <details className="mb-1 text-xs leading-snug text-slate-600">
                    <summary className="cursor-pointer py-1 font-medium text-slate-500">Fonctionnement</summary>
                    <p className="mt-1">{list.find((m) => m.name === name)?.fiche?.description}</p>
                  </details>
                )}
                {result && !result.error && (
                  <p className="mb-3 text-xs text-slate-500">
                    {result.known} / {movies.length} film{movies.length > 1 ? 's' : ''} connu{result.known && result.known > 1 ? 's' : ''} · {result.rankMs} ms
                    {applied.length > 0 && ` · ${result.skipped ?? 0} déjà vu${(result.skipped ?? 0) > 1 ? 's' : ''} sauté${(result.skipped ?? 0) > 1 ? 's' : ''}`}
                    {result.items.length < 9 && result.items.length > 0 && (
                      <span className="font-semibold text-red-700"> · seulement {result.items.length} films</span>
                    )}
                  </p>
                )}
                {!current && <Skeleton variant="rounded" height={400} />}
                {result?.error && <p className="text-sm text-red-700">{result.error}</p>}
                {result && !result.error && result.items.length === 0 && (
                  <p className="text-sm text-slate-500">Aucun film : les films de départ sont inconnus du modèle.</p>
                )}
                {/* Affiches seules (2026-12-15) ; toucher une affiche montre ses détails dessous (titre compris).
                    Téléphone : grille de 3 ; écran large : un film par rangée */}
                <ol className="grid grid-cols-3 gap-2 lg:grid-cols-1 lg:gap-3">
                  {result?.items.map((item, index) => {
                    const open = opened.has(`${name}:${item.id}`);
                    return (
                      <li key={item.id} className="flex flex-col gap-1">
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-label={item.title ?? `#${item.id}`}
                          onClick={() => toggleOpened(`${name}:${item.id}`)}
                          className={`relative block w-full text-left lg:w-32 ${seenIds.has(item.id) ? 'opacity-40' : ''}`}
                        >
                          <Poster movie={item} />
                          {seenIds.has(item.id) && (
                            <span className="absolute inset-x-0 bottom-0 rounded-b bg-black/80 py-0.5 text-center text-[11px] font-bold text-white">
                              VU
                            </span>
                          )}
                          <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-[11px] font-semibold tabular-nums text-white">
                            {index + 1}
                          </span>
                        </button>
                        {open && (
                          <div className="flex min-w-0 flex-col gap-1">
                            <span className="text-xs font-semibold text-slate-800 lg:text-sm">{item.title ?? `#${item.id}`}</span>
                            <span className="text-[11px] text-slate-500">
                              {year(item.releaseDate)} · {item.score.toFixed(2)}
                            </span>
                            {item.reasons.map((reason) => (
                              <span key={`${reason.kind}:${reason.name}`} className="text-[11px] text-slate-600">
                                {KIND_LABELS[reason.kind] ?? reason.kind} : {reason.name}
                              </span>
                            ))}
                            <button
                              type="button"
                              onClick={() => toggleSeen(item)}
                              className={`mt-1 rounded-md border px-2 py-1.5 text-xs font-semibold ${
                                seenIds.has(item.id) ? 'border-slate-300 bg-white text-slate-700' : 'border-slate-900 bg-slate-900 text-white'
                              }`}
                            >
                              {seenIds.has(item.id) ? 'Pas vu' : 'Déjà vu'}
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </Paper>
            );
          })}
          </div>
        </div>
      )}
    </div>
  );
}
