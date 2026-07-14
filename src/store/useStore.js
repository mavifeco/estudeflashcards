// src/store/useStore.js
// Centralized state management with Zustand

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { SK, todayLocal, yesterdayLocal, mkId, calculateNextReview, buildQueue } from "../utils/appCore";

/**
 * Zustand store for application state
 * Uses persist middleware for localStorage persistence
 */
export const useStore = create(
  persist(
    (set) => ({
      // Authentication
      authToken: null,
      user: null,
      setAuth: (token, userData) => set({ authToken: token, user: userData }),
      clearAuth: () => set({ authToken: null, user: null }),

      // License/Activation
      keyType: null,
      genUsedToday: 0,
      genLimit: null,
      genExpiresAt: null,
      activatedKey: null,
      showActivation: false,
      setActivation: (type, limit, expiresAt, key) => set({
        keyType: type,
        genLimit: limit,
        genExpiresAt: expiresAt,
        activatedKey: key,
        showActivation: false,
      }),
      skipActivation: () => set({ keyType: "free", genLimit: 3, showActivation: false }),

      // Theme
      dark: "light",
      toggleDark: () => set((state) => {
        const next = state.dark === "light" ? "dark" : state.dark === "dark" ? "amoled" : "light";
        return { dark: next };
      }),

      // Cards
      cards: [],
      archived: [],
      addCards: (newCards) => set((state) => ({ cards: [...state.cards, ...newCards] })),
      updateCard: (updated) => set((state) => {
        const isNew = !state.cards.find((c) => c.id === updated.id);
        const newCards = isNew
          ? [...state.cards, updated]
          : state.cards.map((c) => (c.id === updated.id ? updated : c));
        return { cards: newCards };
      }),
      archiveCard: (id) => set((state) => {
        const card = state.cards.find((c) => c.id === id);
        if (!card) return {};
        return {
          cards: state.cards.filter((c) => c.id !== id),
          archived: [{ ...card, archivedAt: new Date().toISOString() }, ...state.archived],
        };
      }),
      restoreCard: (id) => set((state) => {
        const card = state.archived.find((c) => c.id === id);
        if (!card) return {};
        const { archivedAt: _, ...rest } = card;
        return {
          archived: state.archived.filter((c) => c.id !== id),
          cards: [...state.cards, rest],
        };
      }),
      deleteArchived: (id) => set((state) => ({
        archived: state.archived.filter((c) => c.id !== id),
      })),
      clearArchive: () => set({ archived: [] }),
      setCards: (cards) => set({ cards }),
      setArchived: (archived) => set({ archived }),

      // SRS Rating
      rateCard: (cardId, key) => set((state) => {
        const card = state.cards.find((c) => c.id === cardId);
        if (!card) return {};
        const srs = calculateNextReview(card, key);
        return {
          cards: state.cards.map((c) =>
            c.id === cardId ? { ...c, ...srs } : c
          ),
        };
      }),

      // Change materia/submateria
      changeMateria: (id, materia, submateria) => set((state) => ({
        cards: state.cards.map((c) =>
          c.id === id ? { ...c, materia, submateria } : c
        ),
      })),

      // Flag card
      toggleFlag: (cardId) => set((state) => ({
        cards: state.cards.map((c) =>
          c.id === cardId ? { ...c, flagged: !c.flagged } : c
        ),
      })),

      // Study session
      studyMateria: "Todas",
      studySub: "Todas",
      studyFilter: "todas",
      setStudyMateria: (materia) => set({ studyMateria: materia }),
      setStudySub: (sub) => set({ studySub: sub }),
      setStudyFilter: (filter) => set({ studyFilter: filter }),

      // Focus mode queue
      focusQueue: null,
      setFocusQueue: (queue) => set({ focusQueue: queue }),
      startStudySession: (pool) => set({ focusQueue: buildQueue(pool) }),

      // Stats
      streak: { count: 0, lastDate: null },
      dailyGoal: 20,
      statsActivityByDay: null,
      statsLastGoalEdit: null,
      setStreak: (streak) => set({ streak }),
      setDailyGoal: (goal) => set({ dailyGoal: goal }),
      incrementStreak: () => set((state) => {
        const t = todayLocal();
        const y = yesterdayLocal();
        let newStreak = { ...state.streak };

        if (newStreak.lastDate && newStreak.lastDate !== t && newStreak.lastDate !== y) {
          newStreak = { count: 0, lastDate: newStreak.lastDate };
        }

        const todayCount = state.cards.reduce(
          (s, c) => s + (c.reviewHistory?.filter((r) => r.date === t).length || 0),
          0
        );

        if (todayCount >= state.dailyGoal && newStreak.lastDate !== t) {
          newStreak = {
            count: newStreak.lastDate === y ? newStreak.count + 1 : 1,
            lastDate: t,
          };
        }

        return { streak: newStreak };
      }),

      // Cadernos (Lei Seca notebooks)
      caderno: [],
      setCaderno: (caderno) => set({ caderno }),
      addCadernoPage: (materia) => set((state) => {
        const existing = state.caderno.find((p) => p.materia === materia);
        if (existing) return {};
        return {
          caderno: [...state.caderno, { id: mkId(), materia, blocos: [], createdAt: new Date().toISOString() }],
        };
      }),

      // Revisoes (agenda)
      revisoes: [],
      setRevisoes: (revisoes) => set({ revisoes }),

      // UI State
      activeTab: "cards",
      setActiveTab: (tab) => set({ activeTab: tab }),
      showArchive: false,
      setShowArchive: (show) => set({ showArchive: show }),
      showConta: false,
      setShowConta: (show) => set({ showConta: show }),
      editingCard: null,
      setEditingCard: (card) => set({ editingCard: card }),
      showManualCreate: false,
      setShowManualCreate: (show) => set({ showManualCreate: show }),

      // Lei Seca tab state
      lsInput: "",
      lsRamo: "",
      lsResult: null,
      lsLoading: false,
      lsStatus: null,
      lsProgress: 0,
      lsProgressMsg: "",
      lsGenMateria: "",
      lsGenSub: "",
      lsGenLoading: false,
      lsGenStatus: null,
      setLsInput: (input) => set({ lsInput: input }),
      setLsRamo: (ramo) => set({ lsRamo: ramo }),
      setLsResult: (result) => set({ lsResult: result }),
      setLsLoading: (loading) => set({ lsLoading: loading }),
      setLsStatus: (status) => set({ lsStatus: status }),
      setLsProgress: (progress) => set({ lsProgress: progress }),
      setLsProgressMsg: (msg) => set({ lsProgressMsg: msg }),
      setLsGenMateria: (materia) => set({ lsGenMateria: materia }),
      setLsGenSub: (sub) => set({ lsGenSub: sub }),
      setLsGenLoading: (loading) => set({ lsGenLoading: loading }),
      setLsGenStatus: (status) => set({ lsGenStatus: status }),

      // Feature flags
      featureFlags: {},
      setFeatureFlags: (flags) => set({ featureFlags: flags }),

      // AI estimate
      aiEstimate: null,
      setAiEstimate: (estimate) => set({ aiEstimate: estimate }),

      // Analytics consent
      analyticsConsent: "unknown",
      setAnalyticsConsent: (consent) => set({ analyticsConsent: consent }),

      // Generation state
      input: "",
      genMateria: "",
      genSubmateria: "",
      loading: false,
      status: null,
      setInput: (input) => set({ input }),
      setGenMateria: (materia) => set({ genMateria: materia }),
      setGenSubmateria: (sub) => set({ genSubmateria: sub }),
      setLoading: (loading) => set({ loading }),
      setStatus: (status) => set({ status }),

      // Filter state
      filterMateria: "Todas",
      filterSub: "Todas",
      filterPerf: "todas",
      setFilterMateria: (materia) => set({ filterMateria: materia }),
      setFilterSub: (sub) => set({ filterSub: sub }),
      setFilterPerf: (perf) => set({ filterPerf: perf }),

      // Pagination
      cardPage: 0,
      setCardPage: (page) => set({ cardPage: page }),

      // Study count
      studyCount: 20,
      setStudyCount: (count) => set({ studyCount: count }),

      // Study performance filter
      studyPerf: "todas",
      setStudyPerf: (perf) => set({ studyPerf: perf }),

      // Caderno save modal
      cadernoSaveModal: null,
      setCadernoSaveModal: (modal) => set({ cadernoSaveModal: modal }),

      // Caderno dedup modal
      cadernoDedupModal: null,
      setCadernoDedupModal: (modal) => set({ cadernoDedupModal: modal }),

      // Dev logs
      devLogs: null,
      setDevLogs: (logs) => set({ devLogs: logs }),
    }),
    {
      name: SK,
      partialize: (state) => ({
        cards: state.cards,
        archived: state.archived,
        dark: state.dark,
        dailyGoal: state.dailyGoal,
        streak: state.streak,
        statsActivityByDay: state.statsActivityByDay,
        statsLastGoalEdit: state.statsLastGoalEdit,
        revisoes: state.revisoes,
        caderno: state.caderno,
        analyticsConsent: state.analyticsConsent,
        keyType: state.keyType,
        genExpiresAt: state.genExpiresAt,
        activatedKey: state.activatedKey,
      }),
    }
  )
);

