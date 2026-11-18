import { create } from 'zustand';

export const useAppStore = create((set) => ({
  // Auth — a sessão vive apenas no cookie HttpOnly; nenhum token fica no JS/localStorage.
  user: (() => {
    try {
      const u = localStorage.getItem('user_profile');
      return u ? JSON.parse(u) : null;
    } catch {
      return null;
    }
  })(),
  setUser: (val) => {
    try {
      if (val) localStorage.setItem('user_profile', JSON.stringify(val));
      else localStorage.removeItem('user_profile');
    } catch {
      // ignore
    }
    set({ user: val });
  },
  checkingAuth: true,
  setCheckingAuth: (val) => set({ checkingAuth: val }),

  // Activation & Plan
  planLimits: null,
  setPlanLimits: (val) => set({ planLimits: val }),
  keyType: localStorage.getItem('keyType') || null,
  setKeyType: (val) => set({ keyType: val }),
  genUsedToday: 0,
  setGenUsedToday: (val) => set({ genUsedToday: val }),
  genLimit: null,
  setGenLimit: (val) => set({ genLimit: val }),
  genExpiresAt: localStorage.getItem('genExpiresAt') || null,
  setGenExpiresAt: (val) => set({ genExpiresAt: val }),
  activatedKey: null, // Apenas em memória; nunca persistir a chave completa no navegador.
  setActivatedKey: (val) => set({ activatedKey: val }),
  showActivation: false,
  setShowActivation: (val) => set({ showActivation: val }),

  // Settings & Theme
  dark: (() => {
    try {
      const saved = localStorage.getItem('theme_preference');
      if (saved) return saved;
      if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch {
      // fallback
    }
    return 'light';
  })(),
  setDark: (val) => {
    try {
      localStorage.setItem('theme_preference', val);
    } catch {
      // ignore storage errors
    }
    set({ dark: val });
  },
  
  // App Navigation & Modals
  activeTab: 'cards',
  setActiveTab: (val) => set({ activeTab: val }),
  showArchive: false,
  setShowArchive: (val) => set({ showArchive: val }),
  showConta: false,
  setShowConta: (val) => set({ showConta: val }),
  showManualCreate: false,
  setShowManualCreate: (val) => set({ showManualCreate: val }),
  editingCard: null,
  setEditingCard: (val) => set({ editingCard: val }),
  showAdmin: false,
  setShowAdmin: (val) => set({ showAdmin: val }),

  // Sync State
  syncStatus: 'synced', // 'synced' | 'syncing' | 'error' | 'offline'
  setSyncStatus: (val) => set({ syncStatus: val }),
  lastSyncAt: null,
  setLastSyncAt: (val) => set({ lastSyncAt: val }),
  initialSyncDone: false,
  setInitialSyncDone: (val) => set({ initialSyncDone: val }),

  // Stats & Progress
  streak: { count: 0, lastDate: null },
  setStreak: (val) => set({ streak: val }),
  dailyGoal: 20,
  setDailyGoal: (val) => set({ dailyGoal: val }),
  lastFails: [],
  setLastFails: (val) => set({ lastFails: val }),
  statsActivityByDay: null,
  setStatsActivityByDay: (val) => set({ statsActivityByDay: val }),
  statsLastGoalEdit: null,
  setStatsLastGoalEdit: (val) => set({ statsLastGoalEdit: val }),
  revisoes: [],
  setRevisoes: (val) => set({ revisoes: val }),

  // Dados legados mantidos para persistência íntegra no sync
  caderno: [],
  setCaderno: (val) => set({ caderno: val }),

  // Analytics, Dev & Telemetry
  featureFlags: {},
  setFeatureFlags: (val) => set({ featureFlags: val }),
  analyticsConsent: 'unknown',
  setAnalyticsConsent: (val) => set({ analyticsConsent: val }),
  aiEstimate: null,
  setAiEstimate: (val) => set({ aiEstimate: val }),
  aiOpsSummary: null,
  setAiOpsSummary: (val) => set({ aiOpsSummary: val }),
  devLogs: null,
  setDevLogs: (val) => set({ devLogs: val }),
}));
