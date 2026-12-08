'use client';

// Page utilisateur (2026-12-03) : ce que l'app sait de l'activité d'une personne, lu sur
// GET /admin/users/{id}/activity (calcul côté API, lecture seule).

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Button from '@mui/material/Button';
import { BarChart } from '@mui/x-charts/BarChart';
import PhoneAndroidIcon from '@mui/icons-material/PhoneAndroid';
import MovieIcon from '@mui/icons-material/Movie';
import StyleIcon from '@mui/icons-material/Style';
import SendIcon from '@mui/icons-material/Send';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import HistoryIcon from '@mui/icons-material/History';
import { getApiUrl, useApiEnv } from '@/app/lib/api-env';
import { Avatar } from '@/app/ui/UserGrid';
import UserToSee from '@/app/ui/UserToSee';
import UserWeeklyMovie from '@/app/ui/UserWeeklyMovie';

const SERIES_1 = '#257de0';
const TIME_ZONE = 'Europe/Paris';
const POSTER_BASE = 'https://image.tmdb.org/t/p/w92';

type Person = { userId: string; name: string | null; guest: boolean; photoUrl: string | null; deleted: boolean };
type Kind = 'movie' | 'series';
type ListName = 'seen' | 'liked' | 'toSee';

type Item =
  | { type: 'visit'; at: string; endAt: string; durationSec: number; screens: string[]; platform: string | null; appVersion: string | null }
  | { type: 'title'; at: string | null; kind: Kind; id: number; lists: ListName[]; title: string | null; posterPath: string | null }
  | { type: 'swipe'; at: string; durationSec: number | null; viewed: number; liked: number; toSee: number; ignored: number }
  | { type: 'suggestion'; at: string; direction: 'sent' | 'received'; kind: Kind; id: number; person: Person; title: string | null; posterPath: string | null }
  | { type: 'badge'; at: string; title: string | null; badgeType: string | null; total: number }
  | { type: 'log'; at: string; action: string };

type ListCounts = { seen: number; liked: number; toSee: number };

type UserActivityData = {
  generatedAt: string;
  user: {
    userId: string;
    name: string | null;
    email: string | null;
    guest: boolean;
    photoUrl: string | null;
    score: number;
    createdAt: string | null;
    lastSeenAt: string | null;
    logins: Array<{ provider: 'email' | 'google' | 'apple'; createdAt: string | null }>;
    notifications: boolean;
    tutorialDone: boolean;
    device: { platform: string; appVersion: string; model: string | null; osVersion: string | null } | null;
  };
  counts: {
    visits7d: number;
    visits30d: number;
    movies: ListCounts;
    series: ListCounts;
    suggestionsSent: number;
    suggestionsReceived: number;
    friends: number;
    badges: number;
    swipeSessions: number;
  };
  daily: Array<{ date: string; visits: number; titles: number }>;
  screens: Array<{ screen: string; count: number }>;
  friends: Person[];
  timeline: { items: Item[]; nextBefore: string | null };
};

// Noms des écrans de l'app (navigateurs de movietime-mobile) ; « Accueil » = ancien nom de Home.
const SCREEN_LABELS: Record<string, string> = {
  Home: 'Accueil',
  Accueil: 'Accueil',
  Search: 'Recherche',
  Profile: 'Profil',
  Watchlists: 'Mes films',
  SeenMovies: 'Films vus',
  FilmsVus: 'Films vus',
  GridMoviesScreen: 'Grille de films',
  FilmScreen: 'Fiche film',
  SeriesScreen: 'Fiche série',
  PersonScreen: 'Fiche personne',
  RouletteScreen: 'Swipeur',
  Friends: 'Amis',
  FriendScreen: 'Profil d’un ami',
  MembersListScreen: 'Liste des membres',
  ExchangesScreen: 'Échanges',
  Notifications: 'Notifications',
  NotificationScreen: 'Notification',
  Leaderboard: 'Classement',
  BadgesScreen: 'Badges',
  BadgeScreen: 'Badge',
  SuggestFilmScreen: 'Suggérer',
  SuggestToFriendScreen: 'Conseiller à un ami',
  SignInMethods: 'Moyens de connexion',
  AuthWelcome: 'Connexion · accueil',
  Email: 'Connexion · email',
  Code: 'Connexion · code',
  CreateAccount: 'Création de compte',
  GuestAccount: 'Compte sans compte',
  Merge: 'Fusion de comptes',
};
const screenLabel = (screen: string) => SCREEN_LABELS[screen] ?? screen;

