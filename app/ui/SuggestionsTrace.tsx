'use client';

// Déroulé de la liste « À voir » (demande d'Arthur du 2026-12-06 : « comprendre toutes les étapes
// par lesquelles on passe », sources comprises). Données : `trace` de POST
// /admin/suggestions/preview (movietime-api, src/handlers/toSeeTrace.js). Affichage seulement.

import { useMemo, useState } from 'react';
import Accordion from '@mui/material/Accordion';
import AccordionSummary from '@mui/material/AccordionSummary';
import AccordionDetails from '@mui/material/AccordionDetails';
import TextField from '@mui/material/TextField';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

export type SourceName = 'popular' | 'topRated' | 'reco' | 'saga' | 'taste';
export type FilterName = 'excluded' | 'noDate' | 'unreleased' | 'noPoster' | 'fewVotes';
type Fate = FilterName | 'sagaSkipped' | 'kept' | 'notReached';

export type TraceFilm = {
  title: string | null;
  year: number | null;
  votes: number | null;
  note: number | null;
  sources: SourceName[];
  recoFrom: Array<[number, number]>;
  tasteRank: number | null;
};
export type TraceReads = {
  counts: { liked: number; seen: number; toBeSeen: number; excluded: number };
  seeds: Array<{ id: number; kind: 'liked' | 'seen' | 'toWatch'; title: string | null; received: number }>;
  popular: { received: number };
  topRated: { received: number };
  reco: { received: number; distinct: number };
  sagas: Array<{
    saga: string;
    share: number;
    chosenId: number | null;
    missing: Array<{ id: number; title: string | null; year: number | null }>;
  }>;
  taste: { liked: number; known: number; pool: number };
  timings: Record<string, number>;
};
export type Trace = { reads: TraceReads; films: Record<string, TraceFilm> };
type FunnelRow = { source: SourceName | 'all'; distinct: number; scored: number; sagaSkipped: number; kept: number } & Record<
  FilterName,
  number
>;
export type VariantTrace = {
  funnel: FunnelRow[];
  removed: Record<FilterName, number[]>;
  scored: number;
  reached: number;
  lastKeptScore: number | null;
  tastePoolOutside: number;
  sagaSkipped: Array<{ id: number; keptId: number; saga: string }>;
  replaced: Array<{ fromId: number; toId: number }>;
  fates: Record<string, Fate>;
  ranks: Record<string, number>;
};

const SOURCE_LABELS: Record<SourceName | 'all', string> = {
  popular: 'Populaires TMDB',
  topRated: 'Mieux notés TMDB',
  reco: 'Recommandations TMDB',
  saga: 'Suites de sagas',
  taste: 'Goûts proches',
  all: 'Tous, sans doublons',
};
const FILTERS: FilterName[] = ['excluded', 'noDate', 'unreleased', 'noPoster', 'fewVotes'];
const FILTER_LABELS: Record<FilterName, string> = {
  excluded: 'déjà rangés ou passés',
  noDate: 'sans date de sortie',
  unreleased: 'pas encore sortis',
  noPoster: 'sans affiche',
  fewVotes: 'pas assez de votes',
};
const FATE_LABELS: Record<Fate, string> = {
  ...Object.fromEntries(FILTERS.map((filter) => [filter, `retiré : ${FILTER_LABELS[filter]}`])),
  sagaSkipped: 'écarté : un autre film de la même saga est mieux classé',
  kept: 'dans la liste',
  notReached: 'noté, mais classé trop bas',
} as Record<Fate, string>;
const KIND_LABELS = { liked: 'coups de cœur', seen: 'vus (sans coup de cœur)', toWatch: '« à voir »' };
const TIMING_LABELS: Record<string, string> = {
  userMovies: 'Films du compte (DynamoDB)',
  popular: 'Populaires TMDB',
  topRated: 'Mieux notés TMDB',
  seedRecommendations: 'Recommandations TMDB des films de départ',
  sagaGaps: 'Sagas commencées (badges)',
  rankedDetails: 'Fiches des films rangés (profil de genres)',
  tasteModelLoad: 'Goûts proches : chargement du modèle',
  tasteRank: 'Goûts proches : calcul et classement',
  tasteDetails: 'Goûts proches : fiches TMDB (ancien fichier)',
  step1: '= Lectures en parallèle, au total',
  sagaDetails: 'Fiches des films manquants des sagas',
  total: '= Toutes les lectures',
  traceTitles: 'Titres pour ce déroulé (aperçu seulement)',
};

