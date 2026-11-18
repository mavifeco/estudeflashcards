// src/hooks/useCloudSync.js
// Hidrata instantaneamente do IndexedDB (localDb), sincroniza incrementalmente com /api/sync
// e sinaliza `initialSyncDone` no Zustand store antes de liberar POSTs em usePersist.

import { useEffect } from "react";
import { applyServerDelta, mergeAppState } from "../utils/syncMerge.js";
import {
  getLocalMeta,
  getOutboxMutations,
  loadLocalState,
  saveLocalStateSnapshot,
  setLocalMeta,
} from "../utils/localDb.js";
import { useAppStore } from "../store/useAppStore.js";

function applyStateToReact(state, setters) {
  const {
    setCards,
    setArchived,
    setStreak,
    setDark,
    setDailyGoal,
    setLastFails,
    setStatsActivityByDay,
    setStatsLastGoalEdit,
    setRevisoes,
    setCaderno,
  } = setters;

  setCards(state.cards || []);
  setArchived(state.archived || []);
  setStreak(state.streak || { count: 0, lastDate: null });
  const savedDark = state.dark;
  const darkMode = savedDark === true ? "dark" : savedDark === false ? "light" : (savedDark || "light");
  setDark(darkMode);
  setDailyGoal(state.dailyGoal ?? 20);
  setLastFails(state.lastFails || []);
  setStatsActivityByDay(state.statsActivityByDay ?? null);
  setStatsLastGoalEdit(state.statsLastGoalEdit || null);
  setRevisoes(state.revisoes || []);
  setCaderno(state.caderno || []);
}