const LIST_LABELS: Record<ListName, string> = { seen: 'vu', liked: 'aimé', toSee: 'à voir' };
const LIST_ORDER: ListName[] = ['seen', 'liked', 'toSee'];
const PROVIDER_LABELS = { email: 'Email', google: 'Google', apple: 'Apple' };

const ACTION_LABELS: Record<string, string> = {
  'app-opened': 'A ouvert l’app',
  login: 'S’est connecté',
  logout: 'S’est déconnecté',
  subscribe: 'Inscription',
  guest_converted: 'A créé son compte (avant : sans compte)',
  guest_merged: 'A rattaché un compte sans compte',
  account_merged: 'A fusionné deux comptes',
  'tutoriel-done': 'A terminé le tutoriel',
  'movie-add-friend': 'A ajouté un ami',
  'movie-remove-friend': 'A retiré un ami',
  'movie-invitation': 'A envoyé une invitation',
  'movie-notification-read': 'A lu une notification',
  'user update': 'A modifié son profil',
};
function actionLabel(action: string) {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  const removed = /^(movie|series)-un(seen|like|tobeseen)$/.exec(action);
  if (removed) {
    const list = { seen: 'vus', like: 'aimés', tobeseen: 'à voir' }[removed[2]];
    return `A retiré ${removed[1] === 'movie' ? 'un film' : 'une série'} de « ${list} »`;
  }
  return action;
}

const numberFormat = new Intl.NumberFormat('fr-FR');
// « 0 aimé », « 1 aimé », « 2 aimés »
const plural = (n: number, one: string, many: string) => `${numberFormat.format(n)} ${n > 1 ? many : one}`;
const fullDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(iso));
const dateOnly = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: TIME_ZONE }).format(new Date(iso));
const timeOf = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE }).format(new Date(iso));
const dayKey = (iso: string) =>
  new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TIME_ZONE }).format(new Date(iso));
