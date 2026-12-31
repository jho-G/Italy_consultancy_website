import { randomUUID } from "node:crypto";
import type { NextAuthOptions } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google, { type GoogleProfile } from "next-auth/providers/google";
import { defaultLocale } from "@/i18n/config";
import { getAuthEnv } from "@/lib/env";
import { findGoogleUser, getSessionVersion, loginWithGoogle, loginWithPassword, logLogout } from "./accounts";
import { clientIp } from "./ip";

export function isGoogleEnabled(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

/** Built per call, so a build without secrets still works. */
export function getAuthOptions(): NextAuthOptions {
  const env = getAuthEnv();
  return {
    secret: env.NEXTAUTH_SECRET,
    session: { strategy: "jwt", maxAge: 12 * 60 * 60 },
    pages: { signIn: `/${defaultLocale}/login`, error: `/${defaultLocale}/login` },
    providers: [
      Credentials({
        credentials: { email: {}, password: {} },
        async authorize(credentials, request) {
          if (!credentials?.email || !credentials.password || credentials.password.length > 200) return null;
          const id = await loginWithPassword(credentials.email, credentials.password, clientIp(request.headers ?? {}));
          return id ? { id } : null;
        },
      }),
      ...(isGoogleEnabled()
        ? [Google({ clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET! })]
        : []),
    ],
    callbacks: {
      async signIn({ account, profile }) {
        if (account?.provider !== "google") return true;
        const google = profile as GoogleProfile;
        const id = await loginWithGoogle({
          sub: account.providerAccountId, email: google.email, emailVerified: google.email_verified === true,
        });
        return id !== null;
      },
      // Runs with `account` only at login. The token holds ids, never permissions.
      async jwt({ token, account, user }) {
        if (!account) return token;
        const uid = account.provider === "google" ? await findGoogleUser(account.providerAccountId) : user.id;
        const sv = uid ? await getSessionVersion(uid) : null;
        if (!uid || sv === null) throw new Error("Account is not available");
        return { uid, sv, sid: randomUUID() };
      },
      session({ session, token }) {
        return { expires: session.expires, uid: token.uid, sv: token.sv, sid: token.sid };
      },
    },
    events: {
      async signOut({ token }) {
        if (token?.uid) await logLogout(token.uid);
      },
    },
  };
}
