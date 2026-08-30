// src/App.jsx
// Componente raiz da aplicação. Contém toda a UI pós-login: flashcards, estudo, cadernos
// de Lei Seca, estatísticas e configurações. Gerencia o estado global e os modais.

import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef, memo, useLayoutEffect } from "react";

// LoginScreen carregado lazily — só baixado quando o usuário não está autenticado
const LoginScreen = lazy(() => import('./LoginScreen'));
import useWindowWidthHook from './hooks/useWindowWidth';
import usePersistHook from './hooks/usePersist';
import useCardsHook from './hooks/useCards';
import useStatsHook from './hooks/useStats';
import useStudyHook from './hooks/useStudy';
import {
  SK,
  RATINGS,
  FILTER_OPTIONS,
  FONT_SIZES,
  CARD_FIXED_H,
  HDR_H,
  FTR_H,
  initSrsConfig,
  todayLocal,
  yesterdayLocal,
  mkId,
  safeHtml,
  getNextDays,
  buildQueue,
  mkC,
  focusFontSize,
} from './utils/appCore';

// ==================== CONSTANTES LOCAIS ====================
// (Constantes de domínio foram movidas para appCore.js e são importadas acima.
//  Mantemos aqui apenas o que é exclusivo deste arquivo.)

// ==================== ESTILOS ESTÁTICOS COMPARTILHADOS ====================
// Objetos criados fora do render — sem recriação a cada ciclo, compatíveis com memo().

const ST = {
  // Estilos de texto/label reutilizados em vários lugares
  secLblBase: {
    /* Short label style (<=3 words) — uppercase, tighter letter-spacing */
    fontSize: "0.62rem",
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    fontFamily: "var(--font-ui)",
    fontWeight: 600,
    display: "block",
    marginBottom: "0.5rem",
  },
  // Layouts flex comuns
  flexRow: { display: "flex", alignItems: "center" },
  flexRowWrap: { display: "flex", alignItems: "center", flexWrap: "wrap" },
  flexCenter: { display: "flex", alignItems: "center", justifyContent: "center" },
  flexCol: { display: "flex", flexDirection: "column" },
};

const FOCUS_FONT_STEPS = [1.2, 1.05, 0.92, 0.80, 0.70];


// ==================== HOOKS PERSONALIZADOS (código morto removido) ====================
// useStats e useStudy foram removidos deste arquivo — os hooks reais estão em
// src/hooks/useStats.js e src/hooks/useStudy.js e são importados no topo.

// ==================== COMPONENTES ====================

import Icons from "./components/Icons.jsx";
import ModalBase from "./components/ModalBase.jsx";
import FlashCard from "./components/FlashCard.jsx";
import ArchivedCard from "./components/ArchivedCard.jsx";
import CardFormModal from "./components/CardFormModal.jsx";
import { readAnalyticsConsent, persistAnalyticsConsent } from './utils/analytics.js';
import FocusMode from "./components/study/FocusMode.jsx";
import SmartFilter from "./components/ui/SmartFilter.jsx";
import ActivationScreen from "./components/account/ActivationScreen.jsx";
import ContaModal from "./components/account/ContaModal.jsx";
import CadernoView from "./components/caderno/CadernoView.jsx";
import StatsView from "./components/stats/StatsView.jsx";
import Header from "./components/layout/Header.jsx";
import NavTabs from "./components/layout/NavTabs.jsx";





// ==================== CadernoView — Cadernos ====================

// StatsView — heatmap 120d, agenda semanal, stats por matéria reformuladas

