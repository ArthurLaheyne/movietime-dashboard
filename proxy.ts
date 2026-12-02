// Accès au dashboard : connexion Google réservée à une liste d'adresses (auth.ts).
// Remplace le Basic Auth (DASHBOARD_USER / DASHBOARD_PASSWORD), mal retenu par les
// navigateurs de téléphone. Le proxy admin (app/api/admin-proxy) est couvert aussi.
export { auth as proxy } from '@/auth';

export const config = {
  // Tout sauf les fichiers statiques et les routes de connexion elles-mêmes
  matcher: ['/((?!api/auth|_next/static|_next/image|favicon.ico).*)'],
};
