// src/hooks/usePersist.js
// Persiste estado localmente no IndexedDB (localDb) e envia sincronização delta em fila única para /api/sync.
// Suporta `persist(overrides = {}, delta = null)` retrocompatível e aguarda `initialSyncDone === true` antes de subir à nuvem.

import { useCallback, useEffect, useRef } from "react";
import { useAppStore } from "../store/useAppStore.js";
import {
  enqueueOutboxMutation,
  getLastKnownLocalSnapshot,
  getOutboxMutations,
  removeOutboxMutations,
  saveLocalSettings,
  saveLocalStateSnapshot,
  setLocalMeta,
} from "../utils/localDb.js";

const MAX_RETRIES = 3;
const RETRY_DELAY_BASE = 1000;
const DEBOUNCE_MS = 800;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const getRetryDelay = (attempt) => RETRY_DELAY_BASE * Math.pow(2, attempt - 1);

function canSyncCloud() {
  const { user, checkingAuth, initialSyncDone } = useAppStore.getState();
  return Boolean(user && !checkingAuth && initialSyncDone);
}

function cardsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.front === b.front &&
    a.back === b.back &&
    (a.citation || "") === (b.citation || "") &&
    (a.materia || "Geral") === (b.materia || "Geral") &&
    (a.submateria || "") === (b.submateria || "") &&
    (a.cardType || "basic") === (b.cardType || "basic") &&
    Boolean(a.flagged) === Boolean(b.flagged) &&
    (a.repetitions || 0) === (b.repetitions || 0) &&
    (a.interval || 0) === (b.interval || 0) &&
    (a.easeFactor ?? 2.5) === (b.easeFactor ?? 2.5) &&
    (a.lapses || 0) === (b.lapses || 0) &&
    (a.nextReview || null) === (b.nextReview || null) &&
    (a.archivedAt || null) === (b.archivedAt || null) &&
    (a.updatedAt || null) === (b.updatedAt || null) &&
    JSON.stringify(a.tags || []) === JSON.stringify(b.tags || []) &&
    JSON.stringify(a.reviewHistory || []) === JSON.stringify(b.reviewHistory || [])
  );
}

function computeSnapshotDelta(prevSnapshot = {}, nextSnapshot = {}) {
  const prevMap = new Map();
  for (const c of Array.isArray(prevSnapshot.cards) ? prevSnapshot.cards : []) {
    if (c?.id) prevMap.set(c.id, { ...c, status: "active" });
  }
  for (const c of Array.isArray(prevSnapshot.archived) ? prevSnapshot.archived : []) {
    if (c?.id) prevMap.set(c.id, { ...c, status: "archived" });
  }

  const nextMap = new Map();
  for (const c of Array.isArray(nextSnapshot.cards) ? nextSnapshot.cards : []) {
    if (c?.id) nextMap.set(c.id, { ...c, status: "active" });
  }
  for (const c of Array.isArray(nextSnapshot.archived) ? nextSnapshot.archived : []) {
    if (c?.id) nextMap.set(c.id, { ...c, status: "archived" });
  }

  const upserts = [];
  const deletedIds = [];
  const nowIso = new Date().toISOString();

  for (const [id, nextCard] of nextMap.entries()) {
    const prevCard = prevMap.get(id);
    if (!prevCard || prevCard.status !== nextCard.status || !cardsEqual(prevCard, nextCard)) {
      upserts.push({
        ...nextCard,
        updatedAt: nextCard.updatedAt || nowIso,
      });
    }
  }

  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) {
      deletedIds.push(id);
    }
  }

  const settingsKeys = [
    "dailyGoal",
    "statsLastGoalEdit",
    "dark",
    "streak",
    "lastFails",
    "statsActivityByDay",
    "revisoes",
    "caderno",
    "statsResetAt",
  ];
  const settingsChanged = settingsKeys.some(
    (k) => JSON.stringify(prevSnapshot[k] ?? null) !== JSON.stringify(nextSnapshot[k] ?? null)
  );

  return {
    upserts,
    deletedIds,
    settingsChanged,
  };
}

