import { useCallback, useEffect, useSyncExternalStore } from "react";
import { authSnapshot, clearToken, ensureAuthLoaded, startLogin, subscribeAuth, type AuthState, type AuthUser } from "./authService";

const SERVER_STATE: AuthState = { user: null, loading: false, banned: false };

export interface AuthView {
  user: AuthUser | null;
  loading: boolean;
  banned: boolean;
  /** Full-page redirect to Discord; comes back to `returnPath` (default: the current path and query). */
  login: (returnPath?: string) => void;
  logout: () => void;
}

/** The Discord login, shared by every component (one /auth/me per page load). Port of Greenhouse's useAuth. */
export const useAuth = (): AuthView => {
  const state = useSyncExternalStore(subscribeAuth, authSnapshot, () => SERVER_STATE);
  useEffect(() => ensureAuthLoaded(), []);
  const login = useCallback((returnPath?: string) => {
    startLogin(returnPath ?? `${window.location.pathname}${window.location.search}`);
  }, []);
  const logout = useCallback(() => clearToken(), []);
  return { user: state.user, loading: state.loading, banned: state.banned, login, logout };
};
