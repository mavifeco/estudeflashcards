// src/App.jsx
// Componente raiz da aplicação. Contém toda a UI pós-login: flashcards, estudo,
// estatísticas e configurações. Orquestra hooks, dados em nuvem e modais.

import { lazy, Suspense, useState, useEffect, useCallback, useMemo } from "react";

import { useAppStore } from "./store/useAppStore.js";
import useWindowWidthHook from "./hooks/useWindowWidth";
import usePersistHook from "./hooks/usePersist";
import useCardsHook from "./hooks/useCards";
import useStudyHook from "./hooks/useStudy";
import { useGeneration } from "./hooks/useGeneration.js";
import { useCloudSync } from "./hooks/useCloudSync.js";
import {
  todayLocal,
  yesterdayLocal,
  isDue,
  buildQueue,
  mkC,
  STARTER_DECK,
} from "./utils/appCore";
import { readAnalyticsConsent, persistAnalyticsConsent } from "./utils/analytics.js";
import { clearAllLocalDb } from "./utils/localDb.js";

import CardFormModal from "./components/CardFormModal.jsx";
import FocusMode from "./components/study/FocusMode.jsx";
import ActivationScreen from "./components/account/ActivationScreen.jsx";
import ContaModal from "./components/account/ContaModal.jsx";
import StatsView from "./components/stats/StatsView.jsx";
import Header from "./components/layout/Header.jsx";
import NavTabs from "./components/layout/NavTabs.jsx";
import CardsTab from "./components/tabs/CardsTab.jsx";
import StudyTab from "./components/tabs/StudyTab.jsx";
import ArchiveModal from "./components/ui/ArchiveModal.jsx";
import AdminModal from "./components/ui/AdminModal.jsx";
import DevLogPanel from "./components/ui/DevLogPanel.jsx";
import PwaUpdateToast from "./components/ui/PwaUpdateToast.jsx";

// LoginScreen carregado lazily — só baixado quando o usuário não está autenticado
const LoginScreen = lazy(() => import("./LoginScreen"));


