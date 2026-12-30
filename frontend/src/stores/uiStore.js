import { create } from 'zustand';

const THEME_STORAGE_KEY = 'collabora-theme';

function readStoredTheme() {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (value === 'light' || value === 'dark' || value === 'system') {
      return value;
    }
  } catch {
    // ignore storage errors
  }
  return 'system';
}

export function applyThemeToDocument(theme) {
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const useDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', useDark);
}

const initialTheme = typeof window !== 'undefined' ? readStoredTheme() : 'system';
if (typeof window !== 'undefined') {
  applyThemeToDocument(initialTheme);
}

export const useUiStore = create((set) => ({
  theme: initialTheme,
  sidebarOpen: false,
  sidebarCollapsed: false,
  activeWorkspaceId: null,
  searchOpen: false,

  setTheme(theme) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
    applyThemeToDocument(theme);
    set({ theme });
  },

  setSidebarOpen(open) {
    set({ sidebarOpen: open });
  },

  toggleSidebarCollapsed() {
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed }));
  },

  setActiveWorkspaceId(workspaceId) {
    set({ activeWorkspaceId: workspaceId || null });
  },

  setSearchOpen(open) {
    set({ searchOpen: open });
  },
}));
