'use client';

// Accueil du dashboard (2026-12-02) : chiffres clés, courbes sur 30 jours, appareils
// et dernières personnes, lus sur GET /admin/stats (calcul côté API, lecture seule).

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Paper from '@mui/material/Paper';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Skeleton from '@mui/material/Skeleton';
import { LineChart } from '@mui/x-charts/LineChart';
import { BarChart } from '@mui/x-charts/BarChart';
import { getApiUrl, useApiEnv } from '@/app/lib/api-env';
import UserGrid, { type StatsUser } from '@/app/ui/UserGrid';

// Palette de référence (surface claire des cartes) : une série = bleu ;
// avec compte / sans compte = bleu puis orange, toujours dans cet ordre.
// « Sans compte » = invité de l'app (ADR 0014) : pas d'email ni de connexion Google / Apple.
const SERIES_1 = '#257de0';
const SERIES_2 = '#f47230';

type Window = { current: number; previous: number };
type Windows = { day: Window; week: Window; month: Window };
type Person = { userId: string; name: string | null; email: string | null; guest: boolean; deleted?: boolean };
type Count = { label: string; count: number };

type AdminStats = {
  generatedAt: string;
  accounts: { total: number; members: number; guests: number };
  signups: Windows;
  guestSignups: Windows;
  active: Windows;
  ranked: Windows;
  daily: Array<{ date: string; active: number; signups: number; guestSignups: number; ranked: number }>;
  // Absent tant que l'API n'est pas à jour (ajouté le 2026-12-02).
  users?: StatsUser[];
  platforms: Count[];
  versions: Count[];
  recentSignups: Array<Person & { createdAt: string }>;
  recentActive: Array<Person & { lastSeenAt: string; platform: string; appVersion: string; sessions7d: number }>;
};

type Period = keyof Windows;
const PERIODS: Array<{ key: Period; label: string; previous: string }> = [
  { key: 'day', label: '24 h', previous: 'aux 24 h d’avant' },
  { key: 'week', label: '7 jours', previous: 'aux 7 jours d’avant' },
  { key: 'month', label: '30 jours', previous: 'aux 30 jours d’avant' },
];