// ==================== COMPONENTE PRINCIPAL ====================
export default function App() {
  const {
    user, setUser, checkingAuth, setCheckingAuth,
    keyType, setKeyType, genUsedToday, setGenUsedToday, genLimit, setGenLimit, planLimits, setPlanLimits, genExpiresAt, setGenExpiresAt,
    activatedKey, setActivatedKey, showActivation, setShowActivation,
    featureFlags, setFeatureFlags, aiEstimate, setAiEstimate, setAiOpsSummary,
    analyticsConsent, setAnalyticsConsent, dark, setDark, streak, setStreak, dailyGoal, setDailyGoal,
    lastFails, setLastFails, activeTab, setActiveTab, setShowArchive, showConta, setShowConta,
    showAdmin, setShowAdmin, setInitialSyncDone,
    editingCard, setEditingCard, showManualCreate, setShowManualCreate,
    devLogs, setDevLogs,
    statsActivityByDay, setStatsActivityByDay, statsLastGoalEdit, setStatsLastGoalEdit,
    revisoes, setRevisoes, caderno, setCaderno,
    syncStatus,
  } = useAppStore();
  const [scrolled, setScrolled] = useState(false);

  const { persist, dataRef, triggerManualSync } = usePersistHook({});
  const cardsHook = useCardsHook([], [], persist);
  const { cards, archived, archiveCard, archiveCards, restoreCard, deleteArchived, deleteCards, clearArchive, updateCard, changeMateria, changeMateriaBatch, handleRate, revertCard, setCards, setArchived } = cardsHook;

  // derivedMaterias: usa Set para O(n) — sem duplicatas por referência
  const derivedMaterias = useMemo(() => {
    const seen = new Set();
    cards.forEach(c => { if (c.materia) seen.add(c.materia); });
    return [...seen].sort((a, b) => a.localeCompare(b, "pt"));
  }, [cards]);

  // derivedSubcatMap: usa Set internamente para evitar includes() O(n) dentro do loop
  const derivedSubcatMap = useMemo(() => {
    const mapSets = {};
    cards.forEach(c => {
      if (c.materia && c.submateria) {
        if (!mapSets[c.materia]) mapSets[c.materia] = new Set();
        mapSets[c.materia].add(c.submateria);
      }
    });
    const result = {};
    for (const [k, v] of Object.entries(mapSets)) {
      result[k] = [...v];
    }
    return result;
  }, [cards]);

  const studyHook = useStudyHook(cards, persist);
  const { studyMateria, setStudyMateria, studySub, setStudySub, studyFilter, setStudyFilter, focusQueue, setFocusQueue, studyPool, studyDue, handleSessionEnd } = studyHook;

  // Cards sinalizados dentro do pool atual de estudo
  const flaggedCnt = useMemo(() => studyPool.filter(c => c.flagged).length, [studyPool]);

  // Total de cards revisados hoje para meta diária
  const todayReviewed = useMemo(() => {
    const today = todayLocal();
    return cards.reduce((s, c) => s + (c.reviewHistory?.filter((r) => r.date === today).length || 0), 0);
  }, [cards]);

  const C = useMemo(() => mkC(dark), [dark]);
  const ww = useWindowWidthHook();
  const isMobile = ww < 768;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", dark);
  }, [dark]);

  const canAccessBeta = useMemo(() => {
    if (typeof featureFlags.can_access_beta === "boolean") return featureFlags.can_access_beta;
    return keyType === "dev" || keyType === "test";
  }, [featureFlags, keyType]);

  useEffect(() => {
    setAnalyticsConsent(readAnalyticsConsent());
  }, [setAnalyticsConsent]);

  const setConsent = useCallback((value) => {
    persistAnalyticsConsent(value);
    setAnalyticsConsent(value);
  }, [setAnalyticsConsent]);

  // Rastreia scroll para exibir botão de volta ao topo
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 400);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Mantém o dataRef atualizado preservando metadados de sync (_updatedAt, statsResetAt)
  useEffect(() => {
    dataRef.current = {
      ...(dataRef.current || {}),
      cards,
      archived,
      streak,
      dark,
      dailyGoal,
      lastFails,
      statsActivityByDay,
      statsLastGoalEdit,
      revisoes,
      caderno,
    };
  }, [cards, archived, streak, dark, dailyGoal, lastFails, statsActivityByDay, statsLastGoalEdit, revisoes, caderno, dataRef]);

  // ── Verificação de sessão inicial via cookie HttpOnly (/api/auth/me) ──
  useEffect(() => {
    let active = true;
    const verifyAuth = async () => {
      try {
        const res = await fetch("/api/auth/me", {
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          if (active && data?.user) {
            setUser(data.user);
          }
        } else if (res.status === 401) {
          if (active) {
            setUser(null);
            try {
              localStorage.removeItem("user_profile");
            } catch {
              // ignore
            }
          }
        }
      } catch (e) {
        console.warn("Falha na validação de sessão:", e);
      } finally {
        if (active) setCheckingAuth(false);
      }
    };
    verifyAuth();
    return () => { active = false; };
  }, [setCheckingAuth, setUser]);

  // ── Notificações do navegador (apenas se já concedidas, com aba oculta e data local) ──
  useEffect(() => {
    if (!user) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;

    const check = () => {
      if (Notification.permission !== "granted") return;
      if (typeof document !== "undefined" && document.visibilityState !== "hidden") return;
      const currentCards = dataRef.current?.cards || [];
      if (!currentCards.length) return;
      const due = currentCards.filter(isDue).length;
      if (due > 0) {
        new Notification("📚 Hora de revisar!", {
          body: `Você tem ${due} card${due > 1 ? "s" : ""} pendente${due > 1 ? "s" : ""} para estudo.`,
          icon: "/icons/icon-192.png",
          tag: "study-reminder",
        });
      }
    };

    const id = setInterval(check, 30 * 60 * 1000);
    return () => clearInterval(id);
  }, [user, dataRef]);

  // ── Sincronização em nuvem e telemetria ──
  useCloudSync({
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
  });

  const formatEstimate = useCallback((endpoint) => {
    const est = aiEstimate?.endpoints?.[endpoint];
    if (!est || !est.p50Ms || !est.p90Ms) return null;
    const min = Math.max(1, Math.round(est.p50Ms / 1000));
    const max = Math.max(min, Math.round(est.p90Ms / 1000));
    return `${min}-${max}s`;
  }, [aiEstimate]);

  const generateEstimate = formatEstimate("generate");

  const toggleDark = useCallback(() => {
    const next = dark === "light" ? "dark" : dark === "dark" ? "amoled" : "light";
    setDark(next);
    persist({ dark: next }, { settingsChanged: true });
  }, [dark, persist, setDark]);

  const handleImport = useCallback((data) => {
    const nowIso = new Date().toISOString();
    const newCards = (Array.isArray(data?.cards) ? data.cards : []).map((c) => ({
      ...c,
      updatedAt: c?.updatedAt || nowIso,
    }));
    const newArchived = (Array.isArray(data?.archived) ? data.archived : []).map((c) => ({
      ...c,
      updatedAt: c?.updatedAt || nowIso,
    }));
    const existingCards = Array.isArray(cards) ? cards : [];
    const existingArchived = Array.isArray(archived) ? archived : [];

    // Merge: keep existing cards, add or replace by id
    const mergedCards = [...existingCards];
    const existingIds = new Set(mergedCards.map(c => c?.id).filter(Boolean));

    for (const nc of newCards) {
      if (nc?.id && existingIds.has(nc.id)) {
        const idx = mergedCards.findIndex(c => c?.id === nc.id);
        if (idx >= 0) mergedCards[idx] = nc;
      } else {
        mergedCards.push(nc);
      }
    }

    const mergedArchived = [...existingArchived];
    const existingArchIds = new Set(mergedArchived.map(c => c?.id).filter(Boolean));

    for (const ac of newArchived) {
      if (ac?.id && existingArchIds.has(ac.id)) {
        const idx = mergedArchived.findIndex(c => c?.id === ac.id);
        if (idx >= 0) mergedArchived[idx] = ac;
      } else {
        mergedArchived.push(ac);
      }
    }

    const sk = data?.stats?.streak || { count: 0, lastDate: null };
    const dg = data?.stats?.dailyGoal || 20;
    const lf = data?.stats?.lastFails || [];
    const sabRaw = data?.statsActivityByDay || data?.stats?.statsActivityByDay || data?.stats?.activityByDay || null;
    const sab = sabRaw && typeof sabRaw === "object" && Object.keys(sabRaw).length ? sabRaw : null;
    const slge = data?.statsLastGoalEdit || data?.stats?.statsLastGoalEdit || data?.stats?.lastGoalEdit || null;
    const revisoesData = Array.isArray(data?.revisoes) ? data.revisoes : [];

    setCards(mergedCards);
    setArchived(mergedArchived);
    setStreak(sk);
    setDailyGoal(dg);
    setLastFails(lf);
    setStatsActivityByDay(sab);
    setStatsLastGoalEdit(slge);
    setRevisoes(revisoesData);

    const deltaUpserts = [
      ...newCards.map((c) => ({ ...c, status: "active" })),
      ...newArchived.map((c) => ({ ...c, status: "archived" })),
    ];

    persist(
      {
        cards: mergedCards,
        archived: mergedArchived,
        streak: sk,
        dailyGoal: dg,
        lastFails: lf,
        statsActivityByDay: sab,
        statsLastGoalEdit: slge,
        revisoes: revisoesData,
      },
      { upserts: deltaUpserts, settingsChanged: true }
    );
  }, [cards, archived, setCards, setArchived, setStreak, setDailyGoal, setLastFails, setStatsActivityByDay, setStatsLastGoalEdit, setRevisoes, persist]);

  // ── Geração de flashcards por IA ──
  const {
    input, setInput,
    genMateria, setGenMateria,
    genSubmateria, setGenSubmateria,
    studyMode, setStudyMode,
    loading, status, setStatus,
    streamingCards,
    handleGenerate,
    cancelGeneration,
  } = useGeneration(cards, setCards, persist, derivedMaterias, derivedSubcatMap, setGenUsedToday, setDevLogs);

  const handleLoadStarterDeck = useCallback(() => {
    const existingIds = new Set([...cards, ...archived].map((c) => c.id).filter(Boolean));
    const nowIso = new Date().toISOString();
    const toAdd = STARTER_DECK
      .filter((c) => !existingIds.has(c.id))
      .map((c) => ({
        ...c,
        createdAt: c.createdAt || nowIso,
        updatedAt: nowIso,
      }));

    if (toAdd.length === 0) {
      setStatus({ type: "ok", count: 0, msg: "Todos os cards do baralho inicial já estão na sua coleção." });
      setTimeout(() => setStatus(null), 4000);
      return;
    }

    const updated = [...cards, ...toAdd];
    setCards(updated);
    persist({ cards: updated }, { upserts: toAdd.map((c) => ({ ...c, status: "active" })) });
    setStatus({
      type: "ok",
      count: toAdd.length,
      msg: `${toAdd.length} cards iniciais carregados gratuitamente!`,
      mat: "Baralho Inicial",
    });
    setTimeout(() => setStatus(null), 6000);
  }, [cards, archived, setCards, persist, setStatus]);

  const handleSaveCard = useCallback((updated) => {
    const isNew = !cards.find((c) => c.id === updated.id);
    updateCard(updated);
    setEditingCard(null);
    setShowManualCreate(false);

    if (isNew) {
      setStatus({ type: "ok", count: 1, msg: "1 card adicionado à sua coleção" });
      setTimeout(() => setStatus(null), 3000);
    }
  }, [updateCard, cards, setEditingCard, setShowManualCreate, setStatus]);

  const handleRateWithStreak = useCallback((cardId, key) => {
    const newCards = handleRate(cardId, key);

    if (!newCards) return;

    const t = todayLocal();
    const y = yesterdayLocal();

    const todayCount = newCards.reduce(
      (s, c) => s + (c.reviewHistory?.filter((r) => r.date === t).length || 0),
      0
    );

    let newStreak = { ...streak };

    // Zera streak se o último dia registrado não é hoje nem ontem
    if (newStreak.lastDate && newStreak.lastDate !== t && newStreak.lastDate !== y) {
      newStreak = { count: 0, lastDate: newStreak.lastDate };
    }

    // Incrementa streak apenas quando bate a meta pela primeira vez hoje
    if (todayCount >= dailyGoal && newStreak.lastDate !== t) {
      newStreak = { count: newStreak.lastDate === y ? newStreak.count + 1 : 1, lastDate: t };
    }

    setStreak(newStreak);

    setStatsActivityByDay((prev) => {
      const nextActivity = { ...(prev || {}), [t]: (prev?.[t] || 0) + 1 };
      persist(
        { cards: newCards, streak: newStreak, statsActivityByDay: nextActivity },
        { settingsChanged: true }
      );
      return nextActivity;
    });
  }, [handleRate, streak, dailyGoal, setStreak, setStatsActivityByDay, persist]);

  const handleUndoRating = useCallback(
    (cardSnapshot) => {
      if (!cardSnapshot?.id) return;
      const newCards = revertCard(cardSnapshot);
      const t = todayLocal();
      setStatsActivityByDay((prev) => {
        const currentVal = prev?.[t] || 0;
        const nextActivity = { ...(prev || {}), [t]: Math.max(0, currentVal - 1) };
        persist(
          { cards: newCards, statsActivityByDay: nextActivity },
          { settingsChanged: true }
        );
        return nextActivity;
      });
    },
    [revertCard, setStatsActivityByDay, persist]
  );

  const handleLogout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // Silencia erro de rede durante logout
    }

    await clearAllLocalDb().catch(() => {});

    try {
      localStorage.removeItem("user_profile");
      localStorage.removeItem("keyType");
      localStorage.removeItem("genExpiresAt");
      localStorage.removeItem("activatedKey");
      localStorage.removeItem("activation_skipped");
      localStorage.removeItem("flashcards-v1");
    } catch {
      // ignore
    }

    dataRef.current = {};
    setCards([]);
    setArchived([]);
    setStreak({ count: 0, lastDate: null });
    setDailyGoal(20);
    setLastFails([]);
    setStatsActivityByDay(null);
    setStatsLastGoalEdit(null);
    setRevisoes([]);
    setCaderno([]);
    setFocusQueue(null);
    setInitialSyncDone(false);
    setUser(null);
    setKeyType(null);
    setGenLimit(null);
    setActivatedKey(null);
    setGenExpiresAt(null);
    setFeatureFlags({});
    setShowActivation(false);
    setShowAdmin(false);
    setShowConta(false);
  }, [
    dataRef,
    setCards,
    setArchived,
    setStreak,
    setDailyGoal,
    setLastFails,
    setStatsActivityByDay,
    setStatsLastGoalEdit,
    setRevisoes,
    setCaderno,
    setFocusQueue,
    setInitialSyncDone,
    setUser,
    setKeyType,
    setGenLimit,
    setActivatedKey,
    setGenExpiresAt,
    setFeatureFlags,
    setShowActivation,
    setShowAdmin,
    setShowConta,
  ]);

  // ==================== ESTATÍSTICAS (controle de meta + reset) ====================
  const canEditDailyGoalToday = statsLastGoalEdit !== todayLocal();

  const handleDailyGoalChange = useCallback(
    (value) => {
      const t = todayLocal();

      if (statsLastGoalEdit === t) {
        alert("Meta diária já foi ajustada hoje. Zere as estatísticas para ajustar novamente.");
        return;
      }

      const next = Math.max(1, Math.min(300, parseInt(value, 10) || 20));
      setDailyGoal(next);
      setStatsLastGoalEdit(t);
      persist({ dailyGoal: next, statsLastGoalEdit: t }, { settingsChanged: true });
    },
    [statsLastGoalEdit, setDailyGoal, setStatsLastGoalEdit, persist]
  );

  const handleResetStats = useCallback(() => {
    if (!window.confirm("Atenção: isso vai zerar o heatmap, streak, histórico de revisões e taxa de acerto de todos os cards. Os cards em si não serão apagados. Continuar?")) return;
    if (!window.confirm("Confirmar? Esta ação é irreversível.")) return;

    const resetAt = new Date().toISOString();
    // Zera histórico SRS de cada card (mantém frente/verso/matéria)
    const resetCards = cards.map(c => ({
      ...c,
      reviewHistory: [],
      interval: 0,
      repetitions: 0,
      lapses: 0,
      nextReview: null,
      easeFactor: 2.5,
      updatedAt: resetAt,
    }));

    setCards(resetCards);
    setStatsActivityByDay({});
    setStatsLastGoalEdit(null);
    setStreak({ count: 0, lastDate: null });

    persist(
      {
        cards: resetCards,
        statsActivityByDay: {},
        statsLastGoalEdit: null,
        streak: { count: 0, lastDate: null },
        statsResetAt: resetAt,
      },
      {
        upserts: resetCards.map((c) => ({ ...c, status: "active" })),
        settingsChanged: true,
        statsResetAt: resetAt,
      }
    );
  }, [cards, setCards, setStatsActivityByDay, setStatsLastGoalEdit, setStreak, persist]);

  // Toggle de sinalização — persiste flag e updatedAt com delta
  const handleFlag = useCallback((cardId) => {
    const nowIso = new Date().toISOString();
    let updatedCard = null;
    const newCards = cards.map(c => {
      if (c.id !== cardId) return c;
      updatedCard = { ...c, flagged: !c.flagged, updatedAt: nowIso };
      return updatedCard;
    });
    setCards(newCards);
    persist(
      { cards: newCards },
      updatedCard ? { upserts: [{ ...updatedCard, status: "active" }] } : null
    );
  }, [cards, persist, setCards]);

  const handleRevisoesChange = useCallback((nova_lista) => {
    // Detecta o sinal especial de sessão SRS emitido pela agenda
    const srsSignal = nova_lista.find(r => r._srsSession);

    if (srsSignal) {
      const listaLimpa = nova_lista.filter(r => !r._srsSession);
      setRevisoes(listaLimpa);
      persist({ revisoes: listaLimpa }, { settingsChanged: true });

      const pool = cards.filter(c => srsSignal.cardIds.includes(c.id));
      if (pool.length > 0) {
        setFocusQueue(buildQueue(pool));
      }
      return;
    }

    setRevisoes(nova_lista);
    persist({ revisoes: nova_lista }, { settingsChanged: true });
  }, [setRevisoes, persist, cards, setFocusQueue]);

  const textInpSt = useMemo(() => ({
    background: C.inputBg,
    border: `1px solid ${C.border}`,
    color: C.text,
    padding: "0 12px",
    fontSize: "12px",
    fontFamily: "var(--font-ui)",
    height: "40px",
    outline: "none",
    borderRadius: "8px",
    boxSizing: "border-box",
    transition: "border-color 0.15s",
  }), [C]);

  const handleInputFocus = useCallback((e) => { e.target.style.borderColor = C.borderStrong; }, [C]);
  const handleInputBlur = useCallback((e) => { e.target.style.borderColor = C.border; }, [C]);
  const showConsentBanner = analyticsConsent === "unknown";

  const consentBanner = (
    <div style={{
      position: "fixed",
      left: isMobile ? "0.7rem" : "1rem",
      right: isMobile ? "0.7rem" : "1rem",
      bottom: isMobile ? "calc(74px + env(safe-area-inset-bottom, 12px))" : "1rem",
      zIndex: 1200,
      background: C.card,
      border: `1px solid ${C.border}`,
      borderRadius: "14px",
      boxShadow: "0 10px 28px rgba(0,0,0,0.18)",
      padding: isMobile ? "0.8rem" : "0.9rem 1rem",
      display: "flex",
      gap: "0.7rem",
      flexDirection: isMobile ? "column" : "row",
      alignItems: isMobile ? "stretch" : "center",
    }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: "0.78rem", color: C.text, fontFamily: "'Inter', sans-serif", fontWeight: 600, marginBottom: "0.15rem" }}>
          Privacidade e analytics
        </div>
        <div style={{ fontSize: "0.72rem", color: C.textDim, lineHeight: 1.45, fontFamily: "'Inter', sans-serif" }}>
          Usamos analytics para melhorar o produto. Você pode aceitar ou recusar. Consulte
          {" "}<a href="/termos.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Termos</a>
          {" "}e{" "}
          <a href="/privacidade.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Privacidade</a>.
        </div>
      </div>
      <div style={{ display: "flex", gap: "0.5rem", justifyContent: isMobile ? "flex-end" : "center" }}>
        <button
          type="button"
          onClick={() => setConsent("denied")}
          style={{
            background: "transparent",
            border: `1px solid ${C.border}`,
            color: C.textDim,
            padding: "0.55rem 1rem",
            minHeight: "38px",
            fontSize: "0.74rem",
            borderRadius: "999px",
            cursor: "pointer",
            fontFamily: "'Inter', sans-serif",
            fontWeight: 600,
          }}
        >
          Recusar
        </button>
        <button
          type="button"
          onClick={() => setConsent("granted")}
          style={{
            background: `linear-gradient(135deg,${C.gold},${C.goldMid})`,
            border: "none",
            color: "#fff",
            padding: "0.55rem 1.05rem",
            minHeight: "38px",
            fontSize: "0.74rem",
            borderRadius: "999px",
            cursor: "pointer",
            fontFamily: "'Inter', sans-serif",
            fontWeight: 700,
          }}
        >
          Aceitar
        </button>
      </div>
    </div>
  );

  if (!user) {
    if (checkingAuth) {
      return <div style={{ minHeight: "100vh", background: "#ede8da" }} />;
    }
    return (
      <>
        <Suspense fallback={<div style={{ minHeight: "100vh", background: "#ede8da" }} />}>
          <LoginScreen
            onLoginSuccess={(data) => {
              setUser(data.user);
            }}
            C={C}
          />
        </Suspense>
        {showConsentBanner && consentBanner}
      </>
    );
  }

  if (showActivation) {
    return (
      <ActivationScreen
        C={C}
        onActivated={(type, limit, expiresAt, key) => {
          localStorage.setItem("keyType", type);
          setKeyType(type);
          setGenLimit(limit);
          if (expiresAt) {
            setGenExpiresAt(expiresAt);
            localStorage.setItem("genExpiresAt", expiresAt);
          } else {
            setGenExpiresAt(null);
            localStorage.removeItem("genExpiresAt");
          }
          setActivatedKey(key || null);
          setShowActivation(false);
        }}
        onSkip={() => {
          try {
            localStorage.setItem("activation_skipped", "1");
          } catch {
            // ignore
          }
          setKeyType("free");
          setGenLimit(3);
          setShowActivation(false);
        }}
      />
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: C.bg, fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", color: C.text, transition: "background 0.35s ease, color 0.35s ease", "--gold": C.gold, "--goldMid": C.goldMid }}>
      <style>{`
        *{box-sizing:border-box;}
        ::-webkit-scrollbar{width:5px;}
        ::-webkit-scrollbar-thumb{background:${C.goldLight};border-radius:3px;}
        ::-webkit-scrollbar-track{background:transparent;}
        button{transition:all 0.15s ease;}
        button:not(.no-btn-shrink):hover:not(:disabled){opacity:0.85;}
        button:not(.no-btn-shrink):active:not(:disabled){transform:scale(0.97);}
        details>summary{list-style:none;}details>summary::-webkit-details-marker{display:none;}
        @keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
        @keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
        .tab-fade{animation:fadeIn 0.2s ease;}
        .card-grid > div { animation: cardEntrance 0.3s ease both; }
        .card-grid > div:nth-child(1) { animation-delay: 0ms; }
        .card-grid > div:nth-child(2) { animation-delay: 40ms; }
        .card-grid > div:nth-child(3) { animation-delay: 80ms; }
        .card-grid > div:nth-child(4) { animation-delay: 120ms; }
        .card-grid > div:nth-child(5) { animation-delay: 160ms; }
        .card-grid > div:nth-child(6) { animation-delay: 200ms; }
        .card-grid > div:nth-child(7) { animation-delay: 240ms; }
        .card-grid > div:nth-child(8) { animation-delay: 280ms; }
        input::placeholder, textarea::placeholder { color: ${C.textFaint}; opacity: 0.5; font-weight: 400; font-family: 'Inter', sans-serif; font-size: 0.88rem; }
        input:focus, textarea:focus { border-color: ${C.goldMid} !important; box-shadow: 0 0 0 3px ${C.goldMid}22 !important; }
      `}</style>

      {focusQueue && (
        <FocusMode
          queue={focusQueue}
          onClose={() => setFocusQueue(null)}
          onRate={handleRateWithStreak}
          onUndoRating={handleUndoRating}
          onSessionEnd={handleSessionEnd}
          onFlag={handleFlag}
          onEditCard={setEditingCard}
          cards={cards}
          C={C}
          dark={dark}
          isMobile={isMobile}
        />
      )}
      {editingCard && (
        <CardFormModal card={editingCard} onSave={handleSaveCard} onClose={() => setEditingCard(null)} C={C} allMaterias={derivedMaterias} allSubcatMap={derivedSubcatMap} />
      )}
      {showManualCreate && (
        <CardFormModal onSave={handleSaveCard} onClose={() => setShowManualCreate(false)} C={C} allMaterias={derivedMaterias} allSubcatMap={derivedSubcatMap} />
      )}
      {showConta && (
        <ContaModal
          user={user}
          keyType={keyType}
          genUsedToday={genUsedToday}
          genLimit={genLimit}
          planLimits={planLimits}
          genExpiresAt={genExpiresAt}
          activatedKey={activatedKey}
          onActivated={(type, limit, expiresAt, key) => {
            localStorage.setItem("keyType", type);
            setKeyType(type);
            setGenLimit(limit);
            if (expiresAt) {
              setGenExpiresAt(expiresAt);
              localStorage.setItem("genExpiresAt", expiresAt);
            } else {
              setGenExpiresAt(null);
              localStorage.removeItem("genExpiresAt");
            }
            setActivatedKey(key || null);
          }}
          cards={cards}
          archived={archived}
          dataRef={dataRef}
          onImport={handleImport}
          onClose={() => setShowConta(false)}
          onLogout={handleLogout}
          persist={persist}
          onOpenAdmin={() => {
            setShowConta(false);
            setShowAdmin(true);
          }}
          onAccountDeleted={handleLogout}
          C={C}
        />
      )}
      {showAdmin && (
        <AdminModal
          isOpen={showAdmin}
          onClose={() => setShowAdmin(false)}
          C={C}
          isMobile={isMobile}
        />
      )}

      <ArchiveModal C={C} isMobile={isMobile} archived={archived} onClear={clearArchive} onRestore={restoreCard} onDelete={deleteArchived} />
      <PwaUpdateToast C={C} />

      <div style={{ height: "3px", background: `linear-gradient(90deg,${C.gold},${C.goldLight},${C.gold})` }} />
      <Header
        isMobile={isMobile}
        C={C}
        canAccessBeta={canAccessBeta}
        archived={archived}
        setShowArchive={setShowArchive}
        setShowConta={setShowConta}
        dark={dark}
        toggleDark={toggleDark}
        syncStatus={syncStatus}
        onManualSync={triggerManualSync}
        dailyGoal={dailyGoal}
        todayReviewed={todayReviewed}
      />

      <NavTabs activeTab={activeTab} setActiveTab={setActiveTab} cardsLength={cards.length} isMobile={isMobile} C={C} />

      <main style={{
        padding: isMobile
          ? "1rem 1rem calc(84px + env(safe-area-inset-bottom, 16px))"
          : "1.4rem 1.75rem 2.5rem",
        maxWidth: "1480px",
        margin: "0 auto",
        width: "100%",
        boxSizing: "border-box",
      }}>

        {activeTab === "cards" && (
          <div className="tab-fade" key="cards">
            <CardsTab
              archiveCard={archiveCard}
              archiveCards={archiveCards}
              deleteCards={deleteCards}
              changeMateriaBatch={changeMateriaBatch}
              genUsedToday={genUsedToday}
              keyType={keyType}
              genLimit={genLimit}
              planLimits={planLimits}
              generateEstimate={generateEstimate}
              input={input}
              setInput={setInput}
              loading={loading}
              streamingCards={streamingCards}
              handleGenerate={handleGenerate}
              cancelGeneration={cancelGeneration}
              studyMode={studyMode}
              setStudyMode={setStudyMode}
              status={status}
              cards={cards}
              genMateria={genMateria}
              setGenMateria={setGenMateria}
              derivedMaterias={derivedMaterias}
              genSubmateria={genSubmateria}
              setGenSubmateria={setGenSubmateria}
              derivedSubcatMap={derivedSubcatMap}
              handleInputFocus={handleInputFocus}
              handleInputBlur={handleInputBlur}
              isMobile={isMobile}
              C={C}
              textInpSt={textInpSt}
              setEditingCard={setEditingCard}
              setShowManualCreate={setShowManualCreate}
              changeMateria={changeMateria}
              handleFlag={handleFlag}
              onLoadStarterDeck={handleLoadStarterDeck}
            />
          </div>
        )}

        {activeTab === "estudar" && (
          <div className="tab-fade" key="estudar">
            <StudyTab
              studyPool={studyPool}
              studyDue={studyDue}
              studyFilter={studyFilter}
              setStudyFilter={setStudyFilter}
              studyMateria={studyMateria}
              setStudyMateria={setStudyMateria}
              derivedMaterias={derivedMaterias}
              studySub={studySub}
              setStudySub={setStudySub}
              derivedSubcatMap={derivedSubcatMap}
              C={C}
              isMobile={isMobile}
              setFocusQueue={setFocusQueue}
              flaggedCnt={flaggedCnt}
              totalCardsCount={cards.length}
              onLoadStarterDeck={handleLoadStarterDeck}
              onGoToCards={() => setActiveTab("cards")}
            />
          </div>
        )}

        {activeTab === "stats" && (
          <Suspense fallback={<div style={{ padding: "2rem", textAlign: "center", color: C.goldMid, fontFamily: "'Inter', sans-serif", fontSize: "0.85rem" }}>Carregando estatísticas...</div>}>
          <div className="tab-fade" key="stats">
            <StatsView
              cards={cards} streak={streak} dailyGoal={dailyGoal}
              C={C}
              materias={derivedMaterias} subcatMap={derivedSubcatMap}
              isMobile={isMobile}
              statsActivityByDay={statsActivityByDay}
              canEditDailyGoal={canEditDailyGoalToday}
              onDailyGoalChange={handleDailyGoalChange}
              onResetStats={handleResetStats}
              revisoes={revisoes}
              onRevisoesChange={handleRevisoesChange}
            />
          </div>
          </Suspense>
        )}

        {/* ── Botão voltar ao topo ── */}
        {scrolled && activeTab === "cards" && (
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            aria-label="Voltar ao topo da página"
            title="Voltar ao topo"
            style={{
              position: "fixed",
              bottom: isMobile
                ? "calc(74px + env(safe-area-inset-bottom, 12px))"
                : (canAccessBeta && devLogs ? "4.5rem" : "1.5rem"),
              right: isMobile ? "1rem" : "1.5rem",
              zIndex: 900,
              width: "44px",
              height: "44px",
              minWidth: "44px",
              minHeight: "44px",
              borderRadius: "50%",
              background: C.surface,
              border: `1px solid ${C.border}`,
              color: C.textDim,
              cursor: "pointer",
              fontSize: "1.1rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 4px 14px rgba(0, 0, 0, 0.16)",
              transition: "transform 0.18s, background 0.18s",
            }}
          >
            ↑
          </button>
        )}

        <DevLogPanel C={C} isMobile={isMobile} />

        <footer style={{
          marginTop: "3rem",
          paddingTop: "1.25rem",
          borderTop: `1px solid ${C.divider}`,
          textAlign: "center",
          fontSize: "0.75rem",
          color: C.textDim,
          fontFamily: "'Inter', sans-serif",
          letterSpacing: "0.02em",
          lineHeight: 1.6,
        }}>
          Criado por: <a href="mailto:mavifeco@outlook.com" style={{ color: C.goldMid, textDecoration: "none", fontWeight: 500, transition: "color 0.15s" }}>mavifeco@outlook.com</a>
        </footer>
      </main>
      {showConsentBanner && consentBanner}
    </div>
  );
}
