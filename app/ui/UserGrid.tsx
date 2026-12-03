'use client';

// Grille de tous les utilisateurs (avec ou sans compte) de l'accueil, avec leur avatar
// dessiné comme dans l'app (movietime-mobile/components/Avatar.js + avatarColors.js).

import { useState } from 'react';
import Link from 'next/link';
import Paper from '@mui/material/Paper';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import PersonIcon from '@mui/icons-material/Person';
import Pagination from '@mui/material/Pagination';

export type StatsUser = {
  userId: string;
  name: string | null;
  email: string | null;
  guest: boolean;
  photoUrl: string | null;
  score: number;
  createdAt: string | null;
  lastSeenAt: string | null;
};

// Mêmes couleurs et même hachage que l'app : une personne a la même couleur partout.
const PALETTE = ['#C84B6B', '#4B8FC8', '#4BC88F', '#C8A64B', '#8F4BC8', '#C84BAF', '#4BC8C0', '#C86B4B'];
const NEUTRAL_AVATAR_COLOR = '#5A5E6E';

function hashString(str: string) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');

// Aussi utilisé par la page utilisateur (app/ui/UserActivity.tsx).
export function Avatar({ user, size = 48 }: { user: { name: string | null; photoUrl: string | null }; size?: number }) {
  // Photo posée sur les initiales : si elle ne charge pas, les initiales restent visibles.
  const [failed, setFailed] = useState(false);
  const background = user.name ? PALETTE[hashString(user.name) % PALETTE.length] : NEUTRAL_AVATAR_COLOR;
  return (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full text-white"
      style={{ width: size, height: size, background }}
      aria-hidden
    >
      {user.name ? (
        <span className="font-semibold" style={{ fontSize: size / 3 }}>{initialsOf(user.name)}</span>
      ) : (
        <PersonIcon sx={{ fontSize: size * 0.6 }} />
      )}
      {user.photoUrl && !failed && (
        // eslint-disable-next-line @next/next/no-img-element -- photos Google externes, pas d'optimisation Next
        <img
          src={user.photoUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

type Filter = 'all' | 'account' | 'guest';

// 4 lignes de 3 cartes sur grand écran : l'accueil reste court.
const PAGE_SIZE = 12;

// Année seulement si ce n'est pas l'année en cours.
const shortDate = (iso: string, nowMs: number) => {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(date);
};
const fullDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

function lastSeenLabel(iso: string | null, nowMs: number) {
  if (!iso) return 'pas vu depuis 60 j';
  const min = Math.floor((nowMs - Date.parse(iso)) / 60000);
  if (min < 1) return 'vu à l’instant';
  if (min < 60) return `vu il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `vu il y a ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'vu hier' : `vu il y a ${d} j`;
}

export default function UserGrid({ users, nowMs }: { users: StatsUser[]; nowMs: number }) {
  const [filter, setFilter] = useState<Filter>('all');
  const withAccount = users.filter((u) => !u.guest).length;
  const [page, setPage] = useState(1);
  const filtered = users.filter((u) => filter === 'all' || (filter === 'guest' ? u.guest : !u.guest));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const shown = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <Paper elevation={0} className="rounded-xl p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-800">
          Utilisateurs <span className="font-normal text-slate-500">· {users.length}</span>
        </h2>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={filter}
          onChange={(_e, value: Filter | null) => {
            if (!value) return;
            setFilter(value);
            setPage(1);
          }}
          aria-label="Filtrer les utilisateurs"
        >
          <ToggleButton value="all" sx={{ textTransform: 'none', px: 1.5 }}>Tous</ToggleButton>
          <ToggleButton value="account" sx={{ textTransform: 'none', px: 1.5 }}>Avec compte · {withAccount}</ToggleButton>
          <ToggleButton value="guest" sx={{ textTransform: 'none', px: 1.5 }}>
            Sans compte · {users.length - withAccount}
          </ToggleButton>
        </ToggleButtonGroup>
      </div>

      <ul className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((user) => (
          <li key={user.userId}>
            <Link
              href={`/users/${encodeURIComponent(user.userId)}`}
              className="flex items-center gap-3 rounded-lg border border-slate-100 p-3 transition hover:border-slate-300 hover:bg-slate-50"
            >
            <Avatar user={user} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-medium text-slate-800">
                  {user.name ?? (user.guest ? 'Sans compte' : 'Sans nom')}
                </p>
                {/* Étiquette seulement quand le nom ne le dit pas déjà */}
                {user.guest && user.name && (
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                    Sans compte
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-slate-500" title={user.email ?? user.userId}>{user.email ?? user.userId}</p>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                <span title={user.lastSeenAt ? fullDate(user.lastSeenAt) : undefined}>{lastSeenLabel(user.lastSeenAt, nowMs)}</span>
                {user.createdAt && <> · arrivé le {shortDate(user.createdAt, nowMs)}</>}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold tabular-nums text-slate-800">{user.score}</p>
              <p className="text-[10px] text-slate-400">pts</p>
            </div>
            </Link>
          </li>
        ))}
      </ul>

      {pageCount > 1 && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            {(currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + shown.length} sur {filtered.length}
          </p>
          <Pagination size="small" count={pageCount} page={currentPage} onChange={(_e, value) => setPage(value)} />
        </div>
      )}
    </Paper>
  );
}
