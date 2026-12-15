'use client';

import { useState } from 'react';
import Link from 'next/link';
import Switch from '@mui/material/Switch';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useApiEnv } from '@/app/lib/api-env';

type PageMenuProps = {
  // Absent : page hors menu (page utilisateur), aucun lien en surbrillance.
  current?: 'home' | 'models' | 'logs' | 'sessions' | 'roulette-sessions' | 'regenerates';
};

// Accueil = chiffres d'activité ; les pages d'avant (v1) sont rangées dans « Outils ».
const HOME_LINK = { href: '/', label: 'Accueil', key: 'home' as const };
// Modèles de suggestion (2026-12-14) : à côté de l'accueil, hors des outils d'avant
const MODELS_LINK = { href: '/models', label: 'Modèles', key: 'models' as const };
const LINKS: Array<{ href: string; label: string; key: PageMenuProps['current'] }> = [
  { href: '/logs', label: 'Logs', key: 'logs' },
  { href: '/sessions', label: 'Sessions', key: 'sessions' },
  { href: '/roulette-sessions', label: 'Roulette Sessions', key: 'roulette-sessions' },
  { href: '/regenerates', label: 'Regenerates', key: 'regenerates' },
];

// Bascule PROD / DEV (DEV = staging), dans la barre sur grand écran et dans le menu sur téléphone
function EnvSwitch() {
  const { apiEnv, setApiEnv } = useApiEnv();
  const isProd = apiEnv === 'prod';

  const handleToggle = () => {
    setApiEnv(isProd ? 'dev' : 'prod');
  };

  return (
    <div className="rounded-full border border-slate-300 bg-white px-3 py-1 shadow-sm">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography
          sx={{
            fontSize: '0.75rem',
            fontWeight: isProd ? 700 : 500,
            color: isProd ? '#0f172a' : '#64748b',
          }}
        >
          PROD
        </Typography>
        <Switch checked={!isProd} onChange={handleToggle} color="default" />
        <Typography
          sx={{
            fontSize: '0.75rem',
            fontWeight: apiEnv === 'dev' ? 700 : 500,
            color: apiEnv === 'dev' ? '#0f172a' : '#64748b',
          }}
        >
          DEV
        </Typography>
      </Stack>
    </div>
  );
}

const ALL_LINKS = [HOME_LINK, MODELS_LINK, ...LINKS];

// Téléphone (2026-12-15) : barre avec la page en cours et un bouton hamburger ; le menu déplié
// reprend tous les liens et la bascule PROD / DEV. Grand écran : barre complète, inchangée.
function MobileMenu({ current }: PageMenuProps) {
  const [open, setOpen] = useState(false);
  const { apiEnv } = useApiEnv();
  const title = ALL_LINKS.find((link) => link.key === current)?.label ?? 'Menu';

  return (
    <div className="mb-4 w-full md:hidden">
      <div className="flex items-center justify-between gap-3">
        <span className="text-base font-semibold text-white">{title}</span>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
              apiEnv === 'prod' ? 'bg-white text-slate-900' : 'bg-amber-300 text-slate-900'
            }`}
          >
            {apiEnv === 'prod' ? 'PROD' : 'DEV'}
          </span>
          <button
            type="button"
            aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex h-10 w-10 items-center justify-center rounded-md bg-slate-200 text-slate-900"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              {open ? (
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              ) : (
                <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </div>
      </div>
      {open && (
        <nav className="mt-3 flex flex-col gap-1 rounded-xl bg-white p-2 shadow-lg">
          {ALL_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className={`rounded-md px-3 py-3 text-sm font-semibold ${
                link.key === current ? 'bg-slate-900 text-white' : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              {link.label}
            </Link>
          ))}
          <div className="mt-1 flex justify-center border-t border-slate-200 pt-3">
            <EnvSwitch />
          </div>
        </nav>
      )}
    </div>
  );
}

export default function PageMenu({ current }: PageMenuProps) {
  return (
    <>
      <MobileMenu current={current} />
      <div className="mb-6 hidden w-full max-w-5xl md:block">
        <div className="flex w-full items-center justify-between gap-3">
          <nav className="flex flex-wrap items-center justify-start gap-3">
            <Link
              href={HOME_LINK.href}
              className={
                current === 'home'
                  ? 'rounded-md bg-white px-3 py-2 text-sm font-semibold text-slate-900 transition'
                  : 'rounded-md bg-slate-200 px-3 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-300'
              }
            >
              {HOME_LINK.label}
            </Link>
            {[MODELS_LINK].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={
                  current === link.key
                    ? 'rounded-md bg-white px-3 py-2 text-sm font-semibold text-slate-900 transition'
                    : 'rounded-md bg-slate-200 px-3 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-300'
                }
              >
                {link.label}
              </Link>
            ))}
            <span className="ml-3 text-xs font-medium uppercase tracking-wide text-slate-300">Outils</span>
            {LINKS.map((link) => {
              const isActive = link.key === current;
              const classes = isActive
                ? 'rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white transition'
                : 'rounded-md bg-slate-200 px-3 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-300';
  
              return (
                <Link key={link.href} href={link.href} className={classes}>
                  {link.label}
                </Link>
              );
            })}
          </nav>
  
          <EnvSwitch />
        </div>
      </div>
    </>
  );
}