const dayHeading = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TIME_ZONE }).format(new Date(iso));
const shortDay = (date: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

function relativeTime(iso: string, nowMs: number) {
  const diffMin = Math.floor((nowMs - Date.parse(iso)) / 60000);
  if (diffMin < 1) return 'à l’instant';
  if (diffMin < 60) return `il y a ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `il y a ${diffH} h`;
  const diffD = Math.floor(diffH / 24);
  return diffD === 1 ? 'hier' : `il y a ${diffD} j`;
}

function duration(sec: number) {
  if (sec < 60) return 'moins d’une minute';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

const personName = (person: Person) =>
  person.deleted ? 'un utilisateur supprimé' : person.name ?? (person.guest ? 'quelqu’un sans compte' : 'quelqu’un sans nom');

function Card({ title, children, className = '' }: { title?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Paper elevation={0} className={`rounded-xl p-5 ${className}`}>
      {title && <h2 className="mb-3 text-sm font-semibold text-slate-800">{title}</h2>}
      {children}
    </Paper>
  );
}

function Tile({ label, value, detail }: { label: string; value: number; detail?: string }) {
  return (
    <Card>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{numberFormat.format(value)}</p>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </Card>
  );
}

function Poster({ path, label }: { path: string | null; label: string }) {
  if (!path) return <div className="h-12 w-8 shrink-0 rounded bg-slate-200" aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element -- affiches TMDB externes
  return <img src={`${POSTER_BASE}${path}`} alt={label} className="h-12 w-8 shrink-0 rounded object-cover" loading="lazy" />;
}

function PersonLink({ person }: { person: Person }) {
  if (person.deleted) return <span className="italic text-slate-500">{personName(person)}</span>;
  return (
    <Link href={`/users/${encodeURIComponent(person.userId)}`} className="font-medium text-slate-800 hover:underline">
      {personName(person)}
    </Link>
  );
}

function Header({ data, nowMs }: { data: UserActivityData; nowMs: number }) {
  const { user, counts } = data;
  const facts: string[] = [];
  if (user.createdAt) facts.push(`arrivé le ${dateOnly(user.createdAt)}`);
  facts.push(user.lastSeenAt ? `vu ${relativeTime(user.lastSeenAt, nowMs)}` : 'pas vu depuis 90 j');
  return (
    <Card>
      <div className="flex flex-wrap items-start gap-4">
        <Avatar user={user} size={72} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-slate-900">{user.name ?? (user.guest ? 'Sans compte' : 'Sans nom')}</h1>
            {/* Étiquette seulement quand le nom ne le dit pas déjà */}
            {(user.name || !user.guest) && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                {user.guest ? 'Sans compte' : 'Avec compte'}
              </span>
            )}
          </div>
          <p className="truncate text-sm text-slate-500">{user.email ?? user.userId}</p>
          <p className="mt-1 text-sm text-slate-700" title={user.lastSeenAt ? fullDate(user.lastSeenAt) : undefined}>
            {facts.join(' · ')}
          </p>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div className="flex gap-2">
              <dt className="shrink-0 text-slate-500">Connexion</dt>
              <dd className="text-slate-800">
                {user.logins.length ? user.logins.map((l) => PROVIDER_LABELS[l.provider]).join(', ') : 'aucune (sans compte)'}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="shrink-0 text-slate-500">Appareil</dt>
              <dd className="text-slate-800">
                {user.device
                  ? [user.device.platform, user.device.appVersion, user.device.model, user.device.osVersion && `OS ${user.device.osVersion}`]
                      .filter(Boolean)
                      .join(' · ')
                  : 'inconnu'}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="shrink-0 text-slate-500">Notifications</dt>
              <dd className="text-slate-800">{user.notifications ? 'acceptées' : 'non acceptées'}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="shrink-0 text-slate-500">Tutoriel</dt>
              <dd className="text-slate-800">{user.tutorialDone ? 'terminé' : 'pas terminé'}</dd>
            </div>
          </dl>
        </div>
        <div className="text-right">
          <p className="text-3xl font-semibold tabular-nums text-slate-900">{numberFormat.format(user.score)}</p>
          <p className="text-xs text-slate-500">pts · {plural(counts.badges, 'badge', 'badges')}</p>
        </div>
      </div>
    </Card>
  );
}

// Fil : les titres rangés à la suite (souvent des dizaines pendant une visite) forment un groupe,
// tant qu'il n'y a pas 30 minutes d'écart.
const TITLE_GROUP_GAP_MS = 30 * 60 * 1000;
type Row =
  | { kind: 'item'; item: Item; repeat?: { count: number; firstAt: string } }
  | { kind: 'titles'; items: Extract<Item, { type: 'title' }>[] };

function groupRows(items: Item[]): Row[] {
  const rows: Row[] = [];
  for (const item of items) {
    const last = rows.at(-1);
    const close = (a: string | null, b: string | null) =>
      a && b ? dayKey(a) === dayKey(b) && Math.abs(Date.parse(a) - Date.parse(b)) <= TITLE_GROUP_GAP_MS : a === b;
    if (item.type === 'title' && last?.kind === 'titles' && close(last.items.at(-1)!.at, item.at)) last.items.push(item);
    else if (item.type === 'title') rows.push({ kind: 'titles', items: [item] });
    // Même action du journal répétée à la suite (retraits en série) : une ligne « × n »
    else if (
      item.type === 'log' &&
      last?.kind === 'item' &&
      last.item.type === 'log' &&
      last.item.action === item.action &&
      close(last.repeat?.firstAt ?? last.item.at, item.at)
    )
      last.repeat = { count: (last.repeat?.count ?? 1) + 1, firstAt: item.at };
    else rows.push({ kind: 'item', item });
  }
  return rows;
}

const rowAt = (row: Row) => (row.kind === 'item' ? row.item.at : row.items[0].at);

function RowIcon({ children }: { children: React.ReactNode }) {
  return <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">{children}</div>;
}

function TitleLine({ item }: { item: Extract<Item, { type: 'title' }> }) {
  const label = item.title ?? `${item.kind === 'movie' ? 'Film' : 'Série'} ${item.id}`;
  return (
    <li className="flex items-center gap-3">
      <Poster path={item.posterPath} label={label} />
      <div className="min-w-0">
        <p className="truncate text-sm text-slate-800">{label}</p>
        <p className="text-xs text-slate-500">
          {item.kind === 'series' ? 'Série · ' : ''}
          {LIST_ORDER.filter((l) => item.lists.includes(l)).map((l) => LIST_LABELS[l]).join(' + ')}
          {item.at && ` · ${timeOf(item.at)}`}
        </p>
      </div>
    </li>
  );
}

const TITLES_SHOWN = 6;
const SCREENS_SHOWN = 5;

function TitlesRow({ items }: { items: Extract<Item, { type: 'title' }>[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, TITLES_SHOWN);
  return (
    <div className="flex gap-3">
      <RowIcon><MovieIcon sx={{ fontSize: 16 }} /></RowIcon>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-slate-800">
          {items.length === 1 ? 'A rangé un titre' : `A rangé ${items.length} titres`}
          {items[0].at && <span className="text-slate-400"> · {items.length > 1 ? `${timeOf(items.at(-1)!.at!)} – ` : ''}{timeOf(items[0].at)}</span>}
        </p>
        <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {shown.map((item) => (
            <TitleLine key={`${item.kind}#${item.id}#${item.at}`} item={item} />
          ))}
        </ul>
        {items.length > TITLES_SHOWN && (
          <button type="button" className="mt-2 text-xs font-medium text-blue-700 hover:underline" onClick={() => setOpen(!open)}>
            {open ? 'Réduire' : `Voir les ${items.length - TITLES_SHOWN} autres`}
          </button>
        )}
      </div>
    </div>
  );
}

