// src/hooks/usePersist.js
// Persiste o estado no localStorage e envia sincronização assíncrona para a API.

import { useCallback, useEffect, useRef } from "react";
import { SK, store } from "../utils/appCore";
import { useAppStore } from "../store/useAppStore.js";

const MAX_RETRIES = 3;
const RETRY_DELAY_BASE = 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const getRetryDelay = (attempt) => RETRY_DELAY_BASE * Math.pow(2, attempt - 1);

async function syncWithRetry(data, authToken, retryCount = 0) {
  const headers = {
    "Content-Type": "application/json",
  };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  try {
    const response = await fetch("/api/sync", {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const error = new Error(errorData.error || `HTTP ${response.status}`);
      error.status = response.status;

      if (retryCount < MAX_RETRIES && response.status >= 500) {
        await sleep(getRetryDelay(retryCount + 1));
        return syncWithRetry(data, authToken, retryCount + 1);
      }
      throw error;
    }

    return response;
  } catch (err) {
    if (retryCount < MAX_RETRIES && err.status !== 401 && err.status !== 403) {
      await sleep(getRetryDelay(retryCount + 1));
      return syncWithRetry(data, authToken, retryCount + 1);
    }
    throw err;
  }
}

export default function usePersist(initialData, authToken) {
  const persistTimerRef = useRef(null);
  const dataRef = useRef(initialData);

  // Limpa o timer ao desmontar
  useEffect(() => {
    return () => { if (persistTimerRef.current) clearTimeout(persistTimerRef.current); };
  }, []);

  const triggerManualSync = useCallback(async () => {
    if (!authToken) return;
    const { setSyncStatus, setLastSyncAt } = useAppStore.getState();
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncStatus("offline");
      return;
    }
    setSyncStatus("syncing");
    try {
      await syncWithRetry(dataRef.current, authToken);
      setSyncStatus("synced");
      setLastSyncAt(new Date().toISOString());
    } catch (err) {
      console.error("[usePersist] Erro ao sincronizar manualmente:", err);
      setSyncStatus("error");
    }
  }, [authToken]);

  // Listener para status online/offline do navegador
  useEffect(() => {
    const handleOnline = () => {
      triggerManualSync();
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
  }, [triggerManualSync]);

  const persist = useCallback(
    async (overrides = {}) => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
      dataRef.current = { ...dataRef.current, ...overrides };

      const { setSyncStatus, setLastSyncAt } = useAppStore.getState();
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
      } else if (authToken) {
        setSyncStatus("syncing");
      }

      persistTimerRef.current = setTimeout(async () => {
        try {
          const newData = dataRef.current;
          await store.set(SK, JSON.stringify(newData));

          if (authToken) {
            syncWithRetry(newData, authToken)
              .then(() => {
                setSyncStatus("synced");
                setLastSyncAt(new Date().toISOString());
              })
              .catch((err) => {
                console.error("[usePersist] Erro sync após retries:", err);
                setSyncStatus("error");
              });
          } else {
            setSyncStatus("synced");
          }
        } catch (err) {
          console.error("[usePersist]", err);
          setSyncStatus("error");
          if (err.message === "QUOTA_EXCEEDED") {
            alert("⚠️ Armazenamento cheio! Faça um backup em JSON.");
          }
        }
      }, 800);
    },
    [authToken]
  );

  return { persist, dataRef, triggerManualSync };
}