const numberFormat = new Intl.NumberFormat('fr-FR');
const shortDay = (date: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

function relativeTime(iso: string, nowMs: number) {
  // Arrondi inférieur : « il y a 7 j » veut dire au moins 7 jours, comme les fenêtres des chiffres clés.
  const diffMin = Math.floor((nowMs - Date.parse(iso)) / 60000);
  if (diffMin < 1) return 'à l’instant';
  if (diffMin < 60) return `il y a ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `il y a ${diffH} h`;
  const diffD = Math.floor(diffH / 24);
  return diffD === 1 ? 'hier' : `il y a ${diffD} j`;
}

const fullDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

function personLabel(person: Person) {
  if (person.deleted) return { main: 'Utilisateur supprimé', sub: person.userId };
  if (person.name) return { main: person.name, sub: person.email ?? (person.guest ? 'Sans compte' : person.userId) };
  if (person.email) return { main: person.email, sub: null };
  return { main: person.guest ? 'Sans compte' : 'Sans nom', sub: person.userId };
}

// « +12 % » par rapport à la fenêtre précédente ; pas de pourcentage depuis zéro.
function Delta({ window, previousLabel }: { window: Window; previousLabel: string }) {
  const { current, previous } = window;
  let text: string;
  if (previous === 0) text = current === 0 ? 'stable' : `contre 0`;
  else {
    const pct = Math.round(((current - previous) / previous) * 100);
    text = pct === 0 ? 'stable' : `${pct > 0 ? '▲ +' : '▼ '}${pct} %`;
  }
  return (
    <p className="mt-1 text-xs text-slate-500">
      <span className="font-medium text-slate-700">{text}</span> par rapport {previousLabel} ({numberFormat.format(previous)})
    </p>
  );
}

function Card({ title, children, className = '' }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <Paper elevation={0} className={`rounded-xl p-5 ${className}`}>
      {title && <h2 className="mb-3 text-sm font-semibold text-slate-800">{title}</h2>}
      {children}
    </Paper>
  );
}

function Kpi({ label, value, children }: { label: string; value: number; children?: React.ReactNode }) {
  return (
    <Card>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-900">{numberFormat.format(value)}</p>
      {children}
    </Card>
  );
}

// Barres horizontales avec libellé et valeur écrits : lisibles sans couleur ni survol.
function BarList({ items, total }: { items: Count[]; total: number }) {
  if (items.length === 0) return <p className="text-sm text-slate-500">Aucune session sur 30 jours.</p>;
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.label} title={`${item.label} : ${item.count} personne(s)`}>
          <div className="flex justify-between text-sm text-slate-700">
            <span>{item.label}</span>
            <span className="tabular-nums">
              {item.count} <span className="text-slate-400">· {Math.round((item.count / total) * 100)} %</span>
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-slate-100">
            <div className="h-2 rounded-full" style={{ width: `${(item.count / total) * 100}%`, background: SERIES_1 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function PeopleTable({ head, rows }: { head: string[]; rows: Array<{ key: string; cells: React.ReactNode[] }> }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">Personne pour l’instant.</p>;
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-xs text-slate-500">
          {head.map((h) => (
            <th key={h} className="pb-2 font-medium">{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-b border-slate-100 last:border-0">
            {row.cells.map((cell, i) => (
              <td key={i} className="py-2 pr-3 align-top">{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Who({ person }: { person: Person }) {
  const { main, sub } = personLabel(person);
  const content = (
    <>
      <p className={`truncate ${person.deleted ? 'italic text-slate-400' : 'text-slate-800'}`}>{main}</p>
      {sub && <p className="truncate text-xs text-slate-400">{sub}</p>}
    </>
  );
  // Compte supprimé : plus de page à ouvrir.
  if (person.deleted) return <div className="min-w-0">{content}</div>;
  return (
    <Link href={`/users/${encodeURIComponent(person.userId)}`} className="block min-w-0 rounded hover:bg-slate-50">
      {content}
    </Link>
  );
}

export default function HomeStats() {
  const { apiEnv } = useApiEnv();
  // Réponse rangée avec son environnement : au changement prod / staging, l'ancienne ne
  // correspond plus et l'écran repasse en chargement sans setState dans l'effet.
  const [result, setResult] = useState<{ env: string; stats?: AdminStats; error?: string } | null>(null);
  const [period, setPeriod] = useState<Period>('week');

  useEffect(() => {
    let cancelled = false;
    fetch(getApiUrl('/admin/stats', apiEnv), { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error ?? body?.message ?? `HTTP ${res.status}`);
        return body as AdminStats;
      })
      .then((stats) => !cancelled && setResult({ env: apiEnv, stats }))
      .catch((err) => !cancelled && setResult({ env: apiEnv, error: err instanceof Error ? err.message : String(err) }));
    return () => {
      cancelled = true;
    };
  }, [apiEnv]);

  const current = result?.env === apiEnv ? result : null;
  const stats = current?.stats ?? null;
  const error = current?.error ?? null;

  if (error) {
    return (
      <div className="w-full max-w-5xl">
        <Card>
          <p className="text-sm text-slate-800">Impossible de charger les chiffres ({apiEnv === 'prod' ? 'prod' : 'staging'}) : {error}</p>
        </Card>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="grid w-full max-w-5xl grid-cols-2 gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="rounded" height={128} sx={{ bgcolor: 'rgba(255,255,255,0.12)' }} />
        ))}
        <Skeleton variant="rounded" height={280} className="col-span-2 md:col-span-4" sx={{ bgcolor: 'rgba(255,255,255,0.12)' }} />
      </div>
    );
  }

  const periodInfo = PERIODS.find((p) => p.key === period)!;
  const nowMs = Date.parse(stats.generatedAt);
  const days = stats.daily.map((d) => shortDay(d.date));
  const activeTotal = stats.platforms.reduce((sum, p) => sum + p.count, 0);
  const chartProps = { height: 220, margin: { top: 16, right: 16, bottom: 28, left: 36 } };

  return (
    <div className="w-full max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-white">Activité</h1>
        <Paper elevation={0} className="rounded-lg">
          <ToggleButtonGroup
            size="small"
            exclusive
            value={period}
            onChange={(_e, value: Period | null) => value && setPeriod(value)}
            aria-label="Période des chiffres clés"
          >
            {PERIODS.map((p) => (
              <ToggleButton key={p.key} value={p.key} sx={{ textTransform: 'none', px: 2 }}>
                {p.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Paper>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
        <Kpi label={`Personnes actives · ${periodInfo.label}`} value={stats.active[period].current}>
          <Delta window={stats.active[period]} previousLabel={periodInfo.previous} />
        </Kpi>
        <Kpi label={`Nouveaux utilisateurs · ${periodInfo.label}`} value={stats.signups[period].current}>
          <p className="mt-1 text-xs text-slate-500">dont {numberFormat.format(stats.guestSignups[period].current)} sans compte</p>
          <Delta window={stats.signups[period]} previousLabel={periodInfo.previous} />
        </Kpi>
        <Kpi label={`Titres rangés · ${periodInfo.label}`} value={stats.ranked[period].current}>
          <Delta window={stats.ranked[period]} previousLabel={periodInfo.previous} />
        </Kpi>
        <Kpi label="Utilisateurs au total" value={stats.accounts.total}>
          <p className="mt-1 text-xs text-slate-500">
            {numberFormat.format(stats.accounts.members)} avec compte · {numberFormat.format(stats.accounts.guests)} sans compte
          </p>
        </Kpi>
      </div>

      {stats.users && <UserGrid users={stats.users} nowMs={nowMs} />}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card title="Personnes actives par jour · 30 jours">
          <LineChart
            {...chartProps}
            xAxis={[{ scaleType: 'point', data: days, tickLabelStyle: { fontSize: 11 } }]}
            yAxis={[{ tickMinStep: 1, tickLabelStyle: { fontSize: 11 } }]}
            series={[{ data: stats.daily.map((d) => d.active), label: 'Personnes actives', color: SERIES_1, showMark: false, curve: 'linear' }]}
            grid={{ horizontal: true }}
            slotProps={{ legend: { hidden: true } }}
          />
        </Card>
        <Card title="Nouveaux utilisateurs par jour · 30 jours">
          <BarChart
            {...chartProps}
            xAxis={[{ scaleType: 'band', data: days, tickLabelStyle: { fontSize: 11 } }]}
            yAxis={[{ tickMinStep: 1, tickLabelStyle: { fontSize: 11 } }]}
            series={[
              { data: stats.daily.map((d) => d.signups - d.guestSignups), label: 'Avec compte', stack: 'signups', color: SERIES_1 },
              { data: stats.daily.map((d) => d.guestSignups), label: 'Sans compte', stack: 'signups', color: SERIES_2 },
            ]}
            grid={{ horizontal: true }}
            borderRadius={2}
            slotProps={{
              legend: { direction: 'row', position: { vertical: 'top', horizontal: 'right' }, itemMarkWidth: 10, itemMarkHeight: 10, labelStyle: { fontSize: 12 } },
            }}
          />
        </Card>
        <Card title="Titres rangés par jour · 30 jours">
          <BarChart
            {...chartProps}
            xAxis={[{ scaleType: 'band', data: days, tickLabelStyle: { fontSize: 11 } }]}
            yAxis={[{ tickMinStep: 1, tickLabelStyle: { fontSize: 11 } }]}
            series={[{ data: stats.daily.map((d) => d.ranked), label: 'Titres rangés', color: SERIES_1 }]}
            grid={{ horizontal: true }}
            borderRadius={2}
            slotProps={{ legend: { hidden: true } }}
          />
          <p className="mt-1 text-xs text-slate-400">Ajouts à « vu », « à voir » ou « aimé », films et séries.</p>
        </Card>
        <Card title="Appareils · personnes actives sur 30 jours">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Plateforme</h3>
              <BarList items={stats.platforms} total={activeTotal} />
            </div>
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Version de l’app</h3>
              <BarList items={stats.versions.slice(0, 6)} total={activeTotal} />
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card title="Derniers actifs">
          <PeopleTable
            head={['Qui', 'Vu', 'Appareil', 'Sessions 7 j']}
            rows={stats.recentActive.map((p) => ({
              key: p.userId,
              cells: [
                <Who key="who" person={p} />,
                <span key="seen" title={fullDate(p.lastSeenAt)} className="whitespace-nowrap text-slate-700">
                  {relativeTime(p.lastSeenAt, nowMs)}
                </span>,
                <span key="device" className="whitespace-nowrap text-slate-700">{p.platform} · {p.appVersion}</span>,
                <span key="count" className="tabular-nums text-slate-700">{p.sessions7d}</span>,
              ],
            }))}
          />
        </Card>
        <Card title="Derniers arrivés">
          <PeopleTable
            head={['Qui', 'Type', 'Arrivé']}
            rows={stats.recentSignups.map((p) => ({
              key: p.userId,
              cells: [
                <Who key="who" person={p} />,
                <span key="type" className="text-slate-700">{p.guest ? 'Sans compte' : 'Avec compte'}</span>,
                <span key="when" title={fullDate(p.createdAt)} className="whitespace-nowrap text-slate-700">
                  {relativeTime(p.createdAt, nowMs)}
                </span>,
              ],
            }))}
          />
        </Card>
      </div>

      <p className="text-right text-xs text-slate-400">
        {apiEnv === 'prod' ? 'Prod' : 'Staging'} · calculé {fullDate(stats.generatedAt)}
      </p>
    </div>
  );
}
