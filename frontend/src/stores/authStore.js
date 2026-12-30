import { create } from 'zustand';

/**
 * Keeps the short-lived access token strictly in memory.
 * Persistent sessions rely on the HttpOnly refresh cookie managed by the API.
 */
export const useAuthStore = create((set) => ({
  user: null,
  accessToken: null,
  sessionId: null,
  status: 'initializing', // 'initializing' | 'authenticated' | 'unauthenticated'

  setSession({ user, accessToken, sessionId }) {
    set({
      user,
      accessToken,
      sessionId: sessionId || null,
      status: 'authenticated',
    });
  },

  setUser(user) {
    set((state) => ({
      user,
      status: user ? 'authenticated' : state.status,
    }));
  },

  setUnauthenticated() {
    set({
      user: null,
      accessToken: null,
      sessionId: null,
      status: 'unauthenticated',
    });
  },

  clearSession() {
    set({
      user: null,
      accessToken: null,
      sessionId: null,
      status: 'unauthenticated',
    });
  },
}));
