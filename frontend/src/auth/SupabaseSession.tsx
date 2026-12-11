import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabaseClient } from "../lib/supabaseClient";

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  configured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string) => Promise<void>;
  sendMagicLink: (email: string) => Promise<void>;
  signInWithGithub: () => Promise<void>;
  signOut: () => Promise<void>;
};
const SupabaseAuthContext = createContext<AuthContextValue | null>(null);

export function SupabaseSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    if (!supabaseClient) return;
    let alive = true;
    void supabaseClient.auth.getSession().then(({ data, error }) => {
      if (error) console.error("Could not restore Supabase session.", error);
      if (alive) setSession(data.session);
    });
    const { data } = supabaseClient.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, []);

  const requireClient = useCallback(() => {
    if (!supabaseClient) throw new Error("Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable Supabase authentication.");
    return supabaseClient;
  }, []);
  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await requireClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, [requireClient]);
  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    const consentAt = new Date().toISOString();
    const localPart = email.trim().split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 30) || "user";
    const username = `${localPart}-${crypto.randomUUID().slice(0, 8)}`;
    const { error } = await requireClient().auth.signUp({
      email: email.trim(), password,
      options: {
        data: { full_name: fullName.trim(), name: fullName.trim() || username, username, consent_at: consentAt, privacy_version: "2026-09-30" },
        emailRedirectTo: window.location.href
      }
    });
    if (error) throw error;
  }, [requireClient]);
  const sendMagicLink = useCallback(async (email: string) => {
    const { error } = await requireClient().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.href, shouldCreateUser: false }
    });
    if (error) throw error;
  }, [requireClient]);
  const signInWithGithub = useCallback(async () => {
    sessionStorage.setItem("0x8acure-oauth-consent-at", new Date().toISOString());
    const { error } = await requireClient().auth.signInWithOAuth({ provider: "github", options: { redirectTo: window.location.href } });
    if (error) throw error;
  }, [requireClient]);
  const signOut = useCallback(async () => {
    const { error } = await requireClient().auth.signOut();
    if (error) throw error;
  }, [requireClient]);
  const value = useMemo(() => ({
    session, user: session?.user || null, configured: Boolean(supabaseClient),
    signIn, signUp, sendMagicLink, signInWithGithub, signOut
  }), [session, signIn, signUp, sendMagicLink, signInWithGithub, signOut]);
  return <SupabaseAuthContext.Provider value={value}>{children}</SupabaseAuthContext.Provider>;
}

export function useSupabaseSession() {
  const value = useContext(SupabaseAuthContext);
  if (!value) throw new Error("useSupabaseSession must be used inside SupabaseSessionProvider.");
  return value;
}

export function SupabaseAuthControls() {
  const auth = useSupabaseSession();
  const accountUrl = new URL("../", new URL(import.meta.env.BASE_URL, window.location.origin));
  accountUrl.searchParams.set("auth", auth.user ? "account" : "login");
  accountUrl.searchParams.set("next", window.location.pathname + window.location.search);
  return <div className="supabase-auth-control">
    <a className="ap-auth-trigger" href={accountUrl.href} aria-label={auth.user ? "Manage account" : "Sign in to 0x8Acure"}>
      {auth.user ? "Account" : "Sign in"}
    </a>
  </div>;
}