const filmLabel = (films: Record<string, TraceFilm>, id: number) => {
  const film = films[id];
  return `${film?.title ?? `#${id}`}${film?.year ? ` (${film.year})` : ''}`;
};
const fmt = (n: number) => n.toLocaleString('fr-FR');

function Section({ title, children, defaultExpanded = false }: { title: React.ReactNode; children: React.ReactNode; defaultExpanded?: boolean }) {
  return (
    <Accordion disableGutters elevation={0} defaultExpanded={defaultExpanded} className="border border-slate-200">
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <span className="text-sm">{title}</span>
      </AccordionSummary>
      <AccordionDetails className="flex flex-col gap-2 text-sm">{children}</AccordionDetails>
    </Accordion>
  );
}

function FilmList({ ids, films, extra }: { ids: number[]; films: Record<string, TraceFilm>; extra?: (id: number) => string }) {
  if (!ids.length) return <p className="text-xs text-slate-500">Aucun.</p>;
  return (
    <ul className="max-h-64 overflow-y-auto text-xs">
      {ids.map((id) => (
        <li key={id}>
          {filmLabel(films, id)}
          {extra ? ` — ${extra(id)}` : ''}
        </li>
      ))}
    </ul>
  );
}

// Comment chaque source a été obtenue : une fois, au-dessus des colonnes
export function ReadsPanel({ reads, films }: { reads: TraceReads; films: Record<string, TraceFilm> }) {
  const byKind = (['liked', 'seen', 'toWatch'] as const).map((kind) => ({
    kind,
    seeds: reads.seeds.filter((seed) => seed.kind === kind),
  }));
  return (
    <Section title={<b>Lectures, communes à toutes les colonnes</b>}>
      <p>
        <b>Compte :</b> {reads.counts.liked} coups de cœur, {reads.counts.seen} vus, {reads.counts.toBeSeen} à voir ;{' '}
        {reads.counts.excluded} films rangés ou passés au total, jamais proposés.
      </p>

      <Section title={`1. Populaires TMDB : ${fmt(reads.popular.received)} films`}>
        <p>
          Les 50 premières pages des films les plus votés sur TMDB (20 par page), sans les films pour adultes. La même
          liste pour tout le monde, gardée 24 h.
        </p>
      </Section>

      <Section title={`2. Mieux notés TMDB : ${fmt(reads.topRated.received)} films`}>
        <p>
          Les 10 premières pages des films les mieux notés parmi ceux qui ont au moins 2 000 votes, sans les films pour
          adultes. La même liste pour tout le monde, gardée 24 h.
        </p>
      </Section>

      <Section
        title={`3. Recommandations TMDB : ${reads.seeds.length} films de départ → ${fmt(reads.reco.received)} recommandations, ${fmt(reads.reco.distinct)} films différents`}
      >
        <p>
          Films de départ tirés au hasard (tirage fixe dans le dashboard, le même pour toutes les colonnes) : jusqu’à 30
          coups de cœur, 15 vus sans coup de cœur et 15 « à voir ». Pour chacun, la première page de recommandations TMDB
          (environ 20 films), sans les films pour adultes, gardée 24 h. Un film recommandé par plusieurs films de départ
          cumule les points : poids du film de départ ÷ (1 + rang × 0,15), le total ramené à 1 pour le plus recommandé.
        </p>
        {byKind.map(({ kind, seeds }) => (
          <div key={kind}>
            <p className="font-semibold">
              {seeds.length} {KIND_LABELS[kind]}
            </p>
            <ul className="text-xs">
              {seeds.map((seed) => (
                <li key={seed.id}>
                  {seed.title ?? `#${seed.id}`} — {seed.received} recommandations
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section title={`4. Suites de sagas : ${reads.sagas.length} sagas commencées`}>
        <p>
          Sagas dont au moins un film est rangé, sans qu’ils le soient tous. Pour chacune, les films non rangés ; le plus
          ancien déjà sorti devient candidat (une suite par saga).
        </p>
        <ul className="text-xs">
          {reads.sagas.map((saga) => (
            <li key={saga.saga} className="mb-1">
              <b>{saga.saga}</b> ({Math.round(saga.share * 100)} % rangés) — manquent :{' '}
              {saga.missing.map((movie) => `${movie.title ?? `#${movie.id}`}${movie.year ? ` (${movie.year})` : ''}`).join(', ')}
              {' → '}
              {saga.chosenId ? <b>{filmLabel(films, saga.chosenId)}</b> : 'aucun (pas encore sortis)'}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={`5. Goûts proches : ${reads.taste.known} coups de cœur connus du modèle sur ${reads.taste.liked} → ${reads.taste.pool} films`}>
        <p>
          Le modèle connaît 15 789 films sortis jusqu’à fin 2023. Le vecteur de la personne est calculé à partir de ses
          coups de cœur connus ; tous les films du modèle sont notés, ceux déjà rangés retirés, et les {reads.taste.pool}{' '}
          meilleurs gardés. Dans chaque colonne, les N premiers (curseur « nombre de films ») deviennent candidats si le
          poids est au-dessus de 0 ; les {reads.taste.pool} donnent leur bonus même à un film venu d’une autre source.
        </p>
      </Section>

      <Section title="Durée des lectures">
        <table className="text-xs">
          <tbody>
            {Object.entries(reads.timings).map(([key, ms]) => (
              <tr key={key}>
                <td className="pr-4">{TIMING_LABELS[key] ?? key}</td>
                <td className="text-right tabular-nums">{(ms / 1000).toFixed(2)} s</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-500">Les lectures de l’étape 1 se font en même temps : leur total n’est pas la somme.</p>
      </Section>
    </Section>
  );
}

// Formule de la note avec les poids de la colonne
function Formula({ settings }: { settings: Record<string, number> }) {
  const parts = [
    ['recommandations', settings.recoWeight],
    ['note TMDB', settings.qualityWeight],
    ['récence', settings.recencyWeight],
    ['genres préférés', settings.genreWeight],
    ['suite de saga', settings.sagaNextWeight],
    ['goûts proches', settings.tasteWeight],
  ] as const;
  return (
    <p className="text-xs">
      score = {parts.map(([label, weight]) => `${weight} × ${label}`).join(' + ')} − {settings.likelySeenWeight} × déjà vu probable
      <br />
      <span className="text-slate-500">Chaque critère vaut entre 0 et 1 ; le détail par film est dans sa fiche (clic sur l’affiche).</span>
    </p>
  );
}

export function VariantTracePanel({
  trace,
  films,
  settings,
  size,
}: {
  trace: VariantTrace;
  films: Record<string, TraceFilm>;
  settings: Record<string, number>;
  size: number;
}) {
  const columns: Array<[keyof FunnelRow, string]> = [
    ['distinct', 'candidats'],
    ...FILTERS.map((filter) => [filter, `− ${FILTER_LABELS[filter]}`] as [keyof FunnelRow, string]),
    ['sagaSkipped', 'écartés (saga)'],
    ['kept', 'dans la liste'],
  ];
  return (
    <Section title="Déroulé">
      <p className="font-semibold">1. Candidats par source, et ce qu’il en reste après chaque filtre</p>
      <div className="overflow-x-auto">
        <table className="text-xs tabular-nums">
          <thead>
            <tr>
              <th className="pr-2 text-left font-normal" />
              {columns.map(([key, label]) => (
                <th key={key} className="px-1 text-right align-bottom font-normal text-slate-500">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {trace.funnel.map((row) => (
              <tr key={row.source} className={row.source === 'all' ? 'border-t font-semibold' : ''}>
                <td className="pr-2 whitespace-nowrap">{SOURCE_LABELS[row.source]}</td>
                {columns.map(([key]) => (
                  <td key={key} className="px-1 text-right">
                    {fmt(row[key] as number)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Un film venu de plusieurs sources compte dans chaque ligne. Colonnes des filtres : films restants après le filtre.
        {settings.tasteWeight > 0
          ? ` Goûts proches : ${trace.tastePoolOutside} films du modèle au-delà des ${settings.tasteCandidates} premiers ne sont pas candidats (ils donnent seulement leur bonus).`
          : ' Goûts proches : poids à 0, aucun film candidat.'}
      </p>

      <p className="mt-2 font-semibold">2. Films retirés, par filtre (dans cet ordre)</p>
      {FILTERS.map((filter) => (
        <Section key={filter} title={`${FILTER_LABELS[filter]}${filter === 'fewVotes' ? ` (moins de ${settings.minVotes})` : ''} : ${trace.removed[filter].length}`}>
          <FilmList
            ids={trace.removed[filter]}
            films={films}
            extra={filter === 'fewVotes' ? (id) => `${fmt(films[id]?.votes ?? 0)} votes` : undefined}
          />
        </Section>
      ))}

      <p className="mt-2 font-semibold">3. Notation</p>
      <Formula settings={settings} />

      <p className="mt-2 font-semibold">4. Classement</p>
      <p className="text-xs">
        {fmt(trace.scored)} films notés et triés. Les {trace.reached} premiers ont été parcourus pour remplir {size} places
        {trace.lastKeptScore !== null ? ` ; le dernier gardé a ${trace.lastKeptScore} points` : ''}.
      </p>

      <Section title={`5. Un seul film par saga : ${trace.sagaSkipped.length} écartés`}>
        <FilmList
          ids={trace.sagaSkipped.map(({ id }) => id)}
          films={films}
          extra={(id) => {
            const skip = trace.sagaSkipped.find((entry) => entry.id === id)!;
            return `${skip.saga.replace(/^saga#/, '')}, déjà représentée par ${filmLabel(films, skip.keptId)}`;
          }}
        />
      </Section>

      <Section title={`6. Premier film manquant d’une saga : ${trace.replaced.length} remplacements`}>
        {trace.replaced.length ? (
          <ul className="text-xs">
            {trace.replaced.map(({ fromId, toId }) => (
              <li key={fromId}>
                {filmLabel(films, fromId)} → {filmLabel(films, toId)}, plus ancien et pas encore vu
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">Aucun.</p>
        )}
      </Section>

      <p className="mt-2 font-semibold">7. Liste finale : les {size} films ci-dessous</p>
    </Section>
  );
}

// D'où vient un film : lignes lisibles pour sa fiche et la recherche
export function sourcesText(film: TraceFilm | undefined, reads: TraceReads): string[] {
  if (!film) return [];
  const seedTitle = new Map(reads.seeds.map((seed) => [seed.id, seed.title ?? `#${seed.id}`]));
  return film.sources.map((source) => {
    if (source === 'reco') {
      return `Recommandé par ${film.recoFrom.map(([seed, rank]) => `${seedTitle.get(seed)} (rang ${rank})`).join(', ')}`;
    }
    if (source === 'taste') return `Goûts proches (${film.tasteRank}ᵉ sur ${reads.taste.pool})`;
    return SOURCE_LABELS[source];
  });
}

// Recherche par titre : d'où vient le film et ce qu'il devient dans chaque colonne
export function FilmSearch({
  trace,
  variants,
  columnNames,
}: {
  trace: Trace;
  variants: Array<VariantTrace | undefined>;
  columnNames: string[];
}) {
  const [query, setQuery] = useState('');
  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('fr');
    if (q.length < 2) return [];
    return Object.entries(trace.films)
      .filter(([, film]) => film.title?.toLocaleLowerCase('fr').includes(q))
      .slice(0, 10);
  }, [query, trace.films]);
  return (
    <div className="flex flex-col gap-2">
      <TextField size="small" label="Suivre un film (titre)" value={query} onChange={(event) => setQuery(event.target.value)} />
      {query.trim().length >= 2 && !matches.length && (
        <p className="text-xs text-slate-400">Aucun candidat de ce titre : le film n’est venu d’aucune source.</p>
      )}
      {matches.map(([id, film]) => (
        <div key={id} className="rounded bg-white p-2 text-xs text-slate-900">
          <p className="font-semibold">
            {film.title} {film.year ? `(${film.year})` : ''}
            {film.votes !== null ? ` · ${fmt(film.votes)} votes` : ''}
            {film.note ? ` · ★ ${film.note.toFixed(1)}` : ''}
          </p>
          <ul>
            {sourcesText(film, trace.reads).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <ul className="mt-1">
            {variants.map((variant, index) => {
              const fate = variant?.fates[id];
              if (!variant) return null;
              return (
                <li key={columnNames[index]}>
                  <b>{columnNames[index]} :</b>{' '}
                  {fate
                    ? `${FATE_LABELS[fate]}${variant.ranks[id] ? ` (${variant.ranks[id]}ᵉ sur ${fmt(variant.scored)} notés)` : ''}`
                    : 'pas candidat dans cette colonne'}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