export function useCloudSync({
  user,
  dataRef,
  setCards,
  setArchived,
  setStreak,
  setDark,
  setDailyGoal,
  setLastFails,
  setStatsActivityByDay,
  setStatsLastGoalEdit,
  setRevisoes,
  setCaderno,
  setKeyType,
  setGenLimit,
  setPlanLimits,
  setGenUsedToday,
  setShowActivation,
  setGenExpiresAt,
  setFeatureFlags,
  setAiEstimate,
  setAiOpsSummary,
  canAccessBeta,
}) {
  // 1. Hidrata do IndexedDB local primeiro, depois sincroniza com a nuvem e libera `initialSyncDone`.
  useEffect(() => {
    if (!user) {
      useAppStore.getState().setInitialSyncDone(false);
      return;
    }

    let active = true;
    useAppStore.getState().setInitialSyncDone(false);

    const setters = {
      setCards,
      setArchived,
      setStreak,
      setDark,
      setDailyGoal,
      setLastFails,
      setStatsActivityByDay,
      setStatsLastGoalEdit,
      setRevisoes,
      setCaderno,
    };

    const loadData = async () => {
      try {
        // 1a. Hidratação imediata do cache IndexedDB (boot offline instantâneo)
        const localState = await loadLocalState();
        if (active && (localState.cards.length > 0 || localState.archived.length > 0 || localState._updatedAt)) {
          dataRef.current = { ...(dataRef.current || {}), ...localState };
          applyStateToReact(localState, setters);
        }

        // 1b. Busca incremental (?since=) se já existe cursor local, senão full sync
        let cloudData = null;
        const syncCursor = (await getLocalMeta("sync_cursor")) || localState._updatedAt || null;
        const hasLocalCards = localState.cards.length > 0 || localState.archived.length > 0;
        const syncUrl = syncCursor && hasLocalCards
          ? `/api/sync?since=${encodeURIComponent(syncCursor)}`
          : "/api/sync";

        try {
          const res = await fetch(syncUrl, {
            method: "GET",
            credentials: "include",
          });
          if (res.ok) {
            cloudData = await res.json();
          }
        } catch (e) {
          console.error("Erro ao buscar dados da nuvem", e);
        }

        if (active && cloudData) {
          const currentLocal = { ...localState, ...(dataRef.current || {}) };
          const merged = cloudData.version === 2 && cloudData.fullSync === false
            ? applyServerDelta(currentLocal, cloudData)
            : mergeAppState(currentLocal, cloudData);

          dataRef.current = merged;
          applyStateToReact(merged, setters);

          await saveLocalStateSnapshot(merged);
          const nextCursor = cloudData.updatedAt || cloudData._updatedAt || merged._updatedAt;
          if (nextCursor) {
            await setLocalMeta("sync_cursor", nextCursor);
          }

          // Se há dados locais que não vieram no full sync (ou pendências na outbox), sobe em seguida
          const pendingOutbox = await getOutboxMutations();
          if (pendingOutbox.length === 0 && cloudData.fullSync === true && localState.cards.length > 0) {
            const remoteIds = new Set([
              ...(cloudData.cards || []).map((c) => c.id),
              ...(cloudData.archived || []).map((c) => c.id),
              ...(cloudData.deletedCardIds || []),
            ]);
            const localOnly = localState.cards.filter((c) => c?.id && !remoteIds.has(c.id));
            if (localOnly.length > 0) {
              fetch("/api/sync", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mode: "delta", upserts: localOnly, deletedIds: [] }),
              }).catch(() => {});
            }
          }
        }

        // 1c. Busca status e limites da chave de ativação
        try {
          const keyRes = await fetch("/api/activate", {
            credentials: "include",
          });
          if (keyRes.ok && active) {
            const kd = await keyRes.json();
            setKeyType(kd.type);
            setGenLimit(kd.limit);
            if (kd.planLimits && setPlanLimits) {
              setPlanLimits(kd.planLimits);
            }
            setGenUsedToday(kd.usedToday ?? 0);

            const skipped = typeof localStorage !== "undefined" && Boolean(localStorage.getItem("activation_skipped"));
            if ((!kd.hasKey || kd.type === "free") && !skipped) {
              setShowActivation(true);
            }
            if (kd.expiresAt) {
              setGenExpiresAt(kd.expiresAt);
              try {
                localStorage.setItem("genExpiresAt", kd.expiresAt);
              } catch {
                // ignore
              }
            }
          }
        } catch {
          // silencia — app funciona offline
        }
      } catch (err) {
        console.error("[useCloudSync loadData]", err);
      } finally {
        if (active) {
          useAppStore.getState().setInitialSyncDone(true);
        }
      }
    };

    loadData();
    return () => { active = false; };
  }, [
    user,
    dataRef,
    setArchived,
    setCaderno,
    setCards,
    setDailyGoal,
    setDark,
    setGenExpiresAt,
    setGenLimit,
    setPlanLimits,
    setGenUsedToday,
    setKeyType,
    setLastFails,
    setRevisoes,
    setShowActivation,
    setStatsActivityByDay,
    setStatsLastGoalEdit,
    setStreak,
  ]);

  // 2. Feature Flags
  useEffect(() => {
    if (!user) return;

    const loadFlags = async () => {
      try {
        const res = await fetch("/api/flags", {
          credentials: "include",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data && typeof data.flags === "object") {
          setFeatureFlags(data.flags);
        }
      } catch {
        // fallback silencioso
      }
    };

    loadFlags();
  }, [user, setFeatureFlags]);

  // 3. Estimativa de tempo de IA
  useEffect(() => {
    if (!user) return;

    const loadAiEstimate = async () => {
      try {
        const res = await fetch("/api/metrics/estimate", {
          credentials: "include",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.endpoints) setAiEstimate(data);
      } catch {
        // fallback silencioso
      }
    };

    loadAiEstimate();
    const id = setInterval(loadAiEstimate, 60000);
    return () => clearInterval(id);
  }, [user, setAiEstimate]);

  // 4. Sumário operacional de IA (apenas quando canAccessBeta for verdadeiro)
  useEffect(() => {
    if (!user || !canAccessBeta) return;

    const loadAiOpsSummary = async () => {
      try {
        const res = await fetch("/api/metrics/summary?windowHours=24", {
          credentials: "include",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.providers) setAiOpsSummary(data);
      } catch {
        // fallback silencioso
      }
    };

    loadAiOpsSummary();
    const id = setInterval(loadAiOpsSummary, 60000);
    return () => clearInterval(id);
  }, [user, canAccessBeta, setAiOpsSummary]);
}