function VisitRow({ item }: { item: Extract<Item, { type: 'visit' }> }) {
  const [open, setOpen] = useState(false);
  const screens = item.screens.map(screenLabel);
  const shown = open ? screens : screens.slice(0, SCREENS_SHOWN);
  return (
    <div className="flex gap-3">
      <RowIcon><PhoneAndroidIcon sx={{ fontSize: 16 }} /></RowIcon>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-slate-800">
          Visite de {duration(item.durationSec)}
          <span className="text-slate-400">
            {' '}· {timeOf(item.at)}
            {item.platform && ` · ${item.platform} ${item.appVersion ?? ''}`}
          </span>
        </p>
        {screens.length > 0 && (
          <p className="mt-0.5 text-xs text-slate-500">
            {shown.join(' → ')}
            {screens.length > SCREENS_SHOWN && (
              <button type="button" className="ml-1 font-medium text-blue-700 hover:underline" onClick={() => setOpen(!open)}>
                {open ? 'réduire' : `… voir les ${screens.length} écrans`}
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

function ItemRow({ item, repeat }: { item: Item; repeat?: { count: number; firstAt: string } }) {
  switch (item.type) {
    case 'visit':
      return <VisitRow item={item} />;
    case 'swipe': {
      const parts = [`${item.viewed} films vus`, `${item.liked} aimés`, `${item.toSee} à voir`, `${item.ignored} passés`];
      return (
        <div className="flex gap-3">
          <RowIcon><StyleIcon sx={{ fontSize: 16 }} /></RowIcon>
          <div>
            <p className="text-sm text-slate-800">
              Swipeur{item.durationSec ? ` pendant ${duration(item.durationSec)}` : ''}
              <span className="text-slate-400"> · {timeOf(item.at)}</span>
            </p>
            <p className="text-xs text-slate-500">{parts.join(' · ')}</p>
          </div>
        </div>
      );
    }
    case 'suggestion': {
      const label = item.title ?? `${item.kind === 'movie' ? 'Film' : 'Série'} ${item.id}`;
      return (
        <div className="flex gap-3">
          <RowIcon>{item.direction === 'sent' ? <SendIcon sx={{ fontSize: 14 }} /> : <CallReceivedIcon sx={{ fontSize: 16 }} />}</RowIcon>
          <Poster path={item.posterPath} label={label} />
          <p className="text-sm text-slate-800">
            {item.direction === 'sent' ? (
              <>A conseillé <strong className="font-medium">{label}</strong> à <PersonLink person={item.person} /></>
            ) : (
              <><PersonLink person={item.person} /> lui a conseillé <strong className="font-medium">{label}</strong></>
            )}
            <span className="text-slate-400"> · {timeOf(item.at)}</span>
          </p>
        </div>
      );
    }
    case 'badge':
      return (
        <div className="flex gap-3">
          <RowIcon><EmojiEventsIcon sx={{ fontSize: 16 }} /></RowIcon>
          <p className="text-sm text-slate-800">
            Badge obtenu : <strong className="font-medium">{item.title ?? 'sans titre'}</strong>
            <span className="text-slate-400"> · {item.total} titres · {timeOf(item.at)}</span>
          </p>
        </div>
      );
    case 'log':
      return (
        <div className="flex gap-3">
          <RowIcon><HistoryIcon sx={{ fontSize: 16 }} /></RowIcon>
          <p className="text-sm text-slate-800">
            {actionLabel(item.action)}
            {repeat && <span className="font-medium"> × {repeat.count}</span>}
            <span className="text-slate-400">
              {' '}· {repeat && timeOf(repeat.firstAt) !== timeOf(item.at) ? `${timeOf(repeat.firstAt)} – ` : ''}
              {timeOf(item.at)}
            </span>
          </p>
        </div>
      );
    case 'title':
      return <TitlesRow items={[item]} />;
  }
}

function Timeline({ items }: { items: Item[] }) {
  if (items.length === 0) return <p className="text-sm text-slate-500">Aucune activité.</p>;
  const rows = groupRows(items);
  const dayOf = (row: Row) => {
    const at = rowAt(row);
    return at ? dayKey(at) : null;
  };
  return (
    <ol className="space-y-4">
      {rows.map((row, index) => {
        const at = rowAt(row);
        // En-tête de jour au premier élément de chaque jour
        const heading = index === 0 || dayOf(rows[index - 1]) !== dayOf(row);
        return (
          <li key={index}>
            {heading && (
              <h3 className="mb-3 border-b border-slate-100 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {at ? dayHeading(at) : 'Sans date (anciens titres)'}
              </h3>
            )}
            {row.kind === 'titles' ? <TitlesRow items={row.items} /> : <ItemRow item={row.item} repeat={row.repeat} />}
          </li>
        );
      })}
    </ol>
  );
}

async function fetchActivity(userId: string, env: string, before?: string) {
  const query = before ? `?before=${encodeURIComponent(before)}` : '';
  const res = await fetch(getApiUrl(`/admin/users/${encodeURIComponent(userId)}/activity${query}`, env as 'prod' | 'dev'), {
    cache: 'no-store',
  });
  const body = await res.json().catch(() => null);
  if (res.status === 404) throw new Error('introuvable dans cet environnement');
  if (!res.ok) throw new Error(body?.error ?? body?.message ?? `HTTP ${res.status}`);
  return body as UserActivityData;
}

export default function UserActivity({ userId }: { userId: string }) {
  const { apiEnv } = useApiEnv();
  // Réponse rangée avec sa clé (environnement + personne) : pas de setState dans l'effet.
  const key = `${apiEnv}:${userId}`;
  const [result, setResult] = useState<{ key: string; data?: UserActivityData; error?: string } | null>(null);
  const [more, setMore] = useState<{ key: string; items: Item[]; nextBefore: string | null; loading: boolean }>({
    key: '',
    items: [],
    nextBefore: null,
    loading: false,
  });

  useEffect(() => {
    let cancelled = false;
    fetchActivity(userId, apiEnv)
      .then((data) => !cancelled && setResult({ key: `${apiEnv}:${userId}`, data }))
      .catch((err) => !cancelled && setResult({ key: `${apiEnv}:${userId}`, error: err instanceof Error ? err.message : String(err) }));
    return () => {
      cancelled = true;
    };
  }, [apiEnv, userId]);

  const current = result?.key === key ? result : null;
  const data = current?.data ?? null;

  if (current?.error) {
    return (
      <div className="w-full max-w-5xl">
        <Card>
          <p className="text-sm text-slate-800">
            Impossible de charger cette personne ({apiEnv === 'prod' ? 'prod' : 'staging'}) : {current.error}
          </p>
          <Link href="/" className="mt-2 inline-block text-sm font-medium text-blue-700 hover:underline">Retour à l’accueil</Link>
        </Card>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="w-full max-w-5xl space-y-4">
        <Skeleton variant="rounded" height={160} sx={{ bgcolor: 'rgba(255,255,255,0.12)' }} />
        <Skeleton variant="rounded" height={420} sx={{ bgcolor: 'rgba(255,255,255,0.12)' }} />
      </div>
    );
  }

  const nowMs = Date.parse(data.generatedAt);
  const extra = more.key === key ? more : { items: [], nextBefore: null, loading: false };
  const items = [...data.timeline.items, ...extra.items];
  const nextBefore = extra.items.length ? extra.nextBefore : data.timeline.nextBefore;
  const { counts } = data;
  const days = data.daily.map((d) => shortDay(d.date));
  const chartProps = { height: 200, margin: { top: 16, right: 16, bottom: 28, left: 36 } };
  const screensTotal = data.screens.reduce((sum, s) => sum + s.count, 0);

  const loadMore = () => {
    if (!nextBefore) return;
    setMore({ key, items: extra.items, nextBefore, loading: true });
    fetchActivity(userId, apiEnv, nextBefore)
      .then((page) => setMore({ key, items: [...extra.items, ...page.timeline.items], nextBefore: page.timeline.nextBefore, loading: false }))
      .catch(() => setMore({ key, items: extra.items, nextBefore, loading: false }));
  };

  return (
    <div className="w-full max-w-5xl space-y-4">
      <Link href="/" className="text-sm text-slate-300 hover:text-white">← Accueil</Link>
      <Header data={data} nowMs={nowMs} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Tile label="Visites · 7 jours" value={counts.visits7d} detail={`${numberFormat.format(counts.visits30d)} sur 30 jours`} />
        <Tile
          label="Films"
          value={counts.movies.seen}
          detail={`vus · ${plural(counts.movies.liked, 'aimé', 'aimés')} · ${counts.movies.toSee} à voir`}
        />
        <Tile
          label="Séries"
          value={counts.series.seen}
          detail={`vues · ${plural(counts.series.liked, 'aimée', 'aimées')} · ${counts.series.toSee} à voir`}
        />
        <Tile
          label="Conseils envoyés"
          value={counts.suggestionsSent}
          detail={`${plural(counts.suggestionsReceived, 'reçu', 'reçus')} · ${plural(counts.friends, 'ami', 'amis')} · ${plural(counts.swipeSessions, 'passage', 'passages')} au Swipeur`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card title="Visites par jour · 30 jours">
          <BarChart
            {...chartProps}
            xAxis={[{ scaleType: 'band', data: days, tickLabelStyle: { fontSize: 11 } }]}
            yAxis={[{ tickMinStep: 1, tickLabelStyle: { fontSize: 11 } }]}
            series={[{ data: data.daily.map((d) => d.visits), label: 'Visites', color: SERIES_1 }]}
            grid={{ horizontal: true }}
            borderRadius={2}
            slotProps={{ legend: { hidden: true } }}
          />
        </Card>
        <Card title="Titres rangés par jour · 30 jours">
          <BarChart
            {...chartProps}
            xAxis={[{ scaleType: 'band', data: days, tickLabelStyle: { fontSize: 11 } }]}
            yAxis={[{ tickMinStep: 1, tickLabelStyle: { fontSize: 11 } }]}
            series={[{ data: data.daily.map((d) => d.titles), label: 'Titres rangés', color: SERIES_1 }]}
            grid={{ horizontal: true }}
            borderRadius={2}
            slotProps={{ legend: { hidden: true } }}
          />
        </Card>
      </div>

      <UserToSee userId={userId} />

      <UserWeeklyMovie userId={userId} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card title="Fil d’activité" className="md:col-span-2">
          <Timeline items={items} />
          {nextBefore && (
            <div className="mt-4 flex justify-center">
              <Button variant="outlined" size="small" onClick={loadMore} disabled={extra.loading} sx={{ textTransform: 'none' }}>
                {extra.loading ? 'Chargement…' : 'Voir plus ancien'}
              </Button>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="Écrans les plus vus · 30 jours">
            {data.screens.length === 0 ? (
              <p className="text-sm text-slate-500">Aucune visite sur 30 jours.</p>
            ) : (
              <ul className="space-y-2">
                {data.screens.slice(0, 10).map((s) => (
                  <li key={s.screen} title={s.screen}>
                    <div className="flex justify-between text-sm text-slate-700">
                      <span>{screenLabel(s.screen)}</span>
                      <span className="tabular-nums">{numberFormat.format(s.count)}</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-slate-100">
                      <div className="h-2 rounded-full" style={{ width: `${(s.count / data.screens[0].count) * 100}%`, background: SERIES_1 }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {screensTotal > 0 && <p className="mt-3 text-xs text-slate-400">{plural(screensTotal, 'écran ouvert', 'écrans ouverts')} en tout.</p>}
          </Card>

          <Card title={`Amis · ${data.friends.length}`}>
            {data.friends.length === 0 ? (
              <p className="text-sm text-slate-500">Pas encore d’ami.</p>
            ) : (
              <ul className="space-y-2">
                {data.friends.map((friend) => (
                  <li key={friend.userId}>
                    <Link
                      href={`/users/${encodeURIComponent(friend.userId)}`}
                      className="flex items-center gap-2 rounded p-1 text-sm text-slate-800 hover:bg-slate-50"
                    >
                      <Avatar user={friend} size={28} />
                      <span className="truncate">{friend.name ?? (friend.guest ? 'Sans compte' : 'Sans nom')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
