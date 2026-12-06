'use client';

// Page « Suggestions » (décision d'Arthur du 2026-12-05) : régler les poids des films suggérés,
// comparer des réglages sur un compte, juger les films, mettre un réglage en service.
// API : GET/PUT /admin/suggestions/settings, POST /admin/suggestions/preview (movietime-api,
// src/handlers/suggestionsAdmin.js). Les jugements (« envie », « déjà vu ») restent dans ce
// navigateur (localStorage), par environnement, liste et compte : ils servent à compter le score
// de chaque réglage, pas à l'app.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import Slider from '@mui/material/Slider';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Accordion from '@mui/material/Accordion';
import AccordionSummary from '@mui/material/AccordionSummary';
import AccordionDetails from '@mui/material/AccordionDetails';
import CircularProgress from '@mui/material/CircularProgress';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FavoriteIcon from '@mui/icons-material/Favorite';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { getApiUrl, useApiEnv, type ApiEnv } from '@/app/lib/api-env';
import type { StatsUser } from '@/app/ui/UserGrid';
import {
  FilmSearch,
  ReadsPanel,
  VariantTracePanel,
  sourcesText,
  type Trace,
  type VariantTrace,
} from '@/app/ui/SuggestionsTrace';
import { AlgorithmPanel } from '@/app/ui/SuggestionsAlgorithm';
import { StepByStep, type Step } from '@/app/ui/SuggestionsSteps';

type ListName = 'toSee' | 'toRank';
type Settings = Record<string, number>;
type SchemaEntry = { key: string; label: string; help: string; min: number; max: number; step: number };
type ListSettings = {
  schema: SchemaEntry[];
  defaults: Settings;
  current: Settings;
  updatedAt: string | null;
  history: Array<{ updatedAt: string; settings: Settings | null }>;
  steps?: Step[];
};
type PreviewItem = {
  id: number;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  vote_average: number | null;
  vote_count: number | null;
  score: number;
  contributions: Record<string, number>;
  why: string[];
};
type Preview = {
  counts: { liked: number; seen: number; toBeSeen: number; excluded: number };
  variants: Array<{ settings: Settings; items: PreviewItem[]; trace?: VariantTrace }>;
  // Déroulé (« À voir » seulement) : lectures communes et films vus pendant le calcul
  trace?: Trace;
};
type Mark = { want?: boolean; seen?: boolean };
// modelOnly (« À voir ») : les films du modèle « goûts proches » dans son ordre, sans critère ni
// filtre ; pas de réglage, pas de mise en service
type Column = { name: string; settings: Settings; editable: boolean; modelOnly?: boolean };
type Account = { userId: string | null; label: string };

const LIST_LABELS: Record<ListName, string> = { toSee: 'À voir', toRank: 'Déjà vus ?' };
const LIST_QUESTIONS: Record<ListName, string> = {
  toSee: 'Bon film = envie de le voir, et pas déjà vu.',
  toRank: 'Bon film = déjà vu (la liste propose des films vus mais pas encore rangés).',
};
const EMPTY_ACCOUNT: Account = { userId: null, label: 'Compte vide (nouvel inscrit)' };
const POSTER_BASE = 'https://image.tmdb.org/t/p/w154';
const MAX_COLUMNS = 3;
const SIZE = 20;

const marksKey = (env: ApiEnv, list: ListName, userId: string | null) =>
  `suggestions-marks:${env}:${list}:${userId ?? 'vide'}`;

function readMarks(key: string): Record<string, Mark> {
  try {
    return JSON.parse(window.localStorage.getItem(key) || '{}');
  } catch {
    return {};
  }
}

const isGood = (list: ListName, mark: Mark | undefined) =>
  list === 'toSee' ? Boolean(mark?.want) && !mark?.seen : Boolean(mark?.seen);

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });

const sameSettings = (a: Settings, b: Settings) => Object.keys(a).every((key) => a[key] === b[key]);