function mergePendingDelta(acc, next) {
  if (!next) return acc;
  const upsertsMap = new Map(acc.upserts.map((c) => [c.id, c]));
  const deletedSet = new Set(acc.deletedIds);

  for (const c of Array.isArray(next.upserts) ? next.upserts : []) {
    if (!c?.id) continue;
    deletedSet.delete(c.id);
    upsertsMap.set(c.id, c);
  }
  for (const id of Array.isArray(next.deletedIds) ? next.deletedIds : []) {
    if (!id) continue;
    upsertsMap.delete(id);
    deletedSet.add(id);
  }

  const reviewLogsMap = new Map(acc.reviewLogs.map((l) => [l.id, l]));
  for (const l of Array.isArray(next.reviewLogs) ? next.reviewLogs : []) {
    if (l?.id) reviewLogsMap.set(l.id, l);
  }

  const undoSet = new Set([
    ...acc.undoReviewLogIds,
    ...(Array.isArray(next.undoReviewLogIds) ? next.undoReviewLogIds : []),
  ]);

  return {
    upserts: Array.from(upsertsMap.values()),
    deletedIds: Array.from(deletedSet),
    reviewLogs: Array.from(reviewLogsMap.values()),
    undoReviewLogIds: Array.from(undoSet),
    settingsChanged: Boolean(acc.settingsChanged || next.settingsChanged),
    statsResetAt: next.statsResetAt || acc.statsResetAt || null,
  };
}

function emptyDeltaAccumulator() {
  return {
    upserts: [],
    deletedIds: [],
    reviewLogs: [],
    undoReviewLogIds: [],
    settingsChanged: false,
    statsResetAt: null,
  };
}

async function postSyncWithRetry(payload, retryCount = 0) {
  try {
    const response = await fetch("/api/sync", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const error = new Error(errorData.error || `HTTP ${response.status}`);
      error.status = response.status;

      if (retryCount < MAX_RETRIES && response.status >= 500) {
        await sleep(getRetryDelay(retryCount + 1));
        return postSyncWithRetry(payload, retryCount + 1);
      }
      throw error;
    }

    return await response.json().catch(() => ({ success: true }));
  } catch (err) {
    if (retryCount < MAX_RETRIES && err?.status !== 401 && err?.status !== 403 && err?.status !== 400 && err?.status !== 413) {
      await sleep(getRetryDelay(retryCount + 1));
      return postSyncWithRetry(payload, retryCount + 1);
    }
    throw err;
  }
}

