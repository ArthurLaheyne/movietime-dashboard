import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';

// Connexion Google réservée aux adresses de DASHBOARD_ALLOWED_EMAILS (séparées par des
// virgules), à la place du mot de passe Basic Auth (2026-12-02). Liste vide ou absente :
// personne n'entre. Variables Vercel : AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET.
function allowedEmails() {
  return new Set(
    (process.env.DASHBOARD_ALLOWED_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  // Session dans un cookie chiffré, sans base : 30 jours, prolongée à chaque visite.
  session: { strategy: 'jwt', maxAge: 30 * 24 * 60 * 60 },
  callbacks: {
    // Refus à la connexion : une adresse Google non vérifiée ou hors liste n'obtient pas de session.
    signIn({ profile }) {
      const email = String(profile?.email ?? '').toLowerCase();
      return profile?.email_verified === true && allowedEmails().has(email);
    },
    // Appelé par le proxy sur chaque page : sans session, renvoi vers la connexion Google.
    authorized({ auth: session }) {
      const email = String(session?.user?.email ?? '').toLowerCase();
      return Boolean(email) && allowedEmails().has(email);
    },
  },
});
