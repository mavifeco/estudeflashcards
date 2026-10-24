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
import {
  SK,
  initSrsConfig,
  todayLocal,
  yesterdayLocal,
  buildQueue,
  mkC,
} from "./utils/appCore";
import { readAnalyticsConsent, persistAnalyticsConsent } from "./utils/analytics.js";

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
import DevLogPanel from "./components/ui/DevLogPanel.jsx";
import PwaUpdateToast from "./components/ui/PwaUpdateToast.jsx";

// LoginScreen carregado lazily — só baixado quando o usuário não está autenticado
const LoginScreen = lazy(() => import("./LoginScreen"));


// ==================== COMPONENTE PRINCIPAL ====================
export default function App() {
  const {
    authToken, setAuthToken, user, setUser,
    keyType, setKeyType, genUsedToday, setGenUsedToday, genLimit, setGenLimit, genExpiresAt, setGenExpiresAt,
    activatedKey, setActivatedKey, showActivation, setShowActivation,
    featureFlags, setFeatureFlags, aiEstimate, setAiEstimate, setAiOpsSummary,
    analyticsConsent, setAnalyticsConsent, dark, setDark, streak, setStreak, dailyGoal, setDailyGoal,
    lastFails, setLastFails, activeTab, setActiveTab, setShowArchive, showConta, setShowConta,
    editingCard, setEditingCard, showManualCreate, setShowManualCreate,
    devLogs, setDevLogs,
    statsActivityByDay, setStatsActivityByDay, statsLastGoalEdit, setStatsLastGoalEdit,
    revisoes, setRevisoes, caderno, setCaderno,
    syncStatus,
  } = useAppStore();
  const [scrolled, setScrolled] = useState(false);


  const { persist, dataRef, triggerManualSync } = usePersistHook({}, authToken);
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

  // Mantém o dataRef atualizado — inclui TODOS os campos persistidos.
  // `caderno` não tem mais UI, mas segue sendo reenviado intacto: /api/sync substitui o
  // estado inteiro, então omitir o campo apagaria os cadernos legados do usuário na nuvem.
  useEffect(() => {
    dataRef.current = {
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

  // ── Notificações do navegador (lembrete de revisão) ──
  useEffect(() => {
    if (!authToken || !cards.length) return;
    // Pede permissão (não-bloqueante) na primeira renderização com dados
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
    // Verifica cards pendentes a cada 30 min
    const check = () => {
      if (Notification.permission !== "granted") return;
      const due = cards.filter(c => !c.nextReview || c.nextReview <= new Date().toISOString().slice(0, 10)).length;
      if (due > 0) {
        new Notification("📚 Hora de revisar!", {
          body: `Você tem ${due} card${due > 1 ? "s" : ""} pendente${due > 1 ? "s" : ""} para estudo.`,
          icon: "/favicon.svg",
          tag: "study-reminder",
        });
      }
    };
    const id = setInterval(check, 30 * 60 * 1000);
    // Primeira verificação após 5s (dá tempo de carregar tudo)
    const initial = setTimeout(check, 5000);
    return () => { clearInterval(id); clearTimeout(initial); };
  }, [authToken, cards]);

  // Carrega dados da nuvem ao autenticar
  useEffect(() => {
    if (!authToken) return;
    const loadData = async () => {
      try {
        let cloudData = null;
        try {
          const res = await fetch("/api/sync", {
            method: "GET",
            credentials: "include",
            headers: { Authorization: `Bearer ${authToken}` }
          });
          if (res.ok) { cloudData = await res.json(); }
        } catch (e) { console.error("Erro ao buscar da nuvem", e); }

        if (cloudData) {
          setCards(cloudData.cards || []);
          setArchived(cloudData.archived || []);
          setStreak(cloudData.streak || { count: 0, lastDate: null });
          const savedDark = cloudData.dark;
          const darkMode = savedDark === true ? 'dark' : savedDark === false ? 'light' : (savedDark || 'light');
          setDark(darkMode);
          setDailyGoal(cloudData.dailyGoal || 20);
          setLastFails(cloudData.lastFails || []);
          setStatsActivityByDay(cloudData.statsActivityByDay ?? null);
          setStatsLastGoalEdit(cloudData.statsLastGoalEdit || null);
          setRevisoes(cloudData.revisoes || []);
          setCaderno(cloudData.caderno || []);
          try { localStorage.setItem(SK, JSON.stringify(cloudData)); } catch { /* ignore localStorage errors */ }
        }

        // Busca o status da chave de ativação
        try {
          const keyRes = await fetch("/api/activate", {
            credentials: "include",
            headers: { Authorization: `Bearer ${authToken}` }
          });
          if (keyRes.ok) {
            const kd = await keyRes.json();
            setKeyType(kd.type);
            setGenLimit(kd.limit);
            setGenUsedToday(kd.usedToday ?? 0);
            // Mostra tela de ativação apenas se não tiver chave e for a primeira vez
            // Mostra tela de ativação sempre que o plano for gratuito
            if (!kd.hasKey || kd.type === "free") {
              setShowActivation(true);
            }
            if (kd.expiresAt) { setGenExpiresAt(kd.expiresAt); localStorage.setItem("genExpiresAt", kd.expiresAt); }
            // Inicializa os parâmetros SRS com os valores do servidor
            if (kd.srsConfig) initSrsConfig(kd.srsConfig);
          }
        } catch { /* silencia — app funciona sem isso */ }
      } catch (err) { console.error("[loadData]", err); }
    };
    loadData();
  }, [authToken, setArchived, setCaderno, setCards, setDailyGoal, setDark, setGenExpiresAt, setGenLimit, setGenUsedToday, setKeyType, setLastFails, setRevisoes, setShowActivation, setStatsActivityByDay, setStatsLastGoalEdit, setStreak]);

  // Busca flags resolvidas por tipo de chave + overrides por usuário.
  useEffect(() => {
    if (!authToken) return;

    const loadFlags = async () => {
      try {
        const res = await fetch("/api/flags", {
          credentials: "include",
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data && typeof data.flags === "object") {
          setFeatureFlags(data.flags);
        }
      } catch {
        // fallback silencioso: usa regras locais por keyType
      }
    };

    loadFlags();
  }, [authToken, keyType, setFeatureFlags]);

  useEffect(() => {
    if (!authToken) return;

    const loadAiEstimate = async () => {
      try {
        const res = await fetch("/api/metrics/estimate", {
          credentials: "include",
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.endpoints) setAiEstimate(data);
      } catch {
        // silent fallback
      }
    };

    loadAiEstimate();
    const id = setInterval(loadAiEstimate, 60000);
    return () => clearInterval(id);
  }, [authToken, setAiEstimate]);

  useEffect(() => {
    if (!authToken || !canAccessBeta) return;

    const loadAiOpsSummary = async () => {
      try {
        const res = await fetch("/api/metrics/summary?windowHours=24", {
          credentials: "include",
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.providers) setAiOpsSummary(data);
      } catch {
        // silent fallback
      }
    };

    loadAiOpsSummary();
    const id = setInterval(loadAiOpsSummary, 60000);
    return () => clearInterval(id);
  }, [authToken, canAccessBeta, setAiOpsSummary]);

  const formatEstimate = useCallback((endpoint) => {
    const est = aiEstimate?.endpoints?.[endpoint];
    if (!est || !est.p50Ms || !est.p90Ms) return null;
    const min = Math.max(1, Math.round(est.p50Ms / 1000));
    const max = Math.max(min, Math.round(est.p90Ms / 1000));
    return `${min}-${max}s`;
  }, [aiEstimate]);

  const generateEstimate = formatEstimate("generate");

  const toggleDark = useCallback(() => {
    const next = dark === 'light' ? 'dark' : dark === 'dark' ? 'amoled' : 'light';
    setDark(next);
    persist({ dark: next });
  }, [dark, persist, setDark]);

  const handleImport = useCallback((data) => {
    const newCards = Array.isArray(data?.cards) ? data.cards : [];
    const newArchived = Array.isArray(data?.archived) ? data.archived : [];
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

    setCards(mergedCards);
    setArchived(mergedArchived);
    setStreak(sk);
    setDailyGoal(dg);
    setLastFails(lf);
    setStatsActivityByDay(sab);
    setStatsLastGoalEdit(slge);
    setRevisoes(Array.isArray(data?.revisoes) ? data.revisoes : []);

    const revisoesData = Array.isArray(data?.revisoes) ? data.revisoes : [];
    persist({
      cards: mergedCards,
      archived: mergedArchived,
      streak: sk,
      dailyGoal: dg,
      lastFails: lf,
      statsActivityByDay: sab,
      statsLastGoalEdit: slge,
      revisoes: revisoesData,
    });
  }, [cards, archived, setCards, setArchived, setStreak, setDailyGoal, setLastFails, setStatsActivityByDay, setStatsLastGoalEdit, setRevisoes, persist]);

  // ── Geração de flashcards por IA ──
  const {
    input, setInput,
    genMateria, setGenMateria,
    genSubmateria, setGenSubmateria,
    loading, status, setStatus,
    handleGenerate,
  } = useGeneration(cards, setCards, persist, derivedMaterias, derivedSubcatMap, setGenUsedToday, setDevLogs, authToken);

  const handleSaveCard = useCallback((updated) => {
    updateCard(updated);
    setEditingCard(null);
    setShowManualCreate(false);

    if (!cards.find((c) => c.id === updated.id)) {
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
    // (significa que passou pelo menos 1 dia sem bater a meta)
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
      persist({ cards: newCards, streak: newStreak, statsActivityByDay: nextActivity });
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
        persist({ cards: newCards, statsActivityByDay: nextActivity });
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
    localStorage.removeItem("authToken");
    localStorage.removeItem("keyType");
    localStorage.removeItem("genExpiresAt");
    localStorage.removeItem("activatedKey");
    localStorage.removeItem("activation_skipped");
    setAuthToken(null);
    setUser(null);
    setActivatedKey(null);
    setGenExpiresAt(null);
    setFeatureFlags({});
    setShowConta(false);
  }, [setActivatedKey, setAuthToken, setFeatureFlags, setGenExpiresAt, setShowConta, setUser]);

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
      persist({ dailyGoal: next, statsLastGoalEdit: t });
    },
    [statsLastGoalEdit, setDailyGoal, setStatsLastGoalEdit, persist]
  );

  const handleResetStats = useCallback(() => {
    if (!window.confirm("Atenção: isso vai zerar o heatmap, streak, histórico de revisões e taxa de acerto de todos os cards. Os cards em si não serão apagados. Continuar?")) return;
    if (!window.confirm("Confirmar? Esta ação é irreversível.")) return;

    // Zera histórico SRS de cada card (mantém frente/verso/matéria)
    const resetCards = cards.map(c => ({
      ...c,
      reviewHistory: [],
      interval: 0,
      repetitions: 0,
      nextReview: null,
      easeFactor: 2.5,
    }));

    setCards(resetCards);
    setStatsActivityByDay({});
    setStatsLastGoalEdit(null);
    setStreak({ count: 0, lastDate: null });

    persist({
      cards: resetCards,
      statsActivityByDay: {},
      statsLastGoalEdit: null,
      streak: { count: 0, lastDate: null },
    });
  }, [cards, setCards, setStatsActivityByDay, setStatsLastGoalEdit, setStreak, persist]);

  // Toggle de sinalização — persiste flag: true/false no card
  const handleFlag = useCallback((cardId) => {
    const newCards = cards.map(c => c.id === cardId ? { ...c, flagged: !c.flagged } : c);
    setCards(newCards);
    persist({ cards: newCards });
  }, [cards, persist, setCards]);

  const handleRevisoesChange = useCallback((nova_lista) => {
    // Detecta o sinal especial de sessão SRS emitido pela agenda
    const srsSignal = nova_lista.find(r => r._srsSession);

    if (srsSignal) {
      // Remove o sinal temporário e inicia o FocusMode com os cards selecionados
      const listaLimpa = nova_lista.filter(r => !r._srsSession);
      setRevisoes(listaLimpa);
      persist({ revisoes: listaLimpa });

      // Monta a fila de foco com os cards do sinal
      const pool = cards.filter(c => srsSignal.cardIds.includes(c.id));
      if (pool.length > 0) {
        setFocusQueue(buildQueue(pool));
      }
      return;
    }

    setRevisoes(nova_lista);
    persist({ revisoes: nova_lista });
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
      bottom: "1rem",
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
        <div style={{ fontSize: "0.7rem", color: C.textDim, lineHeight: 1.45, fontFamily: "'Inter', sans-serif" }}>
          Usamos analytics para melhorar o produto. Voce pode aceitar ou recusar. Consulte
          {" "}<a href="/termos.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Termos</a>
          {" "}e{" "}
          <a href="/privacidade.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Privacidade</a>.
        </div>
      </div>
      <div style={{ display: "flex", gap: "0.5rem", justifyContent: isMobile ? "flex-end" : "center" }}>
        <button
          onClick={() => setConsent("denied")}
          style={{
            background: "transparent",
            border: `1px solid ${C.border}`,
            color: C.textDim,
            padding: "0.5rem 0.9rem",
            fontSize: "0.72rem",
            borderRadius: "999px",
            cursor: "pointer",
            fontFamily: "'Inter', sans-serif",
            fontWeight: 600,
          }}
        >
          Recusar
        </button>
        <button
          onClick={() => setConsent("granted")}
          style={{
            background: `linear-gradient(135deg,${C.gold},${C.goldMid})`,
            border: "none",
            color: "#fff",
            padding: "0.5rem 0.95rem",
            fontSize: "0.72rem",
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

  if (!authToken) {
    return (
      <>
        <Suspense fallback={<div style={{ minHeight: "100vh", background: "#ede8da" }} />}>
          <LoginScreen onLoginSuccess={(data) => { localStorage.setItem('authToken', data.token); setAuthToken(data.token); setUser(data.user); }} C={C} />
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
          if (expiresAt) { setGenExpiresAt(expiresAt); localStorage.setItem("genExpiresAt", expiresAt); }
          if (key) { setActivatedKey(key); localStorage.setItem("activatedKey", key); }
          setShowActivation(false);
        }}
        onSkip={() => {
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
        button:hover:not(:disabled){opacity:0.85;}
        button:active:not(:disabled){transform:scale(0.97);}
        details>summary{list-style:none;}details>summary::-webkit-details-marker{display:none;}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:0.4}}
        @keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
        @keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
        @keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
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
        <FocusMode queue={focusQueue} onClose={() => setFocusQueue(null)} onRate={handleRateWithStreak} onUndoRating={handleUndoRating} onSessionEnd={handleSessionEnd} onFlag={handleFlag} cards={cards} C={C} dark={dark} isMobile={isMobile} />
      )}
      {editingCard && (
        <CardFormModal card={editingCard} onSave={handleSaveCard} onClose={() => setEditingCard(null)} C={C} allMaterias={derivedMaterias} allSubcatMap={derivedSubcatMap} />
      )}
      {showManualCreate && (
        <CardFormModal onSave={handleSaveCard} onClose={() => setShowManualCreate(false)} C={C} allMaterias={derivedMaterias} allSubcatMap={derivedSubcatMap} />
      )}
      {showConta && (
        <ContaModal user={user} keyType={keyType} genUsedToday={genUsedToday} genLimit={genLimit} genExpiresAt={genExpiresAt} activatedKey={activatedKey}
          onActivated={(type, limit, expiresAt, key) => { localStorage.setItem("keyType", type); setKeyType(type); setGenLimit(limit); if (expiresAt) { setGenExpiresAt(expiresAt); localStorage.setItem("genExpiresAt", expiresAt); } if (key) { setActivatedKey(key); localStorage.setItem("activatedKey", key); } }}
          cards={cards} archived={archived} dataRef={dataRef} onImport={handleImport}
          onClose={() => setShowConta(false)}
          onLogout={handleLogout}
          C={C} />
      )}

      <ArchiveModal C={C} isMobile={isMobile} archived={archived} onClear={clearArchive} onRestore={restoreCard} onDelete={deleteArchived} />
      <PwaUpdateToast C={C} />

      <div style={{ height: "3px", background: `linear-gradient(90deg,${C.gold},${C.goldLight},${C.gold})` }} />
      <Header isMobile={isMobile} C={C} canAccessBeta={canAccessBeta} archived={archived} setShowArchive={setShowArchive} setShowConta={setShowConta} dark={dark} toggleDark={toggleDark} syncStatus={syncStatus} onManualSync={triggerManualSync} />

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
            <CardsTab archiveCard={archiveCard} archiveCards={archiveCards} deleteCards={deleteCards} changeMateriaBatch={changeMateriaBatch} genUsedToday={genUsedToday} keyType={keyType} generateEstimate={generateEstimate} input={input} setInput={setInput} loading={loading} handleGenerate={handleGenerate} status={status} cards={cards} genMateria={genMateria} setGenMateria={setGenMateria} derivedMaterias={derivedMaterias} genSubmateria={genSubmateria} setGenSubmateria={setGenSubmateria} derivedSubcatMap={derivedSubcatMap} handleInputFocus={handleInputFocus} handleInputBlur={handleInputBlur} isMobile={isMobile} C={C} textInpSt={textInpSt} setEditingCard={setEditingCard} setShowManualCreate={setShowManualCreate} changeMateria={changeMateria} handleFlag={handleFlag} />
          </div>
        )}

        {activeTab === "estudar" && (
          <div className="tab-fade" key="estudar">
            <StudyTab studyPool={studyPool} studyDue={studyDue} studyFilter={studyFilter} setStudyFilter={setStudyFilter} studyMateria={studyMateria} setStudyMateria={setStudyMateria} derivedMaterias={derivedMaterias} studySub={studySub} setStudySub={setStudySub} derivedSubcatMap={derivedSubcatMap} C={C} isMobile={isMobile} setFocusQueue={setFocusQueue} flaggedCnt={flaggedCnt} />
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
