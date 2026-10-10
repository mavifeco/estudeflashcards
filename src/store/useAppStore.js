import { create } from 'zustand';

export const useAppStore = create((set) => ({
  // Auth
  authToken: localStorage.getItem('authToken'),
  setAuthToken: (val) => set({ authToken: val }),
  user: null,
  setUser: (val) => set({ user: val }),

  // Activation & Plan
  keyType: localStorage.getItem('keyType') || null,
  setKeyType: (val) => set({ keyType: val }),
  genUsedToday: 0,
  setGenUsedToday: (val) => set({ genUsedToday: val }),
  genLimit: null,
  setGenLimit: (val) => set({ genLimit: val }),
  genExpiresAt: localStorage.getItem('genExpiresAt') || null,
  setGenExpiresAt: (val) => set({ genExpiresAt: val }),
  activatedKey: localStorage.getItem('activatedKey') || null,
  setActivatedKey: (val) => set({ activatedKey: val }),
  showActivation: false,
  setShowActivation: (val) => set({ showActivation: val }),

  // Settings & Theme
  dark: 'light',
  setDark: (val) => set({ dark: val }),
  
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

  // Caderno
  caderno: [],
  setCaderno: (val) => set({ caderno: val }),
  cadernoSaveModal: null,
  setCadernoSaveModal: (val) => set({ cadernoSaveModal: val }),
  cadernoDedupModal: null,
  setCadernoDedupModal: (val) => set({ cadernoDedupModal: val }),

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
