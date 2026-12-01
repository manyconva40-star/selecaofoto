import { NextAuthOptions } from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';

export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export function hasDriveAccessScope(scope: unknown): boolean {
  if (typeof scope !== 'string') return false;
  const scopes = scope.split(/\s+/);
  return (
    scopes.includes(GOOGLE_DRIVE_SCOPE) ||
    scopes.includes('https://www.googleapis.com/auth/drive')
  );
}

async function refreshAccessToken(token: any) {
  try {
    const url = 'https://oauth2.googleapis.com/token';
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken,
      }),
    });

    const refreshedTokens = await response.json();

    if (!response.ok) {
      throw refreshedTokens;
    }

    const updatedScope = refreshedTokens.scope ?? token.scope;

    return {
      ...token,
      accessToken: refreshedTokens.access_token,
      accessTokenExpires: Date.now() + refreshedTokens.expires_in * 1000,
      refreshToken: refreshedTokens.refresh_token ?? token.refreshToken, // Usa o refresh token antigo como fallback
      scope: updatedScope,
      hasDriveScope:
        typeof updatedScope === 'string'
          ? hasDriveAccessScope(updatedScope)
          : token.hasDriveScope,
      error: undefined,
    };
  } catch (error) {
    console.error('Erro ao renovar o Google Access Token:', error);
    return {
      ...token,
      error: 'RefreshAccessTokenError',
    };
  }
}

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          scope: `openid email profile ${GOOGLE_DRIVE_SCOPE}`,
          access_type: 'offline',
          prompt: 'consent',
          include_granted_scopes: 'true',
          response_type: 'code',
        },
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account, user }) {
      // Login inicial
      if (account && user) {
        const scope = typeof account.scope === 'string' ? account.scope : '';
        return {
          accessToken: account.access_token,
          accessTokenExpires: account.expires_at ? account.expires_at * 1000 : Date.now() + 3600 * 1000,
          refreshToken: account.refresh_token,
          scope,
          hasDriveScope: hasDriveAccessScope(scope),
          user,
        };
      }

      // Se o token ainda não expirou, retorna-o diretamente
      if (Date.now() < (token.accessTokenExpires as number)) {
        return token;
      }

      // Se o token expirou, renova-o usando o refresh token
      return refreshAccessToken(token);
    },
    async session({ session, token }: any) {
      session.user = token.user;
      session.accessToken = token.accessToken;
      session.hasDriveScope = token.hasDriveScope;
      session.error = token.error;
      return session;
    },
  },
  session: {
    strategy: 'jwt',
  },
  pages: {
    signIn: '/login',
  },
  secret: process.env.NEXTAUTH_SECRET,
};
export default authOptions;