export default function SuggestionsLab() {
  const { apiEnv } = useApiEnv();
  const [list, setList] = useState<ListName>('toSee');
  const [allSettings, setAllSettings] = useState<Record<ListName, ListSettings> | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([EMPTY_ACCOUNT]);
  const [account, setAccount] = useState<Account | null>(null);
  // Variantes modifiables, par liste ; la colonne « En service » se déduit du réglage lu
  const [variantsByList, setVariantsByList] = useState<Partial<Record<ListName, Column[]>>>({});
  // Aperçu rangé avec ce qui l'a produit : il disparaît quand on change d'env, de liste ou de compte
  const [previewState, setPreviewState] = useState<{ key: string; preview: Preview } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Jugements changés dans cette page, par clé ; les autres sont relus du localStorage
  const [marksByKey, setMarksByKey] = useState<Record<string, Record<string, Mark>>>({});
  const [detail, setDetail] = useState<PreviewItem | null>(null);
  const [confirm, setConfirm] = useState<{ settings: Settings | null; label: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const listSettings = allSettings?.[list];

  // Réglages des deux listes et comptes (grille de l'accueil), relus à chaque changement d'env
  const loadSettings = useCallback(async () => {
    const response = await fetch(getApiUrl('/admin/suggestions/settings', apiEnv), { cache: 'no-store' });
    if (!response.ok) throw new Error(`Réglages illisibles (${response.status})`);
    const data = await response.json();
    setAllSettings(data.lists);
    return data.lists as Record<ListName, ListSettings>;
  }, [apiEnv]);

  useEffect(() => {
    let cancelled = false;
    fetch(getApiUrl('/admin/suggestions/settings', apiEnv), { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error(`Réglages illisibles (${response.status})`);
        return response.json();
      })
      .then((data) => !cancelled && setAllSettings(data.lists))
      .catch((e) => !cancelled && setError(e.message));
    fetch(getApiUrl('/admin/stats', apiEnv), { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : { users: [] }))
      .then((data: { users?: StatsUser[] }) => {
        if (cancelled) return;
        const people = (data.users || [])
          .filter((user) => !user.guest || user.name)
          .map((user) => ({ userId: user.userId, label: user.name || user.email || user.userId }))
          .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
        setAccounts([EMPTY_ACCOUNT, ...people]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiEnv]);

  // Colonnes : le réglage en service, puis les variantes (une au départ, copie du réglage en service)
  const variants = useMemo<Column[]>(
    () =>
      variantsByList[list] ??
      (listSettings ? [{ name: 'Variante B', settings: { ...listSettings.current }, editable: true }] : []),
    [variantsByList, list, listSettings],
  );
  const columns = useMemo<Column[]>(
    () => (listSettings ? [{ name: 'En service', settings: listSettings.current, editable: false }, ...variants] : []),
    [listSettings, variants],
  );
  const setColumns = (update: (previous: Column[]) => Column[]) =>
    setVariantsByList((previous) => ({ ...previous, [list]: update(columns).filter((column) => column.editable) }));

  const previewKey = `${apiEnv}:${list}:${account?.userId ?? 'vide'}`;
  const preview = previewState?.key === previewKey ? previewState.preview : null;

  // Jugements de ce compte pour cette liste
  const storageKey = marksKey(apiEnv, list, account?.userId ?? null);
  const marks = useMemo(
    () => marksByKey[storageKey] ?? (account && typeof window !== 'undefined' ? readMarks(storageKey) : {}),
    [marksByKey, storageKey, account],
  );

  const setMark = (movieId: number, change: Mark) => {
    const next = { ...marks, [movieId]: { ...marks[movieId], ...change } };
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    setMarksByKey((previous) => ({ ...previous, [storageKey]: next }));
  };

  const compute = async () => {
    if (!account) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(getApiUrl('/admin/suggestions/preview', apiEnv), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          list,
          userId: account.userId,
          size: SIZE,
          variants: columns.map((column) => ({ settings: column.settings, modelOnly: column.modelOnly })),
        }),
      });
      if (!response.ok) throw new Error(`Calcul impossible (${response.status})`);
      setPreviewState({ key: previewKey, preview: await response.json() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const updateColumn = (index: number, settings: Settings) =>
    setColumns((previous) => previous.map((column, i) => (i === index ? { ...column, settings } : column)));

  const addColumn = () =>
    listSettings &&
    setColumns((previous) => [
      ...previous,
      { name: `Variante ${String.fromCharCode(65 + previous.length)}`, settings: { ...listSettings.current }, editable: true },
    ]);

  const addModelOnlyColumn = () =>
    listSettings &&
    setColumns((previous) => [
      ...previous,
      { name: 'Modèle seul', settings: { ...listSettings.current }, editable: true, modelOnly: true },
    ]);

  const removeColumn = (index: number) => setColumns((previous) => previous.filter((_, i) => i !== index));

  const save = async () => {
    if (!confirm) return;
    setSaving(true);
    try {
      const response = await fetch(getApiUrl(`/admin/suggestions/settings/${list}`, apiEnv), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: confirm.settings }),
      });
      if (!response.ok) throw new Error(`Enregistrement impossible (${response.status})`);
      await loadSettings();
      setConfirm(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const scores = useMemo(
    () =>
      preview?.variants.map((variant) => ({
        good: variant.items.filter((item) => isGood(list, marks[item.id])).length,
        judged: variant.items.filter((item) => marks[item.id]).length,
        total: variant.items.length,
      })) ?? [],
    [preview, marks, list],
  );

  return (
    <div className="w-full max-w-6xl">
      <h1 className="mb-1 text-2xl font-semibold text-white">Suggestions</h1>
      <p className="mb-4 text-sm text-slate-300">
        Réglages des films suggérés ({apiEnv === 'prod' ? 'PROD' : 'DEV / staging'}). Les aperçus ne changent rien ; seul
        « Utiliser ce réglage » le met en service.
      </p>

      <Paper className="mb-4 flex flex-col gap-3 p-4 md:flex-row md:items-center">
        <ToggleButtonGroup exclusive size="small" value={list} onChange={(_, value) => value && setList(value)}>
          <ToggleButton value="toSee">À voir</ToggleButton>
          <ToggleButton value="toRank">Déjà vus ?</ToggleButton>
        </ToggleButtonGroup>
        <Autocomplete
          className="min-w-0 flex-1"
          size="small"
          options={accounts}
          value={account}
          onChange={(_, value) => setAccount(value)}
          getOptionLabel={(option) => option.label}
          isOptionEqualToValue={(a, b) => a.userId === b.userId}
          renderInput={(params) => <TextField {...params} label="Compte" />}
        />
        <Button variant="contained" disabled={!account || loading || !columns.length} onClick={compute}>
          {loading ? <CircularProgress size={20} color="inherit" /> : 'Calculer'}
        </Button>
      </Paper>

      <div className="mb-4">
        <AlgorithmPanel list={list} settings={listSettings?.current} />
      </div>

      {list === 'toSee' && listSettings?.steps && (
        <StepByStep
          key={`${apiEnv}:${account?.userId ?? 'aucun'}`}
          apiEnv={apiEnv}
          userId={account ? account.userId : undefined}
          steps={listSettings.steps}
          settings={listSettings.current}
          schema={listSettings.schema}
        />
      )}

      {error && <p className="mb-4 rounded bg-red-100 p-3 text-sm text-red-800">{error}</p>}
      {preview && (
        <p className="mb-2 text-sm text-slate-300">
          {preview.counts.liked} coups de cœur, {preview.counts.seen} vus, {preview.counts.toBeSeen} à voir,{' '}
          {preview.counts.excluded} films rangés ou passés. {LIST_QUESTIONS[list]}
        </p>
      )}
      {preview?.trace && (
        <div className="mb-4 flex flex-col gap-2">
          <ReadsPanel reads={preview.trace.reads} films={preview.trace.films} />
          <FilmSearch
            trace={preview.trace}
            variants={preview.variants.map((variant) => variant.trace)}
            columnNames={columns.map((column) => column.name)}
          />
        </div>
      )}

      <div className={`grid grid-cols-1 gap-4 ${columns.length > 2 ? 'lg:grid-cols-3' : 'md:grid-cols-2'}`}>
        {columns.map((column, index) => {
          const changed = listSettings && !sameSettings(column.settings, listSettings.current);
          const variant = preview?.variants[index];
          const score = scores[index];
          return (
            <Paper key={column.name} className="flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">{column.name}</h2>
                {score && (
                  <span className="rounded bg-slate-900 px-2 py-1 text-sm font-semibold text-white">
                    {score.good} / {score.total}
                    {score.judged < score.total && <span className="font-normal text-slate-300"> ({score.total - score.judged} à juger)</span>}
                  </span>
                )}
              </div>

              {column.modelOnly && (
                <p className="text-xs text-slate-500">
                  Les films du modèle « goûts proches » dans son ordre, et rien d’autre : pas de note, de récence, de
                  genres ni de recommandations, aucun filtre (date, affiche, votes, un film par saga). Seuls les films
                  déjà rangés ou passés manquent : le modèle ne les propose pas. Score = proximité, 1 pour le premier.
                </p>
              )}

              {listSettings && !column.modelOnly && (
                <Accordion disableGutters elevation={0} className="border border-slate-200">
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                    <span className="text-sm">
                      Réglages{column.editable && changed ? ' (modifiés)' : ''}
                    </span>
                  </AccordionSummary>
                  <AccordionDetails className="flex flex-col gap-3">
                    {listSettings.schema.map((entry) => {
                      const value = column.settings[entry.key];
                      const differs = value !== listSettings.current[entry.key];
                      return (
                        <div key={entry.key}>
                          <div className="flex justify-between text-sm">
                            <span className={differs ? 'font-semibold text-blue-700' : ''}>{entry.label}</span>
                            <span className="tabular-nums">{value}</span>
                          </div>
                          <Slider
                            size="small"
                            min={entry.min}
                            max={entry.max}
                            step={entry.step}
                            value={value}
                            disabled={!column.editable}
                            onChange={(_, next) => updateColumn(index, { ...column.settings, [entry.key]: next as number })}
                          />
                          <p className="text-xs text-slate-500">{entry.help}</p>
                        </div>
                      );
                    })}
                    {column.editable && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="small" onClick={() => updateColumn(index, { ...listSettings.current })}>
                          Repartir du réglage en service
                        </Button>
                        <Button size="small" onClick={() => updateColumn(index, { ...listSettings.defaults })}>
                          Valeurs par défaut
                        </Button>
                      </div>
                    )}
                  </AccordionDetails>
                </Accordion>
              )}

              {column.editable && (
                <div className="flex flex-wrap gap-2">
                  {!column.modelOnly && (
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!changed}
                      onClick={() => setConfirm({ settings: column.settings, label: column.name })}
                    >
                      Utiliser ce réglage
                    </Button>
                  )}
                  {columns.length > 2 && (
                    <Button size="small" color="inherit" onClick={() => removeColumn(index)}>
                      Retirer
                    </Button>
                  )}
                </div>
              )}

              {variant?.trace && preview?.trace && (
                <VariantTracePanel trace={variant.trace} films={preview.trace.films} settings={variant.settings} size={SIZE} />
              )}

              {variant && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2">
                  {variant.items.map((item) => {
                    const mark = marks[item.id];
                    return (
                      <div key={item.id} className={`flex flex-col gap-1 rounded p-1 ${isGood(list, mark) ? 'bg-green-100' : ''}`}>
                        <button type="button" onClick={() => setDetail(item)} className="text-left">
                          {item.poster_path ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={`${POSTER_BASE}${item.poster_path}`} alt="" className="w-full rounded" loading="lazy" />
                          ) : (
                            <div className="aspect-[2/3] w-full rounded bg-slate-200" />
                          )}
                          <span className="line-clamp-2 text-xs font-semibold">{item.title}</span>
                          <span className="block text-xs text-slate-500">
                            {(item.release_date || '').slice(0, 4)}
                            {item.vote_average ? ` · ★ ${item.vote_average.toFixed(1)}` : ''}
                          </span>
                        </button>
                        <div className="flex gap-1">
                          {list === 'toSee' && (
                            <ToggleButton
                              size="small"
                              value="want"
                              selected={Boolean(mark?.want)}
                              onChange={() => setMark(item.id, { want: !mark?.want })}
                              title="Envie de le voir"
                              sx={{ p: '2px' }}
                            >
                              {mark?.want ? <FavoriteIcon fontSize="small" color="error" /> : <FavoriteBorderIcon fontSize="small" />}
                            </ToggleButton>
                          )}
                          <ToggleButton
                            size="small"
                            value="seen"
                            selected={Boolean(mark?.seen)}
                            onChange={() => setMark(item.id, { seen: !mark?.seen })}
                            title="Déjà vu"
                            sx={{ p: '2px' }}
                          >
                            {mark?.seen ? <VisibilityIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
                          </ToggleButton>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Paper>
          );
        })}
      </div>

      {columns.length > 0 && columns.length < MAX_COLUMNS && (
        <div className="mt-3 flex gap-2">
          <Button size="small" onClick={addColumn}>
            Ajouter une variante
          </Button>
          {list === 'toSee' && !columns.some((column) => column.modelOnly) && (
            <Button size="small" onClick={addModelOnlyColumn}>
              Ajouter : modèle seul
            </Button>
          )}
        </div>
      )}

      {listSettings && (
        <Paper className="mt-6 p-4">
          <h2 className="mb-2 text-base font-semibold">Historique « {LIST_LABELS[list]} »</h2>
          {listSettings.history.length === 0 ? (
            <p className="text-sm text-slate-500">Valeurs par défaut du code, jamais changées depuis le dashboard.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {listSettings.history.map((entry) => (
                <li key={entry.updatedAt} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {formatDate(entry.updatedAt)} — {entry.settings ? 'réglage mis en service' : 'retour aux valeurs par défaut'}
                  </span>
                  {entry.settings && columns[1]?.editable && (
                    <Button size="small" onClick={() => updateColumn(1, { ...entry.settings! })}>
                      Charger dans {columns[1].name}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {listSettings.updatedAt && (
            <Button
              className="mt-2"
              size="small"
              color="inherit"
              onClick={() => setConfirm({ settings: null, label: 'les valeurs par défaut du code' })}
            >
              Revenir aux valeurs par défaut
            </Button>
          )}
        </Paper>
      )}

      <Dialog open={Boolean(detail)} onClose={() => setDetail(null)} fullWidth maxWidth="xs">
        {detail && (
          <>
            <DialogTitle>{detail.title}</DialogTitle>
            <DialogContent>
              <p className="mb-2 text-sm text-slate-600">
                {(detail.release_date || '').slice(0, 4)}
                {detail.vote_average ? ` · ★ ${detail.vote_average.toFixed(1)}` : ''}
                {detail.vote_count ? ` · ${detail.vote_count.toLocaleString('fr-FR')} votes` : ''} · score {detail.score}
              </p>
              <ul className="flex flex-col gap-1 text-sm">
                {Object.entries(detail.contributions).map(([label, value]) => (
                  <li key={label} className="flex items-center gap-2">
                    <span className="w-36 shrink-0">{label}</span>
                    <span className="relative h-2 flex-1 rounded bg-slate-100">
                      <span
                        className={`absolute top-0 h-2 rounded ${value < 0 ? 'right-1/2 bg-red-400' : 'left-1/2 bg-green-500'}`}
                        style={{ width: `${Math.min(50, Math.abs(value) * 25)}%` }}
                      />
                    </span>
                    <span className="w-12 text-right tabular-nums">{value > 0 ? `+${value}` : value}</span>
                  </li>
                ))}
              </ul>
              {preview?.trace ? (
                <ul className="mt-2 text-xs text-slate-500">
                  {sourcesText(preview.trace.films[detail.id], preview.trace.reads).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                  {detail.why.filter((w) => w.startsWith('à la place de')).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : (
                detail.why.length > 0 && <p className="mt-2 text-xs text-slate-500">{detail.why.join(' · ')}</p>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setDetail(null)}>Fermer</Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={Boolean(confirm)} onClose={() => !saving && setConfirm(null)}>
        <DialogTitle>Mettre en service ?</DialogTitle>
        <DialogContent>
          <p className="text-sm">
            « {LIST_LABELS[list]} » utilisera {confirm?.label === 'les valeurs par défaut du code' ? confirm.label : `le réglage de ${confirm?.label}`}{' '}
            pour tout le monde en <b>{apiEnv === 'prod' ? 'PROD' : 'DEV / staging'}</b>, dans les 5 minutes. Les listes déjà
            calculées gardent l’ancien réglage jusqu’à leur recalcul (24 h au plus).
          </p>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)} disabled={saving}>
            Annuler
          </Button>
          <Button variant="contained" onClick={save} disabled={saving}>
            Mettre en service
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