// Selector hooks for common state slices
export const useCards = () => useStore((state) => state.cards);
export const useArchived = () => useStore((state) => state.archived);
export const useAuthToken = () => useStore((state) => state.authToken);
export const useUser = () => useStore((state) => state.user);
export const useDark = () => useStore((state) => state.dark);
export const useStreak = () => useStore((state) => state.streak);
export const useDailyGoal = () => useStore((state) => state.dailyGoal);
export const useCaderno = () => useStore((state) => state.caderno);
export const useRevisoes = () => useStore((state) => state.revisoes);
export const useFeatureFlags = () => useStore((state) => state.featureFlags);
export const useAiEstimate = () => useStore((state) => state.aiEstimate);
export const useAnalyticsConsent = () => useStore((state) => state.analyticsConsent);
export const useKeyType = () => useStore((state) => state.keyType);
export const useGenUsedToday = () => useStore((state) => state.genUsedToday);
export const useGenLimit = () => useStore((state) => state.genLimit);
export const useGenExpiresAt = () => useStore((state) => state.genExpiresAt);
export const useActivatedKey = () => useStore((state) => state.activatedKey);
export const useShowActivation = () => useStore((state) => state.showActivation);
export const useActiveTab = () => useStore((state) => state.activeTab);
export const useFocusQueue = () => useStore((state) => state.focusQueue);
export const useLsInput = () => useStore((state) => state.lsInput);
export const useLsRamo = () => useStore((state) => state.lsRamo);
export const useLsResult = () => useStore((state) => state.lsResult);
export const useLsLoading = () => useStore((state) => state.lsLoading);
export const useLsStatus = () => useStore((state) => state.lsStatus);
export const useLsGenLoading = () => useStore((state) => state.lsGenLoading);
export const useLsGenStatus = () => useStore((state) => state.lsGenStatus);
export const useInput = () => useStore((state) => state.input);
export const useGenMateria = () => useStore((state) => state.genMateria);
export const useGenSubmateria = () => useStore((state) => state.genSubmateria);
export const useLoading = () => useStore((state) => state.loading);
export const useStatus = () => useStore((state) => state.status);
export const useFilterMateria = () => useStore((state) => state.filterMateria);
export const useFilterSub = () => useStore((state) => state.filterSub);
export const useFilterPerf = () => useStore((state) => state.filterPerf);
export const useCardPage = () => useStore((state) => state.cardPage);
export const useShowArchive = () => useStore((state) => state.showArchive);
export const useShowConta = () => useStore((state) => state.showConta);
export const useEditingCard = () => useStore((state) => state.editingCard);
export const useShowManualCreate = () => useStore((state) => state.showManualCreate);
export const useStudyPerf = () => useStore((state) => state.studyPerf);
export const useCadernoSaveModal = () => useStore((state) => state.cadernoSaveModal);
export const useCadernoDedupModal = () => useStore((state) => state.cadernoDedupModal);
export const useDevLogs = () => useStore((state) => state.devLogs);

export default useStore;