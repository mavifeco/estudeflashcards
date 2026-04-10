// usePersist.js - file purpose: .js code
// src/hooks/usePersist.js
// Persiste o estado no localStorage e envia sincronização assíncrona para a API.

import { useCallback, useEffect, useRef } from "react";
import { SK, store } from "../utils/appCore";

export default function usePersist(initialData, authToken) {
  const persistTimerRef = useRef(null);
  const dataRef = useRef(initialData);

  // Limpa o timer ao desmontar
  useEffect(() => {
    return () => { if (persistTimerRef.current) clearTimeout(persistTimerRef.current); };
  }, []);

  const persist = useCallback(
    async (overrides = {}) => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
      dataRef.current = { ...dataRef.current, ...overrides };

      persistTimerRef.current = setTimeout(async () => {
        try {
          const newData = dataRef.current;
          await store.set(SK, JSON.stringify(newData));

          const headers = {
            "Content-Type": "application/json",
          };
          if (authToken) headers.Authorization = `Bearer ${authToken}`;

          fetch("/api/sync", {
            method: "POST",
            credentials: "include",
            headers,
            body: JSON.stringify(newData),
          }).catch((err) => console.error("Erro sync:", err));
        } catch (err) {
          console.error("[persist]", err);
          if (err.message === "QUOTA_EXCEEDED") alert("⚠️ Armazenamento cheio! Faça um backup em JSON.");
        }
      }, 800);
    },
    [authToken]
  );

  return { persist, dataRef };
}

