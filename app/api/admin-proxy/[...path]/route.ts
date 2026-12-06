import { NextRequest, NextResponse } from 'next/server';

// Proxy côté serveur vers les routes protégées de l'API : la clé admin reste
// sur Vercel et n'arrive jamais dans le navigateur.

export const dynamic = 'force-dynamic';
// Le premier aperçu « Suggestions » d'un compte peut prendre ~20 s côté API (détails TMDB pas
// encore en cache) : sans cette ligne, Vercel coupait avant et renvoyait une 504.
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
// Écritures : seulement la page « Suggestions » (aperçus calculés, mise en service d'un réglage).
const WRITABLE_PATHS: Record<'POST' | 'PUT', RegExp> = {
  POST: /^admin\/suggestions\/preview$/,
  PUT: /^admin\/suggestions\/settings\/(toSee|toRank)$/,
};

async function forward(request: NextRequest, path: string, method: 'GET' | 'POST' | 'PUT') {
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
    headers: {
      'x-admin-key': adminKey,
      ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(method === 'GET' ? {} : { body: await request.text() }),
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
  return forward(request, path, 'GET');
}

export async function POST(request: NextRequest, context: RouteContext) {
  const path = await pathOf(context);
  if (!WRITABLE_PATHS.POST.test(path)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return forward(request, path, 'POST');
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const path = await pathOf(context);
  if (!WRITABLE_PATHS.PUT.test(path)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return forward(request, path, 'PUT');
}