export default function usePersist(initialData) {
  const persistTimerRef = useRef(null);
  const dataRef = useRef(initialData);
  const lastCommittedRef = useRef(initialData || {});
  const pendingDeltaRef = useRef(emptyDeltaAccumulator());
  const flushPromiseRef = useRef(null);

  useEffect(() => {
    return () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    };
  }, []);

  const flushOutbox = useCallback(async () => {
    if (!canSyncCloud()) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      useAppStore.getState().setSyncStatus("offline");
      return;
    }

    if (flushPromiseRef.current) {
      return flushPromiseRef.current;
    }

    const run = async () => {
      const { setSyncStatus, setLastSyncAt } = useAppStore.getState();

      while (true) {
        const mutations = await getOutboxMutations();
        if (!mutations.length) break;

        let consolidated = emptyDeltaAccumulator();
        let settingsPayload = null;
        const seqs = [];

        for (const m of mutations) {
          seqs.push(m.seq);
          consolidated = mergePendingDelta(consolidated, m.payload);
          if (m.payload?.settings) {
            settingsPayload = m.payload.settings;
          }
        }

        const hasChanges =
          consolidated.upserts.length > 0 ||
          consolidated.deletedIds.length > 0 ||
          consolidated.reviewLogs.length > 0 ||
          consolidated.undoReviewLogIds.length > 0 ||
          consolidated.settingsChanged ||
          Boolean(consolidated.statsResetAt);

        if (!hasChanges) {
          await removeOutboxMutations(seqs);
          continue;
        }

        setSyncStatus("syncing");
        const snapshot = dataRef.current || {};
        const bodyPayload = {
          mode: "delta",
          upserts: consolidated.upserts,
          deletedIds: consolidated.deletedIds,
          reviewLogs: consolidated.reviewLogs,
          undoReviewLogIds: consolidated.undoReviewLogIds,
          ...(consolidated.settingsChanged || consolidated.statsResetAt
            ? {
                settings: settingsPayload || {
                  dailyGoal: snapshot.dailyGoal,
                  statsLastGoalEdit: snapshot.statsLastGoalEdit,
                  dark: snapshot.dark,
                  streak: snapshot.streak,
                  lastFails: snapshot.lastFails,
                  statsActivityByDay: snapshot.statsActivityByDay,
                  revisoes: snapshot.revisoes,
                  caderno: snapshot.caderno,
                  statsResetAt: consolidated.statsResetAt || snapshot.statsResetAt || null,
                },
              }
            : {}),
        };

        const resData = await postSyncWithRetry(bodyPayload);
        await removeOutboxMutations(seqs);

        if (resData?.updatedAt) {
          dataRef.current = { ...dataRef.current, _updatedAt: resData.updatedAt };
          await setLocalMeta("sync_cursor", resData.updatedAt);
        }
        setLastSyncAt(resData?.updatedAt || new Date().toISOString());
      }

      setSyncStatus("synced");
    };

    flushPromiseRef.current = run()
      .catch((err) => {
        console.error("[usePersist] Erro ao enviar delta:", err);
        useAppStore.getState().setSyncStatus("error");
      })
      .finally(() => {
        flushPromiseRef.current = null;
      });

    return flushPromiseRef.current;
  }, []);

  const commitLocalAndEnqueue = useCallback(async (snapshot, explicitDelta = null) => {
    const baseline = getLastKnownLocalSnapshot() || lastCommittedRef.current;
    const autoDelta = computeSnapshotDelta(baseline, snapshot);
    const mergedDelta = explicitDelta
      ? mergePendingDelta(autoDelta, explicitDelta)
      : autoDelta;

    const nowIso = new Date().toISOString();
    const enrichedUpserts = mergedDelta.upserts.map((c) => ({
      ...c,
      updatedAt: c.updatedAt || nowIso,
    }));

    const hasAnything =
      enrichedUpserts.length > 0 ||
      mergedDelta.deletedIds.length > 0 ||
      mergedDelta.reviewLogs.length > 0 ||
      mergedDelta.undoReviewLogIds.length > 0 ||
      mergedDelta.settingsChanged ||
      Boolean(mergedDelta.statsResetAt);

    await saveLocalStateSnapshot(snapshot);
    lastCommittedRef.current = {
      ...snapshot,
      cards: Array.isArray(snapshot.cards) ? [...snapshot.cards] : [],
      archived: Array.isArray(snapshot.archived) ? [...snapshot.archived] : [],
    };

    if (hasAnything) {
      await enqueueOutboxMutation({
        type: "delta",
        payload: {
          ...mergedDelta,
          upserts: enrichedUpserts,
          ...(mergedDelta.settingsChanged || mergedDelta.statsResetAt
            ? {
                settings: {
                  dailyGoal: snapshot.dailyGoal,
                  statsLastGoalEdit: snapshot.statsLastGoalEdit,
                  dark: snapshot.dark,
                  streak: snapshot.streak,
                  lastFails: snapshot.lastFails,
                  statsActivityByDay: snapshot.statsActivityByDay,
                  revisoes: snapshot.revisoes,
                  caderno: snapshot.caderno,
                  statsResetAt: mergedDelta.statsResetAt || snapshot.statsResetAt || null,
                },
              }
            : {}),
        },
      });
    }
  }, []);

  const triggerManualSync = useCallback(async () => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
      const pending = pendingDeltaRef.current;
      pendingDeltaRef.current = emptyDeltaAccumulator();
      await commitLocalAndEnqueue(dataRef.current || {}, pending);
    }

    if (!canSyncCloud()) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      useAppStore.getState().setSyncStatus("offline");
      return;
    }

    const mutations = await getOutboxMutations();
    if (mutations.length > 0) {
      await flushOutbox();
      return;
    }

    // Sem mutações na outbox: garante snapshot/settings sincronizados no servidor se usuário pediu sync manual
    const { setSyncStatus, setLastSyncAt } = useAppStore.getState();
    setSyncStatus("syncing");
    try {
      const snapshot = dataRef.current || {};
      const resData = await postSyncWithRetry({
        mode: "delta",
        upserts: [],
        deletedIds: [],
        settings: {
          dailyGoal: snapshot.dailyGoal,
          statsLastGoalEdit: snapshot.statsLastGoalEdit,
          dark: snapshot.dark,
          streak: snapshot.streak,
          lastFails: snapshot.lastFails,
          statsActivityByDay: snapshot.statsActivityByDay,
          revisoes: snapshot.revisoes,
          caderno: snapshot.caderno,
          statsResetAt: snapshot.statsResetAt || null,
        },
      });
      await saveLocalSettings(snapshot);
      if (resData?.updatedAt) {
        dataRef.current = { ...dataRef.current, _updatedAt: resData.updatedAt };
        await setLocalMeta("sync_cursor", resData.updatedAt);
      }
      setSyncStatus("synced");
      setLastSyncAt(resData?.updatedAt || new Date().toISOString());
    } catch (err) {
      console.error("[usePersist] Erro ao sincronizar manualmente:", err);
      setSyncStatus("error");
    }
  }, [commitLocalAndEnqueue, flushOutbox]);

  // Flush automático quando `initialSyncDone` passa a true após o boot
  const initialSyncDone = useAppStore((s) => s.initialSyncDone);
  useEffect(() => {
    if (initialSyncDone && canSyncCloud()) {
      flushOutbox();
    }
  }, [initialSyncDone, flushOutbox]);

  // Listener para status online/offline do navegador
  useEffect(() => {
    const handleOnline = () => {
      flushOutbox();
    };
    const handleOffline = () => {
      useAppStore.getState().setSyncStatus("offline");
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [flushOutbox]);

  const persist = useCallback(
    async (overrides = {}, delta = null) => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);

      const nextSnapshot = { ...dataRef.current, ...overrides };
      if (delta?.statsResetAt) {
        nextSnapshot.statsResetAt = delta.statsResetAt;
      }
      dataRef.current = nextSnapshot;

      if (delta) {
        pendingDeltaRef.current = mergePendingDelta(pendingDeltaRef.current, delta);
      }

      const { setSyncStatus } = useAppStore.getState();
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
      } else if (canSyncCloud()) {
        setSyncStatus("syncing");
      }

      persistTimerRef.current = setTimeout(async () => {
        persistTimerRef.current = null;
        try {
          const snapshotToSave = dataRef.current;
          const explicitDelta = pendingDeltaRef.current;
          pendingDeltaRef.current = emptyDeltaAccumulator();

          await commitLocalAndEnqueue(snapshotToSave, explicitDelta);

          if (canSyncCloud()) {
            await flushOutbox();
          } else {
            setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "synced");
          }
        } catch (err) {
          console.error("[usePersist]", err);
          setSyncStatus("error");
        }
      }, DEBOUNCE_MS);
    },
    [commitLocalAndEnqueue, flushOutbox]
  );

  return { persist, dataRef, triggerManualSync, flushOutbox };
}
