import { useEffect } from "react";
import { mergeAppState } from "../utils/syncMerge.js";
import { initSrsConfig, SK } from "../utils/appCore.js";

export function useCloudSync({
  user,
  authToken,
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
  // 1. Carrega dados da nuvem e status da chave ao autenticar
  useEffect(() => {
    if (!user) return;

    let active = true;
    const authHeaders = authToken ? { Authorization: `Bearer ${authToken}` } : {};

    const loadData = async () => {
      try {
        let cloudData = null;
        try {
          const res = await fetch("/api/sync", {
            method: "GET",
            credentials: "include",
            headers: authHeaders,
          });
          if (res.ok) {
            cloudData = await res.json();
          }
        } catch (e) {
          console.error("Erro ao buscar dados da nuvem", e);
        }

        if (active && cloudData) {
          const merged = mergeAppState(dataRef.current || {}, cloudData);
          setCards(merged.cards || []);
          setArchived(merged.archived || []);
          setStreak(merged.streak || { count: 0, lastDate: null });
          const savedDark = merged.dark;
          const darkMode = savedDark === true ? "dark" : savedDark === false ? "light" : (savedDark || "light");
          setDark(darkMode);
          setDailyGoal(merged.dailyGoal || 20);
          setLastFails(merged.lastFails || []);
          setStatsActivityByDay(merged.statsActivityByDay ?? null);
          setStatsLastGoalEdit(merged.statsLastGoalEdit || null);
          setRevisoes(merged.revisoes || []);
          setCaderno(merged.caderno || []);
          try {
            localStorage.setItem(SK, JSON.stringify(merged));
          } catch {
            // ignore localStorage errors
          }
        }

        // Busca o status e limites da chave de ativação
        try {
          const keyRes = await fetch("/api/activate", {
            credentials: "include",
            headers: authHeaders,
          });
          if (keyRes.ok && active) {
            const kd = await keyRes.json();
            setKeyType(kd.type);
            setGenLimit(kd.limit);
            if (kd.planLimits && setPlanLimits) {
              setPlanLimits(kd.planLimits);
            }
            setGenUsedToday(kd.usedToday ?? 0);
            if (!kd.hasKey || kd.type === "free") {
              setShowActivation(true);
            }
            if (kd.expiresAt) {
              setGenExpiresAt(kd.expiresAt);
              localStorage.setItem("genExpiresAt", kd.expiresAt);
            }
            if (kd.srsConfig) {
              initSrsConfig(kd.srsConfig);
            }
          }
        } catch {
          // silencia — app funciona offline
        }
      } catch (err) {
        console.error("[useCloudSync loadData]", err);
      }
    };

    loadData();
    return () => { active = false; };
  }, [
    user,
    authToken,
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
    const authHeaders = authToken ? { Authorization: `Bearer ${authToken}` } : {};

    const loadFlags = async () => {
      try {
        const res = await fetch("/api/flags", {
          credentials: "include",
          headers: authHeaders,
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
  }, [user, authToken, setFeatureFlags]);

  // 3. Estimativa de tempo e telemetria operacional de IA
  useEffect(() => {
    if (!user) return;
    const authHeaders = authToken ? { Authorization: `Bearer ${authToken}` } : {};

    const loadAiEstimate = async () => {
      try {
        const res = await fetch("/api/metrics/estimate", {
          credentials: "include",
          headers: authHeaders,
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
  }, [user, authToken, setAiEstimate]);

  // 4. Sumário operacional de IA (apenas quando canAccessBeta for verdadeiro)
  useEffect(() => {
    if (!user || !canAccessBeta) return;
    const authHeaders = authToken ? { Authorization: `Bearer ${authToken}` } : {};

    const loadAiOpsSummary = async () => {
      try {
        const res = await fetch("/api/metrics/summary?windowHours=24", {
          credentials: "include",
          headers: authHeaders,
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
  }, [user, authToken, canAccessBeta, setAiOpsSummary]);
}
