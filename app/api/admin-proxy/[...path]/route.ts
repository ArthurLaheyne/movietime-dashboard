import { NextRequest, NextResponse } from 'next/server';

// Proxy côté serveur vers les routes protégées de l'API : la clé admin reste
// sur Vercel et n'arrive jamais dans le navigateur.

export const dynamic = 'force-dynamic';
// La liste « À voir » d'une personne (page utilisateur) lit jusqu'à 300 fiches TMDB : quelques
// secondes si elles ne sont pas en cache ; sans cette ligne, Vercel coupe à 10 s (504).
export const maxDuration = 60;

// Domaines de l'API, pas les URL execute-api : ils suivent l'API quand elle change de
// région ou de compte AWS (S25), sans redéploiement du dashboard.
const API_BASE_URLS = {
  prod: 'https://api.cornbox.eu',
  dev: 'https://api-staging.cornbox.eu',
} as const;

const ADMIN_API_KEYS = {
  prod: process.env.ADMIN_API_KEY_PROD,
  dev: process.env.ADMIN_API_KEY_STAGING,
} as const;

// Uniquement les lectures dont le dashboard a besoin : pas de proxy ouvert.
const ALLOWED_PATH = /^(admin\/.+|logs|events\/.+)$/;
// Seules écritures (page utilisateur) : le recalcul de la liste « À voir » du jour d'une personne,
// et l'envoi tout de suite du « film de la semaine » à une personne.
const WRITABLE_PATH = /^admin\/users\/[^/]+\/(to-see\/compute|weekly-movie\/send)$/;

async function forward(request: NextRequest, path: string, method: 'GET' | 'POST' = 'GET') {
  const env = request.nextUrl.searchParams.get('apiEnv') === 'dev' ? 'dev' : 'prod';
  const adminKey = ADMIN_API_KEYS[env];
  if (!adminKey) {
    return NextResponse.json({ error: `Clé admin ${env} non configurée` }, { status: 500 });
  }

  const query = new URLSearchParams(request.nextUrl.searchParams);
  query.delete('apiEnv');
  const queryString = query.toString();
  const upstreamUrl = `${API_BASE_URLS[env]}/${path}${queryString ? `?${queryString}` : ''}`;

  const upstream = await fetch(upstreamUrl, {
    method,
    headers: { 'x-admin-key': adminKey },
    cache: 'no-store',
  });
  return new NextResponse(await upstream.text(), {
    status: upstream.status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type RouteContext = { params: Promise<{ path: string[] }> };
const pathOf = async ({ params }: RouteContext) => (await params).path.map(encodeURIComponent).join('/');

export async function GET(request: NextRequest, context: RouteContext) {
  const path = await pathOf(context);
  if (!ALLOWED_PATH.test(path)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return forward(request, path);
}

export async function POST(request: NextRequest, context: RouteContext) {
  const path = await pathOf(context);
  if (!WRITABLE_PATH.test(path)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return forward(request, path, 'POST');
}