// ==================== COMPONENTE PRINCIPAL ====================
export default function App() {
  const [authToken, setAuthToken] = useState(localStorage.getItem('authToken'));
  const [user, setUser] = useState(null);
  // Chave de ativação
  const [keyType, setKeyType]           = useState(localStorage.getItem('keyType') || null);
  const [genUsedToday, setGenUsedToday] = useState(0);
  const [genLimit, setGenLimit]         = useState(null);
  const [genExpiresAt, setGenExpiresAt]   = useState(localStorage.getItem('genExpiresAt') || null);
  const [activatedKey, setActivatedKey]   = useState(localStorage.getItem('activatedKey') || null);
  const [showActivation, setShowActivation] = useState(false);
  const [featureFlags, setFeatureFlags] = useState({});
  const [aiEstimate, setAiEstimate] = useState(null);
  const [aiOpsSummary, setAiOpsSummary] = useState(null);
  const [analyticsConsent, setAnalyticsConsent] = useState("unknown");
  const [dark, setDark] = useState('light');
  const [streak, setStreak] = useState({ count: 0, lastDate: null });
  const [dailyGoal, setDailyGoal] = useState(20);
  const [lastFails, setLastFails] = useState([]);
  const [activeTab, setActiveTab] = useState("cards");
  const [input, setInput] = useState("");
  const [genMateria, setGenMateria] = useState("");
  const [genSubmateria, setGenSubmateria] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [filterMateria, setFilterMateria] = useState("Todas");
  const [filterSub, setFilterSub] = useState("Todas");
  const [filterPerf, setFilterPerf] = useState("todas");
  const [cardPage, setCardPage] = useState(0); // paginação da aba cards (40 por página)
  const CARDS_PER_PAGE = 40;
  const [showArchive, setShowArchive] = useState(false);
  const [showConta, setShowConta] = useState(false);
  const [editingCard, setEditingCard] = useState(null);
  const [showManualCreate, setShowManualCreate] = useState(false);
  const [studyPerf, setStudyPerf] = useState("todas");

  // NOTE: Lei Seca / explain UI removed.

  const ramoOptions = useMemo(() => [
    "Direito Constitucional",
    "Direito Penal",
    "Direito Civil",
    "Direito Administrativo",
    "Direito Tributário",
    "Direito Trabalhista",
    "Direito Processual Civil",
    "Direito Processual Penal",
    "Direito Empresarial",
    "Direito Ambiental",
    "Direito Previdenciário",
    "Direito Internacional",
  ], []);

  // ── Dev-only logs ──
  const [devLogs, setDevLogs] = useState(null);
  const [showLogsPanel, setShowLogsPanel] = useState(false);
  const [devLogsExpanded, setDevLogsExpanded] = useState(false);
  const [devLogsShowAll, setDevLogsShowAll] = useState(false);
  const [openDevLogMap, setOpenDevLogMap] = useState({});

  const toggleDevLogOpen = useCallback((i) => {
    setOpenDevLogMap(prev => ({ ...prev, [i]: !prev[i] }));
  }, []);

  // ── Scroll-to-top ──
  const [scrolled, setScrolled] = useState(false);

  // Registros usados apenas para a seção de estatísticas (heatmap + controle de edição da meta)
  const [statsActivityByDay, setStatsActivityByDay] = useState(null);
  const [statsLastGoalEdit, setStatsLastGoalEdit] = useState(null);
  // Revisões agendadas (manuais + visualização SRS)
  const [revisoes, setRevisoes] = useState([]);
  // ── Cadernos (notebook de Lei Seca) ──
  const [caderno, setCaderno] = useState([]);
  // Modal para salvar explicação no caderno (edit-before-save)
  const [cadernoSaveModal, setCadernoSaveModal] = useState(null);
  // Modal DEDUP: quando existe explicação duplicada
  const [cadernoDedupModal, setCadernoDedupModal] = useState(null);

  const { persist, dataRef } = usePersistHook({}, authToken);
  const cardsHook = useCardsHook([], [], persist);
  const { cards, archived, archiveCard, restoreCard, deleteArchived, clearArchive, updateCard, changeMateria, handleRate, setCards, setArchived } = cardsHook;

  // derivedMaterias: usa Set para O(n) — sem duplicatas por referência
  const derivedMaterias = useMemo(() => {
    const seen = new Set();
    cards.forEach(c => { if (c.materia) seen.add(c.materia); });
    return [...seen].sort((a, b) => a.localeCompare(b, "pt"));
  }, [cards]);

  // allMaterias: matérias de cards + cadernos combinadas
  const allMaterias = useMemo(() => {
    const seen = new Set(derivedMaterias);
    (caderno || []).forEach(p => { if (p.materia) seen.add(p.materia); });
    return [...seen].sort((a, b) => a.localeCompare(b, "pt"));
  }, [derivedMaterias, caderno]);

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
  const [studyCount, setStudyCount] = useState(20);

  // Cards sinalizados dentro do pool atual de estudo
  const flaggedCnt = useMemo(() => studyPool.filter(c => c.flagged).length, [studyPool]);

  const C = useMemo(() => mkC(dark), [dark]);
  const ww = useWindowWidthHook();
  const isMobile = ww < 580;
  const canAccessBeta = useMemo(() => {
    if (typeof featureFlags.can_access_beta === "boolean") return featureFlags.can_access_beta;
    return keyType === "dev" || keyType === "test";
  }, [featureFlags, keyType]);

  useEffect(() => {
    setAnalyticsConsent(readAnalyticsConsent());
  }, []);

  const setConsent = useCallback((value) => {
    persistAnalyticsConsent(value);
    setAnalyticsConsent(value);
  }, []);

  // Rastreia scroll para exibir botão de volta ao topo
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 400);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Mantém o dataRef atualizado — inclui TODOS os campos persistidos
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
  }, [authToken, setArchived, setCards]);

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
  }, [authToken, keyType]);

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
  }, [authToken]);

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
  }, [authToken, canAccessBeta]);

  const formatEstimate = useCallback((endpoint) => {
    const est = aiEstimate?.endpoints?.[endpoint];
    if (!est || !est.p50Ms || !est.p90Ms) return null;
    const min = Math.max(1, Math.round(est.p50Ms / 1000));
    const max = Math.max(min, Math.round(est.p90Ms / 1000));
    return `${min}-${max}s`;
  }, [aiEstimate]);

  const generateEstimate = formatEstimate("generate");
  const explainEstimate = formatEstimate("explain");

  const toggleDark = useCallback(() => {
    const next = dark === 'light' ? 'dark' : dark === 'dark' ? 'amoled' : 'light';
    setDark(next);
    persist({ dark: next });
  }, [dark, persist]);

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
  }, [persist, setArchived, setCards, cards, archived]);

  const handleGenerate = useCallback(async () => {
    if (!input.trim() || loading) return;
    setLoading(true); setStatus(null);
    const mat = genMateria || (derivedMaterias[0] || "Geral");
    const subcats = genSubmateria ? [genSubmateria] : derivedSubcatMap[mat] || [];

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);

    try {
      setStatus({ type: "loading", msg: "gerando" });

      let res;
      try {
        res = await fetch("/api/generate", {
          method: "POST",
          signal: ctrl.signal,
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ payload: input.trim(), subject: mat, subcats, sourceType: "raw_input" }),
        });
        clearTimeout(timer);
      } catch (err) {
        clearTimeout(timer);
        if (err.name === "AbortError") throw new Error("Tempo limite (90s).");
        throw err;
      }

      if (!res.ok) {
        let errData;
        try { errData = await res.json(); } catch { errData = {}; }
        if (res.status === 429 && errData.limitReached) {
          setStatus({ type: "err", msg: errData.error });
          setLoading(false);
          return;
        }
        throw new Error(errData.error || `Erro na API: ${res.status}`);
      }

      // Atualiza contador local após geração bem-sucedida
      setGenUsedToday(prev => prev + 1);

      let parsed;
      try {
        const raw = await res.json();
        // Dev response: { cards, logs, elapsed } — normal response: [...]
        if (raw && !Array.isArray(raw) && Array.isArray(raw.cards)) {
          parsed = raw.cards;
          if (raw.logs) setDevLogs({ endpoint: "generate", logs: raw.logs, elapsed: raw.elapsed, ts: Date.now() });
        } else {
          parsed = raw;
        }
      } catch {
        throw new Error("Resposta inválida da IA. Tente novamente.");
      }

      if (!Array.isArray(parsed) || parsed.length === 0) {
        setStatus({ type: "err", msg: "Texto insuficiente para gerar cards jurídicos." });
        setLoading(false);
        return;
      }

      const nc = parsed
        .map(item => ({
          front:    (item.frente || "").trim(),
          back:     (item.verso_resposta || "").trim(),
          citation: (item.verso_fundamentacao || "").trim(),
          materia:    mat,
          submateria: genSubmateria,
          id: mkId(),
          createdAt: new Date().toISOString(),
        }))
        .filter(c => c.front.length > 10 && c.back.length > 5);

      if (!nc.length) {
        setStatus({ type: "err", msg: "Não foi possível gerar cards. Tente novamente." });
        setLoading(false);
        return;
      }

      const updated = [...cards, ...nc];
      setCards(updated);
      persist({ cards: updated });
      setStatus({ type: "ok", count: nc.length, mat, sub: genSubmateria });
      setInput("");
      setTimeout(() => setStatus(null), 8000);

    } catch (err) {
      clearTimeout(timer);
      setStatus({ type: "err", msg: err.message || "Erro ao gerar." });
    }
    setLoading(false);
  }, [input, loading, genMateria, derivedMaterias, genSubmateria, derivedSubcatMap, cards, persist, setCards]);

  const handleSaveCard = useCallback((updated) => {
    updateCard(updated);
    setEditingCard(null);
    setShowManualCreate(false);

    if (!cards.find((c) => c.id === updated.id)) {
      setStatus({ type: "ok", count: 1, msg: "1 card adicionado à sua coleção" });
      setTimeout(() => setStatus(null), 3000);
    }
  }, [updateCard, cards]);

  // ── Caderno: extrair artigo principal de um dispositivo ──
  const extractArticle = useCallback((dispositivo) => {
    if (!dispositivo) return { artigo: "Desconhecido", lei: "" };

    // Matches "Art. 155", "Art. 5º", "Art. 121-A" etc.
    const m = dispositivo.match(/Art\.?\s*(\d+[\w\-°º]*)/i);
    const artigo = m ? `Art. ${m[1]}` : dispositivo.slice(0, 40);

    // Try to extract the law name after a dash or from common patterns
    const leiMatch =
      dispositivo.match(/\b(C[PF]|CC|CDC|CLT|CF|CTN|CPC|CPP|ECA|LCP|LEP|CP|LINDB)\b/i) ||
      dispositivo.match(/Lei\s*(?:n[.ºo°]?\s*)?[\d.]+/i);
    const lei = leiMatch ? leiMatch[0] : "";

    return { artigo, lei };
  }, []);

  // ── Caderno: salvar explicação — abre modal para editar antes de confirmar ──
  const handleSaveToCaderno = useCallback((item, idx) => {
    const { artigo, lei } = extractArticle(item.dispositivo);
    const materia = (genMateria || "").trim() || "Geral";
    const categoria = (genSubmateria || "").trim();

    setCadernoSaveModal({
      item: { ...item },
      artigo,
      lei,
      materia,
      categoria,
      idx,
    });
  }, [extractArticle, genMateria, genSubmateria]);

  // ── Caderno: confirmar salvar (chamado do modal) ──
  const handleConfirmSaveToCaderno = useCallback((data) => {
    const { item, artigo, lei, materia, categoria } = data;
    const dispositivo = item.dispositivo || "";

    const normalizedExp = {
      explicacao: item.explicacao || "",
      exemplos: item.exemplos ?? [],
      jurisprudencia: item.jurisprudencia ?? item.jurisprudencias ?? "",
      pena: item.pena ?? null,
      fundamentacao: item.fundamentacao ?? "",
    };

    setCaderno(prev => {
      const updated = JSON.parse(JSON.stringify(prev));

      // Find or create the page for this materia
      let page = updated.find(p => p.materia === materia);
      if (!page) {
        page = { id: mkId(), materia, blocos: [], createdAt: new Date().toISOString() };
        updated.push(page);
      }

      const normalizedLei = (lei || "").trim();

      // Find or create the bloco for this article and law.
      // Same artigo in different leis must stay separated.
      let bloco = page.blocos.find(b => b.artigo === artigo && (b.lei?.trim() || "") === normalizedLei);

      if (!bloco) {
        bloco = {
          id: mkId(),
          artigo,
          titulo: "",
          categoria: categoria?.trim() || "",
          lei: normalizedLei,
          explicacoes: [],
          cardIds: [],
          anotacao: "",
          createdAt: new Date().toISOString(),
        };
        page.blocos.push(bloco);
      } else if (!bloco.categoria && categoria?.trim()) {
        bloco.categoria = categoria.trim();
      }

      // Check for duplicate dispositivo
      const existing = bloco.explicacoes.find(e => e.dispositivo === dispositivo);

      if (existing) {
        // Open dedup modal instead of saving directly
        setCadernoDedupModal({
          materia,
          artigo,
          dispositivo,
          resultItemId: item.id,
          existingExp: existing,
          newExp: {
            id: mkId(),
            dispositivo,
            ...normalizedExp,
            savedAt: new Date().toISOString(),
          },
        });
        return prev; // don't update yet
      }

      // No duplicate — add new explicacao
      bloco.explicacoes.push({
        id: mkId(),
        dispositivo,
        ...normalizedExp,
        savedAt: new Date().toISOString(),
      });

      persist({ caderno: updated });
      return updated;
    });

    setCadernoSaveModal(null);
  }, [persist]);

  // ── Caderno: resolver DEDUP (user picks which explanation to keep) ──
  const handleDedupResolve = useCallback((keepNew) => {
    if (!cadernoDedupModal) return;

    const { materia, artigo, existingExp, newExp } = cadernoDedupModal;

    setCaderno(prev => {
      const updated = JSON.parse(JSON.stringify(prev));
      const page = updated.find(p => p.materia === materia);
      if (!page) return prev;

      const bloco = page.blocos.find(b => b.artigo === artigo);
      if (!bloco) return prev;

      if (keepNew) {
        // Replace existing with new
        const idx = bloco.explicacoes.findIndex(e => e.id === existingExp.id);
        if (idx >= 0) bloco.explicacoes[idx] = newExp;
      }
      // If keepNew is false, we just discard the new one (keep existing)

      persist({ caderno: updated });
      return updated;
    });

    setCadernoDedupModal(null);
  }, [cadernoDedupModal, persist]);

  // Lei Seca explain feature removed.

  // ── Caderno: gerar flashcards a partir de artigo salvo ────────────────────
  const handleGenerateFromCadernoBloco = useCallback(async (explicacoes, materia, categoria = "") => {
    if (!explicacoes || !explicacoes.length || loading) return;
    setLoading(true); setStatus(null);
    const exemplosText = (e) => Array.isArray(e) && e.length
      ? e.map((ex, idx) => `Exemplo ${idx + 1}: ${ex}`).join("\n")
      : "";
    const explanationText = explicacoes.map((item, idx) => [
      `BLOCO ${idx + 1}`,
      `DISPOSITIVO:\n${item.dispositivo || ""}`,
      item.fundamentacao ? `FUNDAMENTAÇÃO:\n${item.fundamentacao}` : "",
      item.explicacao ? `EXPLICAÇÃO:\n${item.explicacao}` : "",
      exemplosText(item.exemplos) ? `EXEMPLOS:\n${exemplosText(item.exemplos)}` : "",
      item.jurisprudencia ? `JURISPRUDÊNCIA:\n${item.jurisprudencia}` : "",
    ].filter(Boolean).join("\n\n")).join("\n\n---\n\n");
    const mat = (materia || "").trim() || "Geral";
    const sub = (categoria || "").trim();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      let res;
      try {
        res = await fetch("/api/generate", {
          method: "POST", signal: ctrl.signal, credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ payload: explanationText, subject: mat, subcats: sub ? [sub] : [], sourceType: "explanation_bundle" }),
        });
        clearTimeout(timer);
      } catch (err) {
        clearTimeout(timer);
        if (err.name === "AbortError") throw new Error("Tempo limite (90s).");
        throw err;
      }
      if (!res.ok) {
        let errData; try { errData = await res.json(); } catch { errData = {}; }
        if (res.status === 429 && errData.limitReached) {
          setStatus({ type: "err", msg: errData.error });
          setLoading(false); return;
        }
        throw new Error(errData.error || `Erro na API: ${res.status}`);
      }
      setGenUsedToday(prev => prev + 1);
      let parsed;
      try {
        const raw = await res.json();
        parsed = (raw && !Array.isArray(raw) && Array.isArray(raw.cards)) ? raw.cards : raw;
      } catch { throw new Error("Resposta inválida."); }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        setStatus({ type: "err", msg: "Não foi possível gerar cards." });
        setLoading(false); return;
      }
      const nc = parsed
        .map(item => ({
          front: (item.frente || "").trim(), back: (item.verso_resposta || "").trim(),
          citation: (item.verso_fundamentacao || "").trim(),
          materia: mat, submateria: sub, id: mkId(), createdAt: new Date().toISOString(),
        }))
        .filter(c => c.front.length > 10 && c.back.length > 5);
      if (!nc.length) {
        setStatus({ type: "err", msg: "Não foi possível gerar cards." });
        setLoading(false); return;
      }
      const updated = [...cards, ...nc];
      setCards(updated); persist({ cards: updated });
      setStatus({ type: "ok", count: nc.length });
    } catch (err) {
      clearTimeout(timer);
      setStatus({ type: "err", msg: err.message || "Erro ao gerar." });
    }
    setLoading(false);
  }, [loading, cards, persist, setCards]);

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
  }, [handleRate, streak, persist, dailyGoal]);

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
    [statsLastGoalEdit, persist]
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
  }, [persist, cards, setCards]);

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
  }, [persist, cards, setFocusQueue]);

  const filteredCards = useMemo(
    () => cards.filter((c) => {
      const mM = filterMateria === "Todas" || c.materia === filterMateria;
      const mS = filterSub === "Todas" || (c.submateria || "") === (filterSub === "Todas" ? "" : filterSub);

      const lastKey = c.reviewHistory?.length
        ? c.reviewHistory[c.reviewHistory.length - 1].key
        : null;

      const mR = filterPerf === "todas" ? true
        : filterPerf === "novo"     ? !c.reviewHistory?.length
        : filterPerf === "pendente" ? !c.nextReview || c.nextReview <= todayLocal()
        : lastKey === filterPerf;

      return mM && mS && mR;
    }),
    [cards, filterMateria, filterSub, filterPerf]
  );

  // Reset to page 0 when filters change
  const prevFilterRef = useRef({ filterMateria, filterSub, filterPerf });

  if (prevFilterRef.current.filterMateria !== filterMateria ||
      prevFilterRef.current.filterSub !== filterSub ||
      prevFilterRef.current.filterPerf !== filterPerf) {
    prevFilterRef.current = { filterMateria, filterSub, filterPerf };
    if (cardPage !== 0) setCardPage(0);
  }

  const pagedCards = useMemo(
    () => filteredCards.slice(0, (cardPage + 1) * CARDS_PER_PAGE),
    [filteredCards, cardPage]
  );

  // Colunas fixas: 4 no desktop, 1 no mobile
  const cols = isMobile ? 1 : 4;

  // Estilos que dependem de C e isMobile — memoizados para não criar objetos novos a cada render

  const secLbl = useMemo(() => ({ ...ST.secLblBase, color: C.textFaint }), [C]);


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
        <FocusMode queue={focusQueue} onClose={() => setFocusQueue(null)} onRate={handleRateWithStreak} onSessionEnd={handleSessionEnd} onFlag={handleFlag} cards={cards} C={C} dark={dark} isMobile={isMobile} />
      )}
      {/* ALTERAÇÃO 9: passa allMaterias e allSubcatMap para os modais */}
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
          onLogout={() => { localStorage.removeItem('authToken'); localStorage.removeItem('keyType'); localStorage.removeItem('genExpiresAt'); localStorage.removeItem('activatedKey'); localStorage.removeItem('activation_skipped'); setAuthToken(null); setUser(null); setActivatedKey(null); setGenExpiresAt(null); setFeatureFlags({}); setShowConta(false); }}
          C={C} />
      )}

      {/* ── Modal: Salvar no Caderno (editar antes de confirmar) ── */}
      {cadernoSaveModal && (
        <ModalBase title="Salvar no Caderno" labelId="caderno-save-title" onClose={() => setCadernoSaveModal(null)} C={C} maxWidth="480px"
          footer={<>
            <button onClick={() => setCadernoSaveModal(null)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.6rem 1.2rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, cursor: "pointer", borderRadius: "999px" }}>Cancelar</button>
            <button
              onClick={() => {
                if (!cadernoSaveModal.artigo?.trim()) {
                  setCadernoSaveModal(prev => ({ ...prev, _artigoError: true }));
                  return;
                }
                handleConfirmSaveToCaderno(cadernoSaveModal);
              }}
              style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.6rem 1.5rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", fontWeight: 600, borderRadius: "999px" }}
            >
              📓 Confirmar
            </button>
          </>}
        >
          <div>
            <label style={{ ...ST.secLblBase, color: C.textFaint }}>Disciplina</label>
            <select
              className="custom-select"
              value={cadernoSaveModal.materia || ""}
              onChange={(e) => setCadernoSaveModal(prev => ({ ...prev, materia: e.target.value }))}
              style={{ background: C.inputBg, borderColor: C.border, color: cadernoSaveModal.materia ? C.text : C.textFaint }}
            >
              <option value="">Selecione uma disciplina</option>
              {allMaterias.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>

          <div>
            <label style={{ ...ST.secLblBase, color: C.textFaint }}>Categoria</label>
            <input value={cadernoSaveModal.categoria || ""} onChange={(e) => setCadernoSaveModal(prev => ({ ...prev, categoria: e.target.value }))}
              placeholder="Opcional"
              list="caderno-save-sub-list"
              style={{ width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.5rem 0.75rem", fontSize: "0.84rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "12px", boxSizing: "border-box" }} />
            <datalist id="caderno-save-sub-list">
              {(derivedSubcatMap[cadernoSaveModal.materia] || []).map(s => <option key={s} value={s} />)}
            </datalist>
          </div>

          <div>
            <label style={{ ...ST.secLblBase, color: C.textFaint }}>Artigo</label>
            <input value={cadernoSaveModal.artigo || ""} onChange={(e) => setCadernoSaveModal(prev => ({ ...prev, artigo: e.target.value, _artigoError: false }))}
              style={{ width: "100%", background: C.inputBg, border: `1px solid ${cadernoSaveModal._artigoError ? C.red : C.border}`, color: C.text, padding: "0.5rem 0.75rem", fontSize: "0.84rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "12px", boxSizing: "border-box" }}
            />
            {cadernoSaveModal._artigoError && <div style={{ fontSize: "0.65rem", color: C.red, marginTop: "0.2rem", fontFamily: "'Inter', sans-serif" }}>Artigo é obrigatório</div>}
          </div>

          <div>
            <label style={{ ...ST.secLblBase, color: C.textFaint }}>Legislação</label>
            <input placeholder="Opcional" value={cadernoSaveModal.lei || ""} onChange={(e) => setCadernoSaveModal(prev => ({ ...prev, lei: e.target.value }))}
              style={{ width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.5rem 0.75rem", fontSize: "0.84rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "12px", boxSizing: "border-box" }} />
          </div>

          <div style={{ padding: "0.7rem 0.9rem", background: C.surface, borderRadius: "10px", borderLeft: `3px solid ${C.goldMid}`, fontSize: "0.78rem", lineHeight: 1.7, color: C.textMid, fontFamily: "'Lora', Georgia, serif", fontStyle: "italic" }}
            dangerouslySetInnerHTML={{ __html: safeHtml(cadernoSaveModal.item?.dispositivo || '') }}
          />
        </ModalBase>
      )}

      {/* ── Modal: DEDUP — explicação duplicada detectada ── */}
      {cadernoDedupModal && (
        <ModalBase title="Explicação duplicada" labelId="caderno-dedup-title" onClose={() => setCadernoDedupModal(null)} C={C} maxWidth="560px">
          <div style={{ fontSize: "0.78rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.6, marginBottom: "0.5rem" }}>
            Já existe uma explicação para <strong style={{ color: C.text }}>{cadernoDedupModal.dispositivo}</strong> no artigo <strong style={{ color: C.text }}>{cadernoDedupModal.artigo}</strong>. Qual deseja manter?
          </div>
          <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "1fr 1fr" }}>
            <div style={{ padding: "0.9rem", background: C.card, border: `1px solid ${C.border}`, borderRadius: "12px", fontSize: "0.78rem", lineHeight: 1.7, color: C.text, maxHeight: "200px", overflowY: "auto" }}>
              <div style={{ fontSize: "0.5rem", letterSpacing: "0.1em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginBottom: "0.3rem" }}>Existente</div>
              <div dangerouslySetInnerHTML={{ __html: safeHtml(cadernoDedupModal.existingExp.explicacao || "") }} />
            </div>
            <div style={{ padding: "0.9rem", background: C.card, border: `1.5px solid ${C.goldMid}`, borderRadius: "12px", fontSize: "0.78rem", lineHeight: 1.7, color: C.text, maxHeight: "200px", overflowY: "auto" }}>
              <div style={{ fontSize: "0.5rem", letterSpacing: "0.1em", textTransform: "uppercase", color: C.gold, fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginBottom: "0.3rem" }}>Nova</div>
              <div dangerouslySetInnerHTML={{ __html: safeHtml(cadernoDedupModal.newExp.explicacao || "") }} />
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "center", gap: "0.6rem", marginTop: "0.5rem" }}>
            <button onClick={() => handleDedupResolve(false)} style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.textDim, padding: "0.6rem 1.2rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "999px", fontWeight: 500 }}>Manter existente</button>
            <button onClick={() => handleDedupResolve(true)} style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.6rem 1.2rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "999px", fontWeight: 600 }}>Usar nova</button>
          </div>
        </ModalBase>
      )}

      {showArchive && (
        <div style={{ position: "fixed", inset: 0, zIndex: 500, display: "flex", justifyContent: "flex-end" }} onClick={() => setShowArchive(false)}>
          <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.5)" }} />
          <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
            style={{ position: "relative", width: isMobile ? "92vw" : "420px", height: "100vh", background: C.bg, boxShadow: "-8px 0 32px rgba(0,0,0,0.15)", overflowY: "auto", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "1.1rem 1.4rem", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", background: C.surface, flexShrink: 0 }}>
              <div>
                <div style={{ fontSize: "0.92rem", color: C.text, fontWeight: 600 }}>Arquivo</div>
                <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.06em", marginTop: "0.1rem" }}>{archived.length} card{archived.length !== 1 ? "s" : ""}</div>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                {archived.length > 0 && <button onClick={clearArchive} style={{ background: "none", border: "1px solid rgba(220,38,38,0.3)", color: C.red, padding: "0.32rem 0.7rem", fontSize: "0.68rem", cursor: "pointer", fontFamily: "'Inter', sans-serif", borderRadius: "999px" }}>Excluir tudo</button>}
                <button onClick={() => setShowArchive(false)} style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.textFaint, padding: "0.35rem 0.6rem", fontSize: "0.85rem", cursor: "pointer", borderRadius: "10px" }}>✕</button>
              </div>
            </div>
            <div style={{ padding: "1rem", flex: 1 }}>
              {archived.length === 0
                ? <div style={{ textAlign: "center", padding: "3rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>Nenhum card arquivado.</div>
                : archived.map((card) => <ArchivedCard key={card.id} card={card} onRestore={restoreCard} onDelete={deleteArchived} C={C} />)}
            </div>
          </div>
        </div>
      )}

      <div style={{ height: "3px", background: `linear-gradient(90deg,${C.gold},${C.goldLight},${C.gold})` }} />
      <Header isMobile={isMobile} C={C} canAccessBeta={canAccessBeta} archived={archived} setShowArchive={setShowArchive} setShowConta={setShowConta} dark={dark} toggleDark={toggleDark} />

      <NavTabs activeTab={activeTab} setActiveTab={setActiveTab} cardsLength={cards.length} isMobile={isMobile} C={C} />

      <main style={{ padding: isMobile ? "1rem" : "1.4rem", maxWidth: "1400px", margin: "0 auto" }}>

        {activeTab === "cards" && (
          <div className="tab-fade" key="cards">
            {/* ── SEÇÃO SUPERIOR: Geração de Cards ── */}
            <div style={{ marginBottom: "0" }}>
              <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard }}>
                <div style={{ display: "flex", gap: "1rem", flexDirection: isMobile ? "column" : "row", alignItems: "stretch" }}>
                {/* ── Coluna esquerda (70%): textarea ── */}
                <div style={{ flex: isMobile ? "1 1 auto" : "1 1 0", minWidth: 0, display: "flex", flexDirection: "column" }}>
                    <div className="section-eyebrow" style={{ marginBottom: "0.6rem" }}>📝 Conteúdo</div>
                      <label htmlFor="gen-input" style={secLbl}>Cole o conteúdo para gerar flashcards</label>
                    <textarea id="gen-input" value={input} onChange={(e) => setInput(e.target.value)}
                      placeholder={"Cole aqui:\n• Uma questão comentada\n• Um artigo de lei\n• Um texto doutrinário"}
                      style={{ width: "100%", minHeight: isMobile ? "90px" : "120px", maxHeight: "200px", overflowY: "auto", flex: 1, background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.85rem", fontSize: "0.82rem", fontFamily: "'Lora', Georgia, serif", lineHeight: 1.75, resize: "none", outline: "none", boxSizing: "border-box", borderRadius: "12px", transition: "border-color 0.2s" }}
                      onFocus={handleInputFocus} onBlur={handleInputBlur} />
                </div>

                {/* ── Separador vertical / horizontal ── */}
                <div style={{ width: isMobile ? "100%" : "1px", height: isMobile ? "1px" : "auto", background: C.border, flexShrink: 0 }} />

                {/* ── Coluna direita (30%): campos + botões ── */}
                <div style={{ flex: isMobile ? "1 1 auto" : "0 0 30%", maxWidth: "320px", minWidth: 0, display: "flex", flexDirection: "column" }}>
                    <div className="section-eyebrow" style={{ marginBottom: "0.6rem" }}>⚡ Gerar Flashcards</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", flex: 1 }}>
                      <div>
                        <label style={secLbl}>Disciplina</label>
                        <select
                          className="custom-select"
                          value={genMateria}
                          onChange={(e) => setGenMateria(e.target.value)}
                          style={{ background: C.inputBg, borderColor: C.border, color: genMateria ? C.text : C.textFaint }}
                          onFocus={handleInputFocus} onBlur={handleInputBlur}
                        >
                          <option value="">Selecione uma disciplina</option>
                          {ramoOptions.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </div>
                      <div>
                        <label style={secLbl}>Categoria</label>
                        <input value={genSubmateria} onChange={(e) => setGenSubmateria(e.target.value)} placeholder="Ex: Contratos..."
                          style={{ ...textInpSt, width: "100%" }}
                          onFocus={handleInputFocus} onBlur={handleInputBlur} />
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", marginTop: "auto" }}>
                        <button
                          onClick={handleGenerate}
                          disabled={loading || !input.trim()}
                          type="button"
                          className="btn-action"
                          style={{
                            height: "38px",
                            background: loading || !input.trim() ? "#c8c0a8" : "transparent",
                            color: loading || !input.trim() ? "#888" : C.gold,
                            border: loading || !input.trim() ? "none" : `1.5px solid ${C.gold}`,
                            cursor: loading || !input.trim() ? "not-allowed" : "pointer",
                            fontFamily: "'Inter', sans-serif", fontWeight: "bold", borderRadius: "10px",
                            display: "flex", alignItems: "center", justifyContent: "center",
                            gap: "0.45rem", fontSize: "0.78rem", letterSpacing: "0.08em",
                            textTransform: "uppercase", whiteSpace: "nowrap", width: "100%",
                            transition: "background 0.2s, color 0.2s, border-color 0.2s",
                          }}
                        >
                          ⚡ Gerar Flashcards
                        </button>
                        {generateEstimate && (
                          <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center" }}>
                            tempo estimado: {generateEstimate}
                          </div>
                        )}
                        <button
                          onClick={() => setShowManualCreate(true)}
                          style={{
                            background: "transparent", color: C.textDim, border: `1px solid ${C.border}`,
                            padding: "0 0.9rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif",
                            cursor: "pointer", borderRadius: "10px", display: "flex", alignItems: "center",
                            gap: "0.35rem", whiteSpace: "nowrap", height: "34px", width: "100%", justifyContent: "center",
                          }}
                        >
                          <Icons.Plus color={C.textDim} size={12} /> Adicionar Manualmente
                        </button>
                        {keyType !== "dev" && (() => {
                          const lim = keyType === "paid" ? 30 : keyType === "test" ? 50 : 3;
                          const remaining = Math.max(0, lim - (genUsedToday ?? 0));
                          if (remaining === 0) return (
                            <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center", lineHeight: 1.5 }}>
                              Limite atingido · <span style={{ color: C.gold }}>crie manualmente à vontade ✏️</span>
                            </div>
                          );
                          return (
                            <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center" }}>
                              {remaining} {remaining === 1 ? "geração disponível" : "gerações disponíveis"} hoje
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              {/* Status messages */}
              {loading && (
                <div style={{ marginTop: "0.85rem", padding: "0.9rem 1.1rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "12px", display: "flex", alignItems: "center", gap: "0.85rem" }}>
                  <div style={{ width: "18px", height: "18px", border: `2px solid ${C.border}`, borderTop: `2px solid ${C.goldMid}`, borderRadius: "50%", animation: "spin 0.8s linear infinite", flexShrink: 0 }} />
                  <span style={{ fontSize: "0.84rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.5 }}>
                    Seus flashcards estão sendo gerados, por favor aguarde...
                  </span>
                </div>
              )}

              {!loading && status?.type === "ok" && (
                <div style={{ marginTop: "0.85rem", padding: "0.9rem 1.1rem", background: C.green + "18", border: `1.5px solid ${C.green}`, borderRadius: "12px", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <span style={{ fontSize: "1.25rem", lineHeight: 1, flexShrink: 0 }}>✅</span>
                  <div>
                    <div style={{ fontSize: "0.88rem", color: C.green, fontFamily: "'Inter', sans-serif", fontWeight: "bold" }}>
                      {status.count} card{status.count > 1 ? "s" : ""} adicionado{status.count > 1 ? "s" : ""} à sua coleção
                    </div>
                    {(status.mat || status.sub) && (
                      <div style={{ fontSize: "0.7rem", color: C.textDim, fontFamily: "'Inter', sans-serif", marginTop: "0.18rem" }}>
                        {status.mat}{status.sub ? ` · ${status.sub}` : ""}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!loading && status?.type === "err" && (
                <div style={{ marginTop: "0.75rem", padding: "0.7rem 1rem", background: C.red + "14", border: `1px solid ${C.red}`, borderRadius: "10px", fontSize: "0.8rem", fontFamily: "'Inter', sans-serif", color: C.red }}>
                  {status.msg}
                </div>
              )}
            </div>

            {/* ── Divisor assimétrico ── */}
            <div style={{ position: "relative", margin: "1.5rem 0", height: "1px" }}>
              <div style={{ position: "absolute", left: 0, right: "60%", height: "1px", background: `linear-gradient(90deg, transparent, ${C.goldMid})` }} />
              <div style={{ position: "absolute", left: "40%", right: 0, height: "1px", background: `linear-gradient(90deg, ${C.goldMid}, transparent)` }} />
              <div style={{ position: "absolute", left: "50%", top: "-3px", transform: "translateX(-50%)", width: "7px", height: "7px", borderRadius: "50%", background: C.goldMid }} />
            </div>

            {/* ── SEÇÃO INFERIOR: Lista de Cards ── */}
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", gap: "0.6rem", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.58rem", letterSpacing: "0.12em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>{filteredCards.length} card{filteredCards.length !== 1 ? "s" : ""}</span>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <SmartFilter materias={derivedMaterias} subcatMap={derivedSubcatMap} filterMateria={filterMateria} setFilterMateria={setFilterMateria} filterSub={filterSub} setFilterSub={setFilterSub} filterPerf={filterPerf} setFilterPerf={setFilterPerf} C={C} isMobile={isMobile} />
                </div>
              </div>
              {filterMateria !== "Todas" && (derivedSubcatMap[filterMateria] || []).length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "0.9rem", paddingBottom: "0.7rem", borderBottom: `1px solid ${C.divider}` }}>
                  <span style={{ fontSize: "0.52rem", letterSpacing: "0.12em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", alignSelf: "center", marginRight: "0.2rem" }}>Sub:</span>
                  {["Todas", ...(derivedSubcatMap[filterMateria] || [])].map((s) => (
                    <button key={s} onClick={() => setFilterSub(s)} aria-pressed={filterSub === s}
                      style={{ background: filterSub === s ? C.goldMid : C.surface, border: `1px solid ${filterSub === s ? C.goldMid : C.border}`, color: filterSub === s ? "#fff" : C.textDim, padding: "0.22rem 0.55rem", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "20px" }}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {filteredCards.length === 0 ? (
                <div style={{ textAlign: "center", padding: "3rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>
                  {cards.length === 0 ? (
                    <div style={{ marginBottom: "0.5rem" }}>Nenhum card criado ainda. Use a área acima para gerar.</div>
                  ) : "Nenhum card encontrado."}
                </div>
              ) : (
                <>
                  <div className="card-grid" style={{ display: "grid", gridTemplateColumns: `repeat(${cols},1fr)`, gap: "1rem", alignItems: "start" }}>
                    {pagedCards.map((card) => (
                      <FlashCard key={card.id} card={card} onArchive={archiveCard} onChangeMateria={changeMateria} onEdit={setEditingCard} onFlag={handleFlag} C={C} allMaterias={derivedMaterias} allSubcatMap={derivedSubcatMap} />
                    ))}
                  </div>
                  {filteredCards.length > pagedCards.length && (
                    <div style={{ textAlign: "center", marginTop: "1.2rem" }}>
                      <button
                        onClick={() => setCardPage(p => p + 1)}
                        style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.55rem 1.4rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "10px" }}
                      >
                        Carregar mais ({filteredCards.length - pagedCards.length} restantes)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {activeTab === "estudar" && (
          <div className="tab-fade" key="estudar">
            {/* ── Seção Estudar Flashcards ── */}
            <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard }}>
              {/* Section label */}
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontFamily: "'Inter', sans-serif", fontSize: "0.62rem", letterSpacing: "0.12em", color: C.gold, textTransform: "uppercase", fontWeight: 700, marginBottom: "0.75rem" }}>
                <span style={{ display: "inline-block", width: "6px", height: "6px", borderTop: `1.5px solid ${C.gold}`, borderRight: `1.5px solid ${C.gold}`, transform: "rotate(45deg)", flexShrink: 0 }} />
                Estudar Flashcards
              </div>

              {(() => {
                const QTDS = [
                  { label: "10",   value: 10 },
                  { label: "20",   value: 20 },
                  { label: "50",   value: 50 },
                  { label: "Todos", value: "all" },
                ];
                const MODES = [
                  { key: "due",     label: "Inéditos",    count: studyDue,          badge: "New",          badgeBg: "#1A6FD4",          badgeColor: "#fff" },
                  { key: "flagged", label: "Sinalizados", count: flaggedCnt,         badge: "Para revisar", badgeBg: `${C.gold}22`,      badgeColor: C.gold },
                  { key: "all",     label: "Todos",       count: studyPool.length,   badge: "Completo",     badgeBg: C.surface,          badgeColor: C.textDim },
                ];
                const isEmpty =
                  (studyFilter === "due"     && studyDue === 0)    ||
                  (studyFilter === "flagged" && flaggedCnt === 0)   ||
                  (studyFilter === "all"     && studyPool.length === 0);
                const filterText = [
                  studyMateria !== "Todas" ? (studySub !== "Todas" ? studySub : studyMateria) : null,
                  studyPerf !== "todas" ? FILTER_OPTIONS.find(f => f.key === studyPerf)?.label : null,
                ].filter(Boolean).join(" · ");
                const iniciar = () => {
                  let pool = [...studyPool];
                  if (studyFilter === "due")     pool = pool.filter(c => !c.nextReview || c.nextReview <= todayLocal());
                  if (studyFilter === "flagged") pool = pool.filter(c => c.flagged);
                  if (pool.length === 0) return;
                  const q = buildQueue(pool);
                  const toStart = studyCount === "all" ? q : q.slice(0, studyCount);
                  setFocusQueue(toStart);
                };

                return (
                  <>
                    <div style={{
                      display: "flex",
                      alignItems: "stretch",
                      background: C.card,
                      border: `1px solid ${C.border}`,
                      borderRadius: "12px",
                      overflow: "visible",
                      width: "100%",
                      flexWrap: "nowrap",
                      flexDirection: isMobile ? "column" : "row",
                    }}>
                      {/* Filter column */}
                      <div style={{
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        gap: "5px",
                        padding: isMobile ? "10px 14px" : "11px 16px",
                        borderRight: isMobile ? "none" : `1px solid ${C.border}`,
                        borderBottom: isMobile ? `1px solid ${C.border}` : "none",
                        flex: isMobile ? "1 0 100%" : "0 0 auto",
                        minWidth: isMobile ? "100%" : "150px",
                        boxSizing: "border-box",
                        position: "relative",
                      }}>
                        <SmartFilter
                          materias={derivedMaterias}
                          subcatMap={derivedSubcatMap}
                          filterMateria={studyMateria}
                          setFilterMateria={setStudyMateria}
                          filterSub={studySub}
                          setFilterSub={setStudySub}
                          filterPerf={studyPerf}
                          setFilterPerf={setStudyPerf}
                          C={C}
                          isMobile={isMobile}
                          dropdownAlign="left"
                          compact
                        />
                        {filterText && (
                          <div style={{
                            fontSize: "0.7rem",
                            color: C.gold,
                            fontFamily: "'Inter', sans-serif",
                            fontWeight: 500,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            maxWidth: "100%",
                          }}>{filterText}</div>
                        )}
                      </div>

                      {/* Mode tabs */}
                      {MODES.map((m) => {
                        const active = studyFilter === m.key;
                        return (
                          <div
                            key={m.key}
                            onClick={() => setStudyFilter(m.key)}
                            role="button"
                            aria-pressed={active}
                            style={{
                              flex: isMobile ? "1 0 100%" : 1,
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                              padding: isMobile ? "12px 10px" : "16px 20px",
                              cursor: "pointer",
                              position: "relative",
                              borderRight: isMobile ? "none" : `1px solid ${C.border}`,
                              borderBottom: isMobile ? `1px solid ${C.border}` : "none",
                              background: active ? `${C.gold}12` : "transparent",
                              transition: "background 0.15s",
                              userSelect: "none",
                              boxSizing: "border-box",
                              borderRadius: "0",
                            }}>
                            {active && <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: "3px", background: C.gold }} />}
                            <div style={{
                              fontFamily: "'Lora', 'Georgia', serif",
                              fontSize: isMobile ? "1.5rem" : "1.9rem",
                              fontWeight: 400,
                              color: active ? C.gold : C.text,
                              lineHeight: 1,
                              minWidth: isMobile ? "28px" : "38px",
                              transition: "color 0.15s",
                            }}>{m.count}</div>
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                              <span style={{
                                fontSize: "0.58rem",
                                letterSpacing: "0.1em",
                                textTransform: "uppercase",
                                color: active ? C.goldMid : C.textDim,
                                fontFamily: "'Inter', sans-serif",
                                fontWeight: 600,
                                transition: "color 0.15s",
                              }}>{m.label}</span>
                              <span style={{
                                display: "inline-flex",
                                alignItems: "center",
                                fontSize: "0.58rem",
                                letterSpacing: "0.04em",
                                textTransform: "uppercase",
                                padding: "2px 7px",
                                borderRadius: "20px",
                                fontFamily: "'Inter', sans-serif",
                                fontWeight: 600,
                                background: m.badgeBg,
                                color: m.badgeColor,
                                width: "fit-content",
                                whiteSpace: "nowrap",
                              }}>{m.badge}</span>
                            </div>
                          </div>
                        );
                      })}

                      {/* Session controls */}
                      <div style={{
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        gap: "9px",
                        padding: isMobile ? "14px" : "13px 18px",
                        flex: isMobile ? "1 0 100%" : "0 0 auto",
                        minWidth: isMobile ? "100%" : "210px",
                        boxSizing: "border-box",
                        borderBottom: "none",
                        borderRadius: "0 12px 12px 0",
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "5px", flexWrap: "nowrap" }}>
                          <span style={{ fontSize: "0.52rem", letterSpacing: "0.1em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginRight: "2px", whiteSpace: "nowrap" }}>Sessão</span>
                          {QTDS.map((q) => {
                            const active = studyCount === q.value;
                            return (
                              <button key={String(q.value)} onClick={() => setStudyCount(q.value)}
                                style={{
                                  fontFamily: "'Georgia', serif",
                                  fontSize: "0.72rem",
                                  color: active ? "#fff" : C.textDim,
                                  background: active ? C.gold : C.surface,
                                  border: `1px solid ${active ? C.gold : C.border}`,
                                  borderRadius: "20px",
                                  padding: "3px 9px",
                                  cursor: "pointer",
                                  transition: "all 0.15s",
                                  whiteSpace: "nowrap",
                                }}>{q.label}</button>
                            );
                          })}
                        </div>
                        <button onClick={iniciar} disabled={isEmpty}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "8px",
                            background: isEmpty ? C.surface : C.gold,
                            color: isEmpty ? C.textFaint : "#fff",
                            border: isEmpty ? `1px solid ${C.border}` : "none",
                            borderRadius: "8px",
                            padding: "9px 0",
                            fontFamily: "'Georgia', serif",
                            fontSize: "0.72rem",
                            letterSpacing: "0.12em",
                            textTransform: "uppercase",
                            cursor: isEmpty ? "not-allowed" : "pointer",
                            width: "100%",
                            transition: "background 0.15s",
                            boxShadow: isEmpty ? "none" : "0 2px 8px rgba(0,0,0,0.18)",
                          }}>
                          <svg width="10" height="10" viewBox="0 0 11 11" fill="none" style={{ flexShrink: 0 }}>
                            <polygon points="2,1 10,5.5 2,10" fill={isEmpty ? C.textFaint : "#fff"} />
                          </svg>
                          Iniciar sessão
                        </button>
                      </div>
                    </div>

                    {studyFilter === "due" && studyDue === 0 && (
                      <div style={{ marginTop: "0.75rem", padding: "0.75rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "10px", textAlign: "center", fontFamily: "'Inter', sans-serif", fontSize: "0.78rem", color: C.green }}>✓ Nenhum card inédito!</div>
                    )}
                    {studyFilter === "flagged" && flaggedCnt === 0 && (
                      <div style={{ marginTop: "0.75rem", padding: "0.75rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "10px", textAlign: "center", fontFamily: "'Inter', sans-serif", fontSize: "0.78rem", color: C.textFaint }}>Nenhum card sinalizado neste filtro.</div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {activeTab === "cadernos" && (
          <div className="tab-fade" key="cadernos">
            <CadernoView caderno={caderno} setCaderno={setCaderno} persist={persist} C={C} isMobile={isMobile} safeHtml={safeHtml}
              onGenerateFlashcards={handleGenerateFromCadernoBloco} genLoading={loading} genStatus={status} allMaterias={allMaterias} allSubcatMap={derivedSubcatMap} />
          </div>
        )}

        {activeTab === "stats" && (
          <Suspense fallback={<div style={{ padding: "2rem", textAlign: "center", color: "#8a7455", fontFamily: "'Inter', sans-serif", fontSize: "0.8rem" }}>Carregando estatísticas...</div>}>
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
            style={{
              position: "fixed",
              bottom: canAccessBeta && devLogs ? "4.5rem" : "1rem",
              right: "1rem",
              zIndex: 900,
              width: "36px", height: "36px", borderRadius: "50%",
              background: C.surface, border: `1px solid ${C.border}`,
              color: C.textDim, cursor: "pointer", fontSize: "1rem",
              display: "flex", alignItems: "center", justifyContent: "center",
              boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
            }}
            title="Voltar ao topo"
          >
            ↑
          </button>
        )}

        {/* ── Dev-only combined Log Panel ── */}
        {keyType === "dev" && (aiOpsSummary || devLogs) && (
          <>
            <button
              onClick={() => setShowLogsPanel(v => !v)}
              style={{
                position: "fixed", bottom: "1rem", right: "1rem", zIndex: 900,
                width: "40px", height: "40px", borderRadius: "50%",
                background: C.surface, border: `1px solid ${C.border}`,
                color: C.textDim, cursor: "pointer", fontSize: "1rem",
                display: "flex", alignItems: "center", justifyContent: "center",
                boxShadow: "0 2px 10px rgba(0,0,0,0.2)",
              }}
              title="Logs de IA e debug (dev only)"
            >
              🧾
            </button>
            {showLogsPanel && (
              <div style={{
                position: "fixed", bottom: devLogsExpanded ? "2rem" : "3.8rem", right: "1rem", zIndex: 900,
                width: isMobile ? "calc(100vw - 2rem)" : (devLogsExpanded ? "calc(100vw - 4rem)" : "460px"), maxHeight: devLogsExpanded ? "85vh" : "55vh",
                background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px",
                boxShadow: "0 6px 24px rgba(0,0,0,0.26)", overflowY: "auto",
                color: C.text,
              }}>
                <div style={{ padding: "0.65rem 0.95rem", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", background: C.surface, borderRadius: "14px 14px 0 0" }}>
                  <span style={{ fontFamily: "'Inter', sans-serif", fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.textDim }}>
                    Logs unificados
                  </span>
                  <div style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
                    <button onClick={() => setDevLogsExpanded(v => !v)} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.95rem" }} title="Expandir painel">{devLogsExpanded ? "🗗" : "🗖"}</button>
                    <button onClick={() => setDevLogsShowAll(v => !v)} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.78rem" }} title="Mostrar todos os textos">{devLogsShowAll ? "Ocultar textos" : "Mostrar tudo"}</button>
                    <button onClick={async () => {
                      try {
                        const res = await fetch('/api/metrics/reset', { method: 'POST', credentials: 'include' });
                        if (!res.ok) throw new Error('reset failed');
                        const s = await fetch('/api/metrics/summary?windowHours=24', { credentials: 'include' });
                        if (s.ok) {
                          const data = await s.json();
                          setAiOpsSummary(data);
                        } else {
                          setAiOpsSummary(null);
                        }
                      } catch {
                        setAiOpsSummary(null);
                      }
                    }} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.78rem" }} title="Zerar estatísticas">Zerar</button>
                    <button onClick={() => setShowLogsPanel(false)} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.85rem" }}>✕</button>
                  </div>
                </div>

                {aiOpsSummary && (
                  <div style={{ padding: "0.8rem 0.95rem", borderBottom: devLogs ? `1px solid ${C.divider}` : "none" }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, marginBottom: "0.45rem", color: C.text }}>Saúde IA</div>
                    <div style={{ fontSize: "0.82rem", color: C.textDim, lineHeight: 1.5 }}>
                      Generate: p50 {Math.round((aiOpsSummary?.endpoints?.generate?.p50Ms || 0) / 1000)}s · p90 {Math.round((aiOpsSummary?.endpoints?.generate?.p90Ms || 0) / 1000)}s
                    </div>
                    <div style={{ fontSize: "0.82rem", color: C.textDim, lineHeight: 1.5, marginTop: "0.3rem" }}>
                      Explain: p50 {Math.round((aiOpsSummary?.endpoints?.explain?.p50Ms || 0) / 1000)}s · p90 {Math.round((aiOpsSummary?.endpoints?.explain?.p90Ms || 0) / 1000)}s
                    </div>
                    <div style={{ marginTop: "0.75rem", fontSize: "0.7rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint }}>Providers</div>
                    <div style={{ marginTop: "0.5rem", display: "grid", gap: "0.5rem" }}>
                      {(aiOpsSummary.providers || []).slice(0, 8).map((p) => {
                        const errPct = p.errorRate == null ? null : Math.round(p.errorRate * 100);
                        const okColor = errPct == null ? C.textFaint : errPct >= 50 ? C.red : errPct >= 20 ? C.goldMid : C.green;
                        return (
                          <div key={p.provider} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", padding: "0.4rem 0", borderBottom: `1px solid ${C.divider}` }}>
                            <span style={{ fontFamily: "monospace", color: C.text }}>{p.provider}</span>
                            <span style={{ color: okColor, fontFamily: "'Inter', sans-serif", fontSize: "0.78rem" }}>
                              {errPct == null ? "n/a" : `${errPct}% erro`} · {p.attempts} tent.
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    {Array.isArray(aiOpsSummary.errorBuckets) && aiOpsSummary.errorBuckets.length > 0 && (
                      <div style={{ marginTop: "0.8rem" }}>
                        <div style={{ fontSize: "0.7rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint }}>Top erros</div>
                        <div style={{ marginTop: "0.4rem", display: "grid", gap: "0.35rem" }}>
                          {aiOpsSummary.errorBuckets.slice(0, 5).map((e) => (
                            <div key={e.errorCode} style={{ display: "flex", justifyContent: "space-between", color: C.textDim, fontSize: "0.78rem" }}>
                              <span style={{ fontFamily: "monospace" }}>{e.errorCode}</span>
                              <span>{e.count}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {devLogs && (
                  <div style={{ padding: "0.8rem 0.95rem" }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, marginBottom: "0.45rem", color: C.text }}>Depuração</div>
                    <div style={{ fontSize: "0.72rem", color: C.textDim, marginBottom: "0.75rem" }}>
                      {devLogs.endpoint.toUpperCase()} · {devLogs.logs.length} chamadas{devLogs.elapsed ? ` · ${(devLogs.elapsed / 1000).toFixed(1)}s` : ""}
                    </div>
                    {devLogs.logs.map((log, i) => (
                      <div key={i} style={{ padding: "0.55rem 0", borderBottom: i < devLogs.logs.length - 1 ? `1px solid ${C.divider}` : "none" }}>
                        <div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}>
                          <span style={{ fontSize: "0.78rem", lineHeight: 1 }}>{log.ok ? "✅" : "❌"}</span>
                          <div style={{ flex: 1 }}>
                            <div style={{ color: C.text, fontSize: "0.82rem", marginBottom: "0.15rem", display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div>
                                <span style={{ color: C.gold, fontWeight: 700 }}>{log.provider}</span>
                                <span style={{ color: C.textDim }}> · {log.model}</span>
                                {log.step && <span style={{ color: C.textDim }}> · {log.step}</span>}
                              </div>
                              <div>
                                <button onClick={() => toggleDevLogOpen(i)} style={{ background: 'none', border: 'none', color: C.textFaint, cursor: 'pointer', fontSize: '0.78rem', marginRight: '0.4rem' }}>{openDevLogMap[i] || devLogsShowAll ? 'Ocultar' : 'Ver'}</button>
                              </div>
                            </div>
                            {log.error && <div style={{ color: C.red, fontSize: "0.74rem", marginTop: "0.1rem" }}>{log.error}</div>}
                            {(devLogsShowAll || openDevLogMap[i]) && (
                              <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: '0.78rem', marginTop: '0.45rem', background: C.surface, padding: '0.6rem', borderRadius: '8px', overflowX: 'auto', maxHeight: devLogsExpanded ? '50vh' : '18vh' }}>
                                {log.raw || log.text || JSON.stringify(log, null, 2)}
                              </pre>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {!aiOpsSummary && !devLogs && (
                  <div style={{ padding: "1rem", color: C.textDim, fontSize: "0.82rem" }}>
                    Sem registros disponíveis no momento.
                  </div>
                )}
              </div>
            )}
          </>
        )}

        <div style={{ marginTop: "2.5rem", paddingTop: "1rem", borderTop: `1px solid ${C.divider}`, textAlign: "center", fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", letterSpacing: "0.1em" }}>
          criado por: mavifeco@outlook.com
        </div>
      </main>
      {showConsentBanner && consentBanner}
    </div>
  );
}
