// App.jsx - Componente principal detalhado da aplicação: controla autenticação/sessão, sincronização com API, geração/explicação por IA, gestão de flashcards e caderno de lei seca, renderização de modais/painéis e regras de UX/estado global em uma única árvore React.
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
  errRate,
  isMastered,
  isMature,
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
  /* Long label / instruction style (>3 words): serif, italic, no uppercase */
  secLblLongBase: {
    fontSize: "0.82rem",
    letterSpacing: "0",
    textTransform: "none",
    fontFamily: "'Lora', Georgia, serif",
    fontStyle: "italic",
    fontWeight: 400,
    display: "block",
    marginBottom: "0.35rem",
  },
  // Layouts flex comuns
  flexRow: { display: "flex", alignItems: "center" },
  flexRowWrap: { display: "flex", alignItems: "center", flexWrap: "wrap" },
  flexCenter: { display: "flex", alignItems: "center", justifyContent: "center" },
  flexCol: { display: "flex", flexDirection: "column" },
};

const CONSENT_KEY = "analytics_consent";

function readAnalyticsConsent() {
  try {
    const ls = localStorage.getItem(CONSENT_KEY);
    if (ls === "granted" || ls === "denied") return ls;
  } catch {
    // ignore localStorage failures
  }

  const raw = document.cookie || "";
  const item = raw
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${CONSENT_KEY}=`));

  if (!item) return "unknown";
  const val = decodeURIComponent(item.split("=")[1] || "");
  return val === "granted" || val === "denied" ? val : "unknown";
}

function persistAnalyticsConsent(value) {
  try {
    localStorage.setItem(CONSENT_KEY, value);
  } catch {
    // ignore localStorage failures
  }

  const maxAge = 60 * 60 * 24 * 365;
  document.cookie = `${CONSENT_KEY}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`;
}

// ==================== HOOKS PERSONALIZADOS (código morto removido) ====================
// useStats e useStudy foram removidos deste arquivo — os hooks reais estão em
// src/hooks/useStats.js e src/hooks/useStudy.js e são importados no topo.

// ==================== COMPONENTES ====================

const Icons = {
  Moon: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  )),
  Sun: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
  )),
  Star: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  )),
  Archive: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="21 8 21 21 3 21 3 8" /><rect x="1" y="3" width="22" height="5" /><line x1="10" y1="12" x2="14" y2="12" />
    </svg>
  )),
  User: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
    </svg>
  )),
  Sync: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="1 4 1 10 7 10" /><polyline points="23 20 23 14 17 14" />
      <path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4-4.64 4.36A9 9 0 0 1 3.51 15" />
    </svg>
  )),
  Flip: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
  )),
  Tag: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  )),
  Filter: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
  )),
  Plus: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round">
      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )),
  Edit: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  )),
  More: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="1.5" fill={color} stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill={color} stroke="none" />
      <circle cx="5" cy="12" r="1.5" fill={color} stroke="none" />
    </svg>
  )),
  Trash: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6L18.333 19.667A2 2 0 0 1 16.333 21H7.667A2 2 0 0 1 5.667 19.667L5 6" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  )),
  Download: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  )),
  Upload: memo(({ color = "currentColor", size = 16 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  )),
  Robot: memo(({ color = "currentColor", size = 18 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2.8v3.2" />
      <circle cx="12" cy="2.8" r="1.2" fill={color} stroke="none" />
      <rect x="6" y="9" width="12" height="12" rx="2.2" />
      <path d="M9 9V7.2A3 3 0 0 1 15 7.2V9" />
      <rect x="9.2" y="14" width="2" height="2" rx="0.5" fill={color} stroke="none" />
      <rect x="12.8" y="14" width="2" height="2" rx="0.5" fill={color} stroke="none" />
      <path d="M9 18h6" />
    </svg>
  )),
};

const BalancaIcon = memo(({ color, size = 32 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
    {/* base / pedestal */}
    <rect x="22" y="56" width="20" height="4" rx="2" fill={color} />
    <rect x="30" y="18" width="4" height="40" rx="2" fill={color} />
    {/* pivot */}
    <circle cx="32" cy="16" r="4" fill={color} />
    {/* beam */}
    <rect x="6" y="14" width="52" height="4" rx="2" fill={color} />
    {/* left arm */}
    <line x1="12" y1="18" x2="8" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <line x1="12" y1="18" x2="16" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    {/* left pan */}
    <path d="M4 32 Q12 42 20 32" stroke={color} strokeWidth="2.5" fill={color} fillOpacity="0.15" strokeLinecap="round" />
    {/* right arm */}
    <line x1="52" y1="18" x2="48" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <line x1="52" y1="18" x2="56" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    {/* right pan */}
    <path d="M44 32 Q52 42 60 32" stroke={color} strokeWidth="2.5" fill={color} fillOpacity="0.15" strokeLinecap="round" />
  </svg>
));

const ModalBase = memo(({ title, labelId, onClose, C, maxWidth = "560px", children, footer }) => {
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const prevFocus = document.activeElement;
    const focusable = () => Array.from(el.querySelectorAll('button, input, textarea, select, [tabindex]:not([tabindex="-1"])'));
    setTimeout(() => { const first = focusable()[0]; if (first) first.focus(); }, 50);
    const trap = (e) => {
      if (e.key === "Escape") { onCloseRef.current(); return; }
      if (e.key !== "Tab") return;
      const els = focusable(); if (!els.length) return;
      const first = els[0]; const last = els[els.length - 1];
      if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus(); } }
      else { if (document.activeElement === last) { e.preventDefault(); first.focus(); } }
    };
    el.addEventListener("keydown", trap);
    return () => { el.removeEventListener("keydown", trap); prevFocus?.focus?.(); };
  }, []);

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 800, padding: "1rem", animation: "backdropIn 0.2s ease" }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={labelId}
        style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: "20px", boxShadow: "0 28px 56px rgba(0,0,0,0.20)", width: "100%", maxWidth, maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", animation: "modalIn 0.25s ease" }}>
        <div style={{ padding: "1.1rem 1.5rem", borderBottom: `1px solid ${C.divider}`, background: C.surface, display: "flex", justifyContent: "space-between", alignItems: "center", flexShrink: 0, borderRadius: "20px 20px 0 0" }}>
          <div id={labelId} style={{ fontSize: "0.95rem", color: C.text, fontFamily: "'Inter', sans-serif", fontWeight: 600 }}>{title}</div>
          <button onClick={onClose} aria-label="Fechar" style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.textFaint, padding: "0.35rem 0.6rem", fontSize: "0.85rem", cursor: "pointer", borderRadius: "10px", transition: "all 0.15s" }}>✕</button>
        </div>
        <div style={{ overflowY: "auto", flex: 1, padding: "1.4rem 1.5rem", display: "flex", flexDirection: "column", gap: "1.1rem" }}>{children}</div>
        {footer && (
          <div style={{ padding: "1rem 1.5rem", borderTop: `1px solid ${C.divider}`, background: C.surface, display: "flex", justifyContent: "flex-end", gap: "0.6rem", flexShrink: 0, borderRadius: "0 0 20px 20px" }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
});

// ALTERAÇÃO 9: CardFormModal recebe allMaterias e allSubcatMap para sugestões datalist
const CardFormModal = memo(({ card, onSave, onClose, C, allMaterias = [], allSubcatMap = {} }) => {
  const isEdit = !!card;
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [materia, setMateria] = useState(card?.materia ?? "");
  const [submateria, setSubmateria] = useState(card?.submateria ?? "");
  const canSave = front.trim() && back.trim() && materia.trim();

  // Estilos que dependem do tema (C) — calculados uma vez por instância do modal
  const inputSt = useMemo(() => ({
    width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text,
    padding: "0.85rem", fontSize: "0.9rem", fontFamily: "'Lora', Georgia, serif",
    lineHeight: 1.75, resize: "none", outline: "none", boxSizing: "border-box", borderRadius: "12px",
    transition: "border-color 0.15s, box-shadow 0.15s",
  }), [C]);

  const textSt = useMemo(() => ({
    width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text,
    padding: "0.6rem 0.85rem", fontSize: "0.82rem", fontFamily: "'Inter', sans-serif",
    outline: "none", borderRadius: "12px", boxSizing: "border-box",
    transition: "border-color 0.15s, box-shadow 0.15s",
  }), [C]);

  const secLbl = useMemo(() => ({ ...ST.secLblBase, color: C.textFaint }), [C]);
  const secLblLong = useMemo(() => ({ ...ST.secLblLongBase, color: C.textDim }), [C]);

  const handleSave = useCallback(() => {
    if (!canSave) return;
    onSave(isEdit
      ? { ...card, front: front.trim(), back: back.trim(), materia: materia.trim(), submateria: submateria.trim() }
      : { front: front.trim(), back: back.trim(), materia: materia.trim(), submateria: submateria.trim(), id: mkId(), createdAt: new Date().toISOString() }
    );
  }, [canSave, isEdit, card, front, back, materia, submateria, onSave]);

  const subcatSuggestions = allSubcatMap[materia] || [];

  const handleFocusBorder = useCallback((e) => { e.target.style.borderColor = C.borderStrong; }, [C]);
  const handleBlurBorder  = useCallback((e) => { e.target.style.borderColor = C.border; }, [C]);

  return (
    <ModalBase title={isEdit ? "Editar Flashcard" : "Criar Flashcard"} labelId="cf-title" onClose={onClose} C={C}
      footer={<>
        <button onClick={onClose} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.6rem 1.2rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, cursor: "pointer", borderRadius: "999px", transition: "all 0.15s" }}>Cancelar</button>
        <button onClick={handleSave} disabled={!canSave} style={{ background: canSave ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.divider, color: canSave ? "#fff" : C.textFaint, border: "none", padding: "0.6rem 1.5rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", cursor: canSave ? "pointer" : "not-allowed", fontWeight: 600, borderRadius: "999px", transition: "all 0.15s" }}>
          {isEdit ? "Salvar" : "Criar"}
        </button>
      </>}
    >
      <div>
        <label style={secLbl}>Disciplina</label>
        <input value={materia} onChange={(e) => setMateria(e.target.value)} placeholder="Ex: Direito Civil"
          list="cf-mat-list" style={textSt}
          onFocus={handleFocusBorder} onBlur={handleBlurBorder} />
        <datalist id="cf-mat-list">
          {allMaterias.map(m => <option key={m} value={m} />)}
        </datalist>
      </div>
      <div>
        <label style={secLbl}>Categoria</label>
        <input value={submateria} onChange={(e) => setSubmateria(e.target.value)} placeholder="Ex: Contratos, Responsabilidade Civil..."
          list="cf-sub-list" style={textSt}
          onFocus={handleFocusBorder} onBlur={handleBlurBorder} />
        <datalist id="cf-sub-list">
          {subcatSuggestions.map(s => <option key={s} value={s} />)}
        </datalist>
      </div>
      <div>
        <label htmlFor="cf-front" style={secLbl}>Frente</label>
        <textarea id="cf-front" value={front} onChange={(e) => setFront(e.target.value)} style={{ ...inputSt, minHeight: "90px" }}
          onFocus={handleFocusBorder} onBlur={handleBlurBorder} />
      </div>
      <div>
        <label htmlFor="cf-back" style={secLbl}>Verso</label>
        <textarea id="cf-back" value={back} onChange={(e) => setBack(e.target.value)} style={{ ...inputSt, minHeight: "90px" }}
          onFocus={handleFocusBorder} onBlur={handleBlurBorder} />
      </div>
    </ModalBase>
  );
});

// ALTERAÇÃO 6, 7, 8, 9, 12: badge inline, reordem botões, A-/A+ iguais, datalist, ícones centralizados
const FlashCard = memo(({ card, onArchive, onChangeMateria, onEdit, onFlag, C, allMaterias = [], allSubcatMap = {} }) => {
  const [flipped, setFlipped] = useState(false);
  const [showMat, setShowMat] = useState(false);
  const [showCitation, setShowCitation] = useState(false);
  const [fsIdx, setFsIdx] = useState(2);
  const [effectiveFsIdx, setEffectiveFsIdx] = useState(2);
  const frontButtonRef = useRef(null);
  const backButtonRef = useRef(null);
  const frontTextRef = useRef(null);
  const backTextRef = useRef(null);
  const citationRef = useRef(null);
  const [citationFontRem, setCitationFontRem] = useState(0.65);
  const [editM, setEditM] = useState(card.materia || "");
  const [editS, setEditS] = useState(card.submateria || "");

  const flip = useCallback(() => setFlipped((f) => !f), []);
  const frontHtml = useMemo(() => safeHtml(card.front, false), [card.front]);
  const backHtml  = useMemo(() => safeHtml(card.back, true),  [card.back]);
  const fs = FONT_SIZES[effectiveFsIdx];

  const openTag = useCallback(() => {
    setEditM(card.materia || ""); setEditS(card.submateria || ""); setShowMat(m => !m);
  }, [card.materia, card.submateria]);

  const applyTag = useCallback((e) => {
    e.stopPropagation(); onChangeMateria(card.id, editM.trim(), editS.trim()); setShowMat(false);
  }, [card.id, editM, editS, onChangeMateria]);

  // Estilos que dependem do tema — memoizados por C
  const btnSt = useMemo(() => ({
    background: "transparent", border: `1px solid ${C.border}`, color: C.textDim,
    width: "38px", height: "38px", cursor: "pointer", borderRadius: "10px",
    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
    transition: "all 0.15s",
  }), [C]);

  const tagInpSt = useMemo(() => ({
    width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text,
    padding: "0.38rem 0.55rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif",
    outline: "none", borderRadius: "8px", boxSizing: "border-box",
    transition: "border-color 0.15s",
  }), [C]);

  const handleTagFocus = useCallback((e) => { e.target.style.borderColor = C.borderStrong; }, [C]);
  const handleTagBlur  = useCallback((e) => { e.target.style.borderColor = C.border; }, [C]);

  // Ajusta automaticamente a fonte para o texto principal caber no card
  useLayoutEffect(() => {
    const btnEl = flipped ? backButtonRef.current : frontButtonRef.current;
    const textEl = flipped ? backTextRef.current : frontTextRef.current;
    if (!btnEl || !textEl) return;

    const maxIdx = Math.max(0, Math.min(fsIdx, FONT_SIZES.length - 1));
    let targetIdx = 0;

    for (let i = maxIdx; i >= 0; i--) {
      textEl.style.fontSize = `${FONT_SIZES[i]}rem`;
      if (textEl.scrollHeight <= btnEl.clientHeight + 1) {
        targetIdx = i;
        break;
      }
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEffectiveFsIdx((prev) => (prev === targetIdx ? prev : targetIdx));
  }, [flipped, frontHtml, backHtml, fsIdx]);

  // Ajusta a fonte da citation para sempre caber em 1 linha
  useLayoutEffect(() => {
    if (!showCitation || !card?.citation) return;
    const el = citationRef.current;
    if (!el) return;

    const candidates = [0.72, 0.68, 0.65, 0.62, 0.56, 0.50, 0.44];
    let target = candidates[candidates.length - 1];

    for (const s of candidates) {
      el.style.fontSize = `${s}rem`;
      if (el.scrollWidth <= el.clientWidth + 1) {
        target = s;
        break;
      }
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCitationFontRem((prev) => (prev === target ? prev : target));
  }, [showCitation, card?.citation]);

  const tagSubSuggestions = allSubcatMap[editM] || [];

  return (
    <div style={{ position: "relative" }}>
      {showMat && (
        <div style={{ position: "absolute", bottom: FTR_H + 6, right: 0, background: C.card, border: `1px solid ${C.border}`, borderRadius: "16px", boxShadow: "0 14px 44px rgba(0,0,0,0.16)", zIndex: 200, minWidth: "220px", padding: "0.75rem 0.85rem" }}>
          <div style={{ fontSize: "0.6rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: 500, marginBottom: "0.3rem" }}>Disciplina</div>
          <select
            className="custom-select"
            value={editM}
            onChange={(e) => setEditM(e.target.value)}
            style={{ ...tagInpSt, height: "34px", padding: "0.3rem 2rem 0.3rem 0.5rem", fontSize: "0.74rem", color: editM ? C.text : C.textFaint }}
          >
            <option value="">Selecione</option>
            {allMaterias.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <div style={{ fontSize: "0.6rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: 500, marginTop: "0.5rem", marginBottom: "0.3rem" }}>Categoria</div>
          <input value={editS} onChange={(e) => setEditS(e.target.value)} placeholder="Opcional"
            list={`tag-sub-${card.id}`} style={tagInpSt}
            onFocus={handleTagFocus} onBlur={handleTagBlur} />
          <datalist id={`tag-sub-${card.id}`}>
            {tagSubSuggestions.map(s => <option key={s} value={s} />)}
          </datalist>
          <button onClick={applyTag} style={{ marginTop: "0.5rem", width: "100%", background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, border: "none", color: "#fff", padding: "0.38rem", fontSize: "0.74rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "999px", fontWeight: 600, transition: "all 0.15s" }}>
            Aplicar
          </button>
        </div>
      )}
      <div style={{ perspective: "1200px", height: `${CARD_FIXED_H}px` }}>
        <div style={{ position: "relative", transformStyle: "preserve-3d", transition: "transform 0.45s ease", transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)", height: "100%", width: "100%" }}>
          {[true, false].map((isFront) => (
            <div key={isFront ? "f" : "b"} aria-hidden={isFront ? flipped : !flipped}
              style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: isFront ? "rotateY(0deg)" : "rotateY(180deg)", background: isFront ? C.card : C.versoBack, border: `1px solid ${C.border}`, borderRadius: "18px", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", overflow: "hidden", transition: "box-shadow 0.2s" }}>
              <div style={{ height: HDR_H, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", background: C.surface, borderBottom: `1px solid ${C.divider}`, borderRadius: "18px 18px 0 0", padding: "0 0.65rem", gap: "0.3rem" }}>
                <span style={{ flex: 1, fontSize: "0.74rem", color: C.textDim, fontFamily: "var(--font-ui)", fontWeight: 500, textAlign: "center", lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {card.materia}
                </span>
                <button onClick={(e) => { e.stopPropagation(); onEdit(card); }} aria-label="Editar"
                  style={{ background: "none", border: `1px solid ${C.border}`, color: C.textFaint, width: "28px", height: "28px", cursor: "pointer", borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "all 0.15s" }}>
                  <Icons.Edit color={C.textFaint} size={11} />
                </button>
              </div>
              <button
                ref={isFront ? frontButtonRef : backButtonRef}
                onClick={flip}
                aria-label={isFront ? "Ver resposta" : "Ver pergunta"}
                style={{ flex: 1, padding: "0.5rem 0.8rem", cursor: "pointer", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", background: "transparent", border: "none", width: "100%", position: "relative" }}
              >
                <div
                  ref={isFront ? frontTextRef : backTextRef}
                  style={{ fontSize: `${fs}rem`, lineHeight: 1.65, fontFamily: "'Lora', Georgia, serif", color: isFront ? C.text : C.textMid, textAlign: "center", width: "100%", wordBreak: "break-word", overflowWrap: "break-word", overflow: "hidden" }}
                  dangerouslySetInnerHTML={{ __html: isFront ? frontHtml : backHtml }}
                />
                {!isFront && (card.citation || true) && (
                  <div style={{ position: "absolute", bottom: "4px", right: "6px", display: "flex", alignItems: "center", gap: "4px" }}>
                    {/* Bandeira de sinalização — minimalista */}
                    <span
                      role="button"
                      aria-label={card.flagged ? "Remover sinalização" : "Sinalizar card"}
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); onFlag(card.id); }}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onFlag(card.id); } }}
                      title={card.flagged ? "Sinalizado" : "Sinalizar"}
                      style={{ fontSize: "0.88rem", cursor: "pointer", lineHeight: 1, userSelect: "none", opacity: card.flagged ? 1 : 0.35, transition: "all 0.15s", color: card.flagged ? "#e82222" : C.textFaint }}
                    >
                      ⚑
                    </span>
                    {/* Lupa de citation */}
                    {card.citation && (
                      <span
                        role="button"
                        aria-label="Ver fundamentação"
                        tabIndex={0}
                        onClick={(e) => { e.stopPropagation(); setShowCitation(s => !s); }}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setShowCitation(s => !s); } }}
                        title={card.citation}
                        style={{ fontSize: "0.68rem", cursor: "pointer", color: C.textFaint, lineHeight: 1, userSelect: "none", opacity: showCitation ? 1 : 0.7 }}>
                        🔍
                      </span>
                    )}
                  </div>
                )}
              </button>
              {!isFront && showCitation && card.citation && (
                <div
                  ref={citationRef}
                  style={{ margin: "0 0.6rem 0.4rem", padding: "0.3rem 0.6rem", background: C.surface, border: `1px solid ${C.divider}`, borderRadius: "10px", fontSize: `${citationFontRem * 0.88}rem`, color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.4, textAlign: "left", width: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "clip" }}>
                  {card.citation}
                </div>
              )}
              <div style={{ height: FTR_H, flexShrink: 0, borderTop: `1px solid ${C.divider}`, background: C.surface, borderRadius: "0 0 18px 18px", display: "flex", alignItems: "center", justifyContent: "space-evenly", padding: "0 1rem" }}>
                <button onClick={(e) => { e.stopPropagation(); onArchive(card.id); }} title="Arquivar" aria-label="Arquivar card" style={btnSt}><Icons.Archive color={C.textDim} size={13} /></button>
                <button onClick={(e) => { e.stopPropagation(); openTag(); }} aria-pressed={showMat} title="Alterar disciplina" aria-label="Alterar disciplina" style={{ ...btnSt, background: showMat ? C.gold : "transparent", border: `1px solid ${showMat ? C.gold : C.border}` }}>
                  <Icons.Tag color={showMat ? "#fff" : C.textDim} size={13} />
                </button>
                <button onClick={(e) => { e.stopPropagation(); flip(); }} title="Virar" aria-label="Virar card" style={btnSt}><Icons.Flip color={C.textDim} size={13} /></button>
                <button
                  onClick={(e) => { e.stopPropagation(); setFsIdx((i) => { const next = Math.max(0, i - 1); setEffectiveFsIdx(next); return next; }); }}
                  disabled={fsIdx === 0} title="Diminuir fonte" aria-label="Diminuir fonte"
                  style={{ ...btnSt, fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", fontWeight: 600, opacity: fsIdx === 0 ? 0.4 : 1 }}>A−</button>
                <button
                  onClick={(e) => { e.stopPropagation(); setFsIdx((i) => { const next = Math.min(FONT_SIZES.length - 1, i + 1); setEffectiveFsIdx(next); return next; }); }}
                  disabled={fsIdx === FONT_SIZES.length - 1} title="Aumentar fonte" aria-label="Aumentar fonte"
                  style={{ ...btnSt, fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", fontWeight: 600, opacity: fsIdx === FONT_SIZES.length - 1 ? 0.4 : 1 }}>A+</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

const ArchivedCard = memo(({ card, onRestore, onDelete, C }) => {
  const fHtml = useMemo(() => safeHtml(card.front, false), [card.front]);
  const bHtml = useMemo(() => safeHtml(card.back, true),  [card.back]);
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "16px", boxShadow: C.shadowCard, overflow: "hidden", marginBottom: "0.8rem" }}>
      <div style={{ padding: "0.5rem 0.9rem", background: C.surface, borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>
        <span style={{ fontSize: "0.72rem", color: C.goldMid, fontFamily: "'Inter', sans-serif", fontWeight: 600 }}>{card.submateria ? `${card.materia} · ${card.submateria}` : card.materia}</span>
      </div>
      <div style={{ padding: "0.8rem 1rem 0.6rem" }}>
        <div style={{ fontSize: "0.6rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, marginBottom: "0.35rem" }}>Frente</div>
        <div style={{ fontSize: "0.88rem", color: C.text, lineHeight: 1.65, fontFamily: "'Lora', Georgia, serif" }} dangerouslySetInnerHTML={{ __html: fHtml }} />
      </div>
      <div style={{ margin: "0 1rem", height: "1px", background: C.divider }} />
      <div style={{ padding: "0.6rem 1rem 0.8rem" }}>
        <div style={{ fontSize: "0.6rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, marginBottom: "0.35rem" }}>Verso</div>
        <div style={{ fontSize: "0.88rem", color: C.textMid, lineHeight: 1.65, fontFamily: "'Lora', Georgia, serif" }} dangerouslySetInnerHTML={{ __html: bHtml }} />
      </div>
      <div style={{ padding: "0.45rem 1rem", borderTop: `1px solid ${C.divider}`, background: C.surface, display: "flex", justifyContent: "flex-end", gap: "0.4rem" }}>
        <button onClick={() => onRestore(card.id)} style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.28rem 0.75rem", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "999px", transition: "all 0.15s" }}>↑ Restaurar</button>
        <button onClick={() => onDelete(card.id)} style={{ background: "transparent", border: "1px solid rgba(220,38,38,0.3)", color: C.red, padding: "0.28rem 0.75rem", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "999px", transition: "all 0.15s" }}>✕ Excluir</button>
      </div>
    </div>
  );
});

// ALTERAÇÃO 2 e 10: FocusMode com card maior, fonte dinâmica e matéria em linha única
const FocusMode = memo(({ queue, onClose, onRate, onSessionEnd, onFlag, cards: allCards, C, dark, isMobile }) => {
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [hasFlipped, setHasFlipped] = useState(false);
  const [results, setResults] = useState([]);
  const [done, setDone] = useState(false);
  const [animating, setAnimating] = useState(false);
  const queueCard = queue[idx];
  // Busca o card atualizado do estado real para refletir mudanças de flag em tempo real
  const card = (allCards && queueCard) ? (allCards.find(c => c.id === queueCard.id) || queueCard) : queueCard;
  const pct = Math.round(((idx + 1) / queue.length) * 100);
  const timerRef = useRef(null);
  const frontFocusButtonRef = useRef(null);
  const backFocusButtonRef = useRef(null);
  const frontFocusTextRef = useRef(null);
  const backFocusTextRef = useRef(null);
  const focusFontSteps = [1.2, 1.05, 0.92, 0.80, 0.70];
  const [focusFsIdx, setFocusFsIdx] = useState(2);
  const [focusCitation, setFocusCitation] = useState(false);

  const flip = useCallback(() => {
    setFlipped(f => !f);
    setHasFlipped(true);
    setFocusCitation(false);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (done) return;
      if (e.key === " " || e.key === "f") { e.preventDefault(); flip(); return; }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [done, flip]);

  useEffect(() => { return () => { if (timerRef.current) clearTimeout(timerRef.current); }; }, []);

  const next = useCallback((cb) => {
    setAnimating(true);
    timerRef.current = setTimeout(() => { cb(); setAnimating(false); }, 200);
  }, []);

  const rate = useCallback((key) => {
    onRate(card.id, key);
    const nr = [...results, { id: card.id, key }];
    setResults(nr);
    if (idx + 1 >= queue.length) {
      onSessionEnd(nr.filter((r) => r.key === "fail" || r.key === "hard").map((r) => r.id));
      next(() => setDone(true));
      return;
    }
    next(() => { setIdx((i) => i + 1); setFlipped(false); setHasFlipped(false); });
  }, [card, idx, queue, results, onRate, onSessionEnd, next]);

  const frontHtml = useMemo(() => (card ? safeHtml(card.front, false) : ""), [card]);
  const backHtml  = useMemo(() => (card ? safeHtml(card.back,  true)  : ""), [card]);

  useLayoutEffect(() => {
    if (!card) return;
    const btnEl  = flipped ? backFocusButtonRef.current  : frontFocusButtonRef.current;
    const textEl = flipped ? backFocusTextRef.current    : frontFocusTextRef.current;
    if (!btnEl || !textEl) return;

    const activeHtml = flipped ? backHtml : frontHtml;
    const baseRem = focusFontSize(activeHtml);
    const baseIdx =
      baseRem === "1.2rem" ? 0 : baseRem === "1.05rem" ? 1 : baseRem === "0.92rem" ? 2 : baseRem === "0.80rem" ? 3 : 4;

    let targetIdx = baseIdx;
    for (let i = baseIdx; i >= 0; i--) {
      textEl.style.fontSize = `${focusFontSteps[i]}rem`;
      if (textEl.scrollHeight <= btnEl.clientHeight + 1) {
        targetIdx = i;
        break;
      }
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFocusFsIdx((prev) => (prev === targetIdx ? prev : targetIdx));
  }, [flipped, frontHtml, backHtml, card, idx]);

  if (done) {
    const cnts = {};
    RATINGS.forEach((r) => { cnts[r.key] = results.filter((x) => x.key === r.key).length; });
    return (
      <div role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.93)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: "1rem" }}>
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "24px", padding: "2.5rem 2rem", maxWidth: "400px", width: "100%", textAlign: "center", boxShadow: "0 26px 54px rgba(0,0,0,0.32)" }}>
          <div style={{ fontSize: "1.6rem", marginBottom: "0.5rem" }}>✦</div>
          <h2 style={{ margin: "0 0 0.3rem", color: C.text, fontWeight: 600, fontSize: "1.15rem", fontFamily: "'Inter', sans-serif" }}>Sessão Concluída!</h2>
          <p style={{ color: C.textFaint, fontFamily: "'Inter', sans-serif", fontSize: "0.76rem", marginBottom: "1.3rem" }}>{queue.length} card{queue.length !== 1 ? "s" : ""} revisado{queue.length !== 1 ? "s" : ""}</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem", marginBottom: "1.4rem" }}>
            {RATINGS.map((r) => (
              <div key={r.key} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.5rem", borderLeft: `3px solid ${r.color}` }}>
                <div style={{ fontSize: "1.4rem", fontWeight: 700, color: C.text, fontFamily: "'Inter', sans-serif", lineHeight: 1 }}>{cnts[r.key]}</div>
                <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: 500, marginTop: "0.18rem" }}>{r.label}</div>
              </div>
            ))}
          </div>
          <button onClick={onClose} style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.7rem 2.5rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "999px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", transition: "all 0.15s" }}>Fechar</button>
        </div>
      </div>
    );
  }

  // ALTERAÇÃO 2: card maior (440px) e fonte dinâmica
  const FOCUS_CARD_H = 440;
  const HDR = 44;
  const FTR = 50;
  const flipBtnSt = { background: "transparent", border: `1px solid ${C.border}`, color: C.textDim, width: "40px", height: "36px", cursor: "pointer", borderRadius: "10px", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s" };
  const focusBg = dark === 'amoled' ? "#000000" : dark === 'dark' ? "#0e0c08" : "#120e04";

  return (
    <div role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: focusBg, display: "flex", flexDirection: "column", zIndex: 1000, transform: "translateZ(0)", WebkitTransform: "translateZ(0)" }}>
      <div style={{ padding: isMobile ? "0.6rem 1rem" : "0.7rem 1.2rem", display: "flex", flexDirection: isMobile ? "column" : "row", justifyContent: isMobile ? "center" : "space-between", alignItems: "center", gap: isMobile ? "0.2rem" : undefined, borderBottom: `1px solid ${C.divider}`, background: "rgba(255,255,255,0.02)" }}>
        <button onClick={onClose} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontFamily: "var(--font-ui)", fontSize: "0.78rem", fontWeight: 500, order: isMobile ? 2 : undefined }}>← Sair</button>
        <span style={{ fontFamily: "var(--font-ui)", fontSize: "0.82rem", fontWeight: 600, color: C.textDim, order: isMobile ? 0 : undefined }}>{idx + 1}<span style={{ color: C.textFaint, fontWeight: 400 }}> / {queue.length}</span></span>
        {/* ALTERAÇÃO 10: matéria+subcategoria sempre em linha única */}
        <span style={{ fontFamily: "var(--font-ui)", fontSize: "0.68rem", color: C.goldLight, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: isMobile ? "90%" : "45%", textAlign: "center", order: isMobile ? 1 : undefined }}>
          {card.submateria ? `${card.materia} · ${card.submateria}` : card.materia}
        </span>
      </div>
      <div style={{ height: "5px", background: "rgba(255,255,255,0.05)" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ height: "100%", width: `${pct}%`, background: `linear-gradient(90deg,${C.gold},${C.goldLight})`, transition: "width 0.35s ease" }} />
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "1.2rem 1rem", overflowY: "auto" }}>
        <div style={{ maxWidth: "520px", width: "100%", perspective: "1200px", height: `${FOCUS_CARD_H}px`, marginBottom: "1rem", opacity: animating ? 0 : 1, transition: "opacity 0.2s ease", WebkitPerspective: "1200px" }}>
          <div style={{ position: "relative", transformStyle: "preserve-3d", WebkitTransformStyle: "preserve-3d", transition: "transform 0.45s ease", transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)", height: "100%", width: "100%", willChange: "transform" }}>
            {[true, false].map((isFront) => {
              return (
                <div key={isFront ? "f" : "b"}
                  style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: isFront ? "rotateY(0deg)" : "rotateY(180deg)", background: isFront ? C.card : C.versoBack, border: `1px solid ${C.border}`, borderRadius: "22px", boxShadow: "0 14px 44px rgba(0,0,0,0.22)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
                  <div style={{ height: HDR, flexShrink: 0, background: C.surface, borderBottom: `1px solid ${C.divider}`, borderRadius: "22px 22px 0 0", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ fontSize: "0.65rem", fontFamily: "'Inter', sans-serif", letterSpacing: "0.1em", textTransform: "uppercase", color: C.goldMid, fontWeight: 600 }}>
                      {isFront ? "FRENTE" : "VERSO"}
                    </span>
                  </div>
                  <button
                    ref={isFront ? frontFocusButtonRef : backFocusButtonRef}
                    onClick={isFront && !flipped ? flip : undefined}
                    style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem 1.4rem", background: "transparent", border: "none", cursor: isFront && !flipped ? "pointer" : "default", width: "100%", overflow: "hidden", position: "relative" }}
                  >
                    <div
                      ref={isFront ? frontFocusTextRef : backFocusTextRef}
                      style={{ fontSize: `${focusFontSteps[focusFsIdx]}rem`, color: isFront ? C.text : C.textMid, lineHeight: 1.75, fontFamily: "'Lora', Georgia, serif", textAlign: "center", wordBreak: "break-word", width: "100%" }}
                      dangerouslySetInnerHTML={{ __html: isFront ? frontHtml : backHtml }}
                    />
                    {/* Bandeira + lupa no verso — canto inferior direito, igual aos cards avulsos */}
                    {!isFront && (
                      <div style={{ position: "absolute", bottom: "6px", right: "8px", display: "flex", alignItems: "center", gap: "6px" }}>
                        <span
                          role="button"
                          aria-label={card.flagged ? "Remover sinalização" : "Sinalizar card"}
                          tabIndex={0}
                          onClick={(e) => { e.stopPropagation(); onFlag(card.id); }}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onFlag(card.id); } }}
                          title={card.flagged ? "Sinalizado" : "Sinalizar"}
                          style={{ fontSize: "1.1rem", cursor: "pointer", lineHeight: 1, userSelect: "none", opacity: card.flagged ? 1 : 0.35, transition: "all 0.15s", color: card.flagged ? "#e82222" : C.textFaint }}
                        >
                          ⚑
                        </span>
                        {card.citation && (
                          <span
                            role="button"
                            aria-label="Ver fundamentação"
                            tabIndex={0}
                            onClick={(e) => { e.stopPropagation(); setFocusCitation(s => !s); }}
                            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFocusCitation(s => !s); } }}
                            title={card.citation}
                            style={{ fontSize: "1rem", cursor: "pointer", color: C.textFaint, lineHeight: 1, userSelect: "none", opacity: focusCitation ? 1 : 0.6 }}
                          >
                            🔍
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                  {!isFront && focusCitation && card.citation && (
                    <div style={{ margin: "0 0.8rem 0.5rem", padding: "0.35rem 0.75rem", background: C.surface, border: `1px solid ${C.divider}`, borderRadius: "10px", fontSize: "0.68rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.4 }}>
                      {card.citation}
                    </div>
                  )}
                  <div style={{ height: FTR, flexShrink: 0, borderTop: `1px solid ${C.divider}`, background: C.surface, borderRadius: "0 0 22px 22px", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.6rem" }}>
                    <button onClick={flip} style={flipBtnSt} title="Virar (F ou Espaço)" aria-label="Virar card">
                      <Icons.Flip color={C.textDim} size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {hasFlipped && (
          <div style={{ maxWidth: "520px", width: "100%", opacity: animating ? 0 : 1, transition: "opacity 0.2s ease" }}>
            <div style={{ fontSize: "0.62rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, marginBottom: "0.6rem", textAlign: "center" }}>
              Como foi?
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: "0.35rem" }}>
              {RATINGS.map((r) => {
                const days = getNextDays(card, r.key);
                return (
                  <button key={r.key} onClick={() => rate(r.key)} aria-label={r.label}
                    style={{ background: r.color + "20", border: `2px solid ${r.color}`, color: r.color, padding: isMobile ? "0.55rem 0.2rem" : "0.7rem 0.3rem", borderRadius: "14px", cursor: "pointer", fontFamily: "'Inter', sans-serif", textAlign: "center", transition: "all 0.15s", minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: "0.78rem" }}>{r.label}</div>
                    <div style={{ fontSize: "0.65rem", opacity: 0.75, marginTop: "0.2rem" }}>
                      {days === 1 ? "1 dia" : `${days} dias`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

// ColumnPicker removido — colunas fixas em 4 no desktop

const SmartFilter = memo(({ materias, subcatMap, filterMateria, setFilterMateria, filterSub, setFilterSub, filterPerf, setFilterPerf, C, isMobile, dropdownAlign, compact }) => {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const hasFilter = filterMateria !== "Todas" || filterPerf !== "todas" || filterSub !== "Todas";
  const label = filterMateria !== "Todas" ? filterMateria : filterPerf !== "todas" ? FILTER_OPTIONS.find((f) => f.key === filterPerf)?.label : "Filtrar";
  const sortedMaterias = useMemo(() => [...materias].sort((a, b) => a.localeCompare(b, "pt")), [materias]);

  // Estilo de botão de menu — memoizado por C
  const menuBtnSt = useMemo(() => ({
    display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%",
    padding: "0.65rem 1rem", background: "transparent", border: "none", color: C.textDim,
    fontSize: "0.82rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderBottom: `1px solid ${C.divider}`,
    transition: "background 0.1s",
  }), [C]);

  const clearFilter = useCallback((e) => {
    e.stopPropagation();
    setFilterMateria("Todas"); setFilterPerf("todas"); setFilterSub("Todas"); setOpen(false);
  }, [setFilterMateria, setFilterPerf, setFilterSub]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      {compact ? (
        <button onClick={() => { setOpen((o) => !o); setMode(null); }} aria-haspopup="true" aria-expanded={open}
          style={{ display: "flex", alignItems: "center", gap: "0.3rem", background: "transparent", border: "none", color: hasFilter ? C.gold : C.textDim, padding: "0", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
          <Icons.Filter color={hasFilter ? C.gold : C.textFaint} size={11} />
          <span>Filtrar</span>
          <span style={{ fontSize: "0.6rem", opacity: 0.6 }}>{open ? "▲" : "▼"}</span>
          {hasFilter && (
            <span onClick={clearFilter} role="button" aria-label="Limpar filtro" style={{ marginLeft: "0.15rem", fontSize: "0.65rem", opacity: 0.6, cursor: "pointer" }}>✕</span>
          )}
        </button>
      ) : (
        <button onClick={() => { setOpen((o) => !o); setMode(null); }} aria-haspopup="true" aria-expanded={open}
          style={{ display: "flex", alignItems: "center", gap: "0.4rem", background: hasFilter ? C.gold : C.card, border: `1px solid ${hasFilter ? C.gold : C.border}`, color: hasFilter ? "#fff" : C.textDim, padding: "0.5rem 0.9rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, cursor: "pointer", borderRadius: "999px", whiteSpace: "nowrap", transition: "all 0.15s" }}>
          <Icons.Filter color={hasFilter ? "#fff" : C.textDim} size={12} />
          <span style={{ maxWidth: "120px", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
          {hasFilter && (
            <span onClick={clearFilter} role="button" aria-label="Limpar filtro" style={{ marginLeft: "0.2rem", opacity: 0.8, fontSize: "0.8rem", cursor: "pointer" }}>✕</span>
          )}
        </button>
      )}
      {open && (
        <div role="menu" style={{ position: "absolute", top: "calc(100% + 6px)", ...(dropdownAlign === "left" ? { left: 0 } : { right: 0 }), background: C.card, border: `1px solid ${C.border}`, borderRadius: "16px", boxShadow: "0 14px 44px rgba(0,0,0,0.16)", zIndex: 300, minWidth: "220px", maxWidth: isMobile ? "calc(100vw - 2rem)" : "90vw", overflow: "hidden" }}>
          {!mode ? (
            <>
              <div style={{ padding: "0.5rem 0.9rem", fontSize: "0.62rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: 500, borderBottom: `1px solid ${C.divider}` }}>Filtrar por</div>
              {[{ key: "materia", label: "Disciplina" }, { key: "desempenho", label: "Desempenho" }].map((opt) => (
                <button key={opt.key} role="menuitem" onClick={() => setMode(opt.key)} style={menuBtnSt}>{opt.label}<span style={{ color: C.textFaint }}>›</span></button>
              ))}
            </>
          ) : mode === "materia" ? (
            <>
              <button onClick={() => setMode(null)} style={{ ...menuBtnSt, justifyContent: "flex-start", gap: "0.3rem", fontSize: "0.65rem", color: C.textFaint }}>‹ Disciplina</button>
              {["Todas", ...sortedMaterias].map((m) => (
                <button key={m} role="menuitemradio" aria-checked={filterMateria === m}
                  onClick={() => { setFilterMateria(m); setFilterSub("Todas"); const hasSub = (subcatMap[m] || []).length > 0; setMode(hasSub && m !== "Todas" ? "subcat" : null); if (m === "Todas") setOpen(false); }}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "0.52rem 0.9rem", background: filterMateria === m ? C.gold : "transparent", color: filterMateria === m ? "#fff" : C.textDim, border: "none", cursor: "pointer", fontSize: "0.75rem", fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}` }}>
                  {m}
                </button>
              ))}
            </>
          ) : mode === "subcat" ? (
            <>
              <button onClick={() => setMode("materia")} style={{ ...menuBtnSt, justifyContent: "flex-start", gap: "0.3rem", fontSize: "0.65rem", color: C.textFaint }}>‹ Categoria de {filterMateria}</button>
              {["Todas", ...(subcatMap[filterMateria] || [])].map((s) => (
                <button key={s} role="menuitemradio" aria-checked={filterSub === s}
                  onClick={() => { setFilterSub(s); setOpen(false); setMode(null); }}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "0.52rem 0.9rem", background: filterSub === s ? C.goldMid : "transparent", color: filterSub === s ? "#fff" : C.textDim, border: "none", cursor: "pointer", fontSize: "0.75rem", fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}` }}>
                  {s === "Todas" ? "Todas as categorias" : s}
                </button>
              ))}
            </>
          ) : (
            <>
              <button onClick={() => setMode(null)} style={{ ...menuBtnSt, justifyContent: "flex-start", gap: "0.3rem", fontSize: "0.65rem", color: C.textFaint }}>‹ Desempenho</button>
              {[{ key: "todas", label: "Todos" }, ...FILTER_OPTIONS].map((opt) => (
                <button key={opt.key} role="menuitemradio" aria-checked={filterPerf === opt.key}
                  onClick={() => { setFilterPerf(opt.key); setOpen(false); setMode(null); }}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "0.52rem 0.9rem", background: filterPerf === opt.key ? C.gold : "transparent", color: filterPerf === opt.key ? "#fff" : C.textDim, border: "none", cursor: "pointer", fontSize: "0.75rem", fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}` }}>
                  {opt.label}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
});

// ── Tela de Ativação ─────────────────────────────────────────────────────────
const ActivationScreen = memo(({ authToken, onActivated, onSkip, C }) => {
  const [step, setStep]         = useState("choice"); // "choice" | "key"
  const [keyInput, setKeyInput] = useState("");
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState(null);
  const [success, setSuccess]   = useState(false);

  function handleInput(e) {
    const raw = e.target.value.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 30);
    setKeyInput(raw.match(/.{1,5}/g)?.join("-") ?? raw);
    setError(null);
  }

  async function handleActivate() {
    const clean = keyInput.trim();
    if (clean.length < 35) { setError("Chave incompleta. Verifique e tente novamente."); return; }
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/activate", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ key: clean }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "Chave inválida."); setLoading(false); return; }
      setSuccess(true);
      setTimeout(() => onActivated(data.type, data.limit, data.expiresAt, clean), 1200);
    } catch { setError("Erro de conexão. Tente novamente."); setLoading(false); }
  }

  return (
    <div style={{ minHeight: "100vh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center", padding: "1.5rem" }}>
      <div style={{ width: "100%", maxWidth: "400px", display: "flex", flexDirection: "column", gap: "1.5rem" }}>

        {/* Logo */}
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "2rem", marginBottom: "0.4rem" }}>🃏</div>
          <div style={{ fontSize: "1.3rem", fontWeight: "bold", color: C.gold, fontFamily: "'Lora', Georgia, serif" }}>FlashCards</div>
        </div>

        {success ? (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "12px", padding: "2rem", textAlign: "center" }}>
            <div style={{ fontSize: "2rem", marginBottom: "0.6rem" }}>✓</div>
            <div style={{ fontSize: "0.9rem", color: C.green, fontFamily: "'Inter', sans-serif", fontWeight: "bold" }}>Plano ativado com sucesso!</div>
            <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginTop: "0.3rem" }}>Carregando...</div>
          </div>
        ) : step === "choice" ? (
          /* ── Tela de escolha ── */
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center", marginBottom: "0.25rem" }}>
              Escolha como deseja usar o FlashCards
            </div>

            {/* Opção Gratuita */}
            <button onClick={onSkip} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "1.1rem 1.2rem", cursor: "pointer", textAlign: "left", display: "flex", flexDirection: "column", gap: "0.3rem", transition: "border-color 0.15s" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "0.88rem", color: C.text, fontFamily: "'Inter', sans-serif", fontWeight: "bold" }}>Plano Gratuito</span>
                <span style={{ fontSize: "0.68rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "999px", padding: "0.15rem 0.55rem" }}>Grátis</span>
              </div>
              <div style={{ fontSize: "0.72rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.5 }}>
                Criação manual ilimitada de flashcards.<br/>
                Gerador automático com IA: <strong style={{ color: C.text }}>3 vezes por dia.</strong>
              </div>
            </button>

            {/* Opção Premium */}
            <button onClick={() => setStep("key")} style={{ background: `linear-gradient(135deg, ${C.card}, ${C.surface})`, border: `1.5px solid ${C.goldMid}`, borderRadius: "10px", padding: "1.1rem 1.2rem", cursor: "pointer", textAlign: "left", display: "flex", flexDirection: "column", gap: "0.3rem", position: "relative", overflow: "hidden" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "0.88rem", color: C.gold, fontFamily: "'Inter', sans-serif", fontWeight: "bold" }}>Plano Premium</span>
                <span style={{ fontSize: "0.68rem", color: "#fff", fontFamily: "'Inter', sans-serif", background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, borderRadius: "999px", padding: "0.15rem 0.55rem" }}>Chave de acesso</span>
              </div>
              <div style={{ fontSize: "0.72rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.5 }}>
                Criação manual ilimitada de flashcards.<br/>
                Gerador automático com IA: <strong style={{ color: C.gold }}>30 vezes por dia.</strong>
              </div>
            </button>
          </div>
        ) : (
          /* ── Tela de inserção da chave ── */
          <div style={{ background: C.card, border: `1.5px solid ${C.goldMid}`, borderRadius: "12px", padding: "1.8rem", display: "flex", flexDirection: "column", gap: "1.1rem" }}>
            <div>
              <div style={{ fontSize: "0.88rem", color: C.gold, fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginBottom: "0.2rem" }}>Plano Premium</div>
              <div style={{ fontSize: "0.68rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>Insira sua chave de acesso abaixo</div>
            </div>
            <div>
              <input
                value={keyInput}
                onChange={handleInput}
                onKeyDown={(e) => e.key === "Enter" && handleActivate()}
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                autoFocus
                autoComplete="off" spellCheck={false}
                style={{ width: "100%", boxSizing: "border-box", background: C.inputBg, border: `1.5px solid ${error ? C.red : C.goldMid}`, color: C.text, borderRadius: "12px", padding: "0.75rem 0.9rem", fontSize: "0.88rem", fontFamily: "monospace", letterSpacing: "0.08em", outline: "none", transition: "border-color 0.2s" }}
              />
              {error && <div style={{ marginTop: "0.4rem", fontSize: "0.68rem", color: C.red, fontFamily: "'Inter', sans-serif" }}>{error}</div>}
            </div>
            <button
              onClick={handleActivate}
              disabled={loading || keyInput.length < 35}
              style={{ width: "100%", padding: "0.8rem", background: keyInput.length >= 35 ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.surface, border: `1px solid ${C.border}`, color: keyInput.length >= 35 ? "#fff" : C.textFaint, borderRadius: "12px", fontSize: "0.82rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: keyInput.length >= 35 ? "pointer" : "not-allowed", opacity: loading ? 0.7 : 1, transition: "background 0.2s, opacity 0.2s" }}
            >
              {loading ? "Verificando..." : "Ativar Plano Premium"}
            </button>
            <button onClick={() => { setStep("choice"); setError(null); setKeyInput(""); }} style={{ background: "none", border: "none", color: C.textFaint, fontSize: "0.7rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", textAlign: "center" }}>
              ← Voltar
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

const ContaModal = memo(({ user, authToken, keyType, genUsedToday, genLimit, genExpiresAt, activatedKey, onActivated, cards, archived, dataRef, onImport, onClose, onLogout, C }) => {
  const [syncStatus, setSyncStatus] = useState(null);
  const [keyInput, setKeyInput]     = useState("");
  const [keyStatus, setKeyStatus]   = useState(null); // { type: "ok"|"err"|"loading", msg }
  const fileRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  function handleKeyInput(e) {
    const raw = e.target.value.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 30);
    const formatted = raw.match(/.{1,5}/g)?.join("-") ?? raw;
    setKeyInput(formatted);
    setKeyStatus(null);
  }

  async function handleActivateKey() {
    const clean = keyInput.trim();
    if (clean.length < 35) { setKeyStatus({ type: "err", msg: "Chave incompleta." }); return; }
    setKeyStatus({ type: "loading", msg: "Verificando..." });
    try {
      const res = await fetch("/api/activate", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ key: clean }),
      });
      const data = await res.json();
      if (!res.ok) { setKeyStatus({ type: "err", msg: data.error || "Chave inválida." }); return; }
      localStorage.setItem("keyType", data.type);
      if (data.expiresAt) localStorage.setItem("genExpiresAt", data.expiresAt);
      localStorage.setItem("activatedKey", clean);
      setKeyStatus({ type: "ok", msg: "✓ Chave ativada com sucesso!" });
      setKeyInput("");
      if (onActivated) onActivated(data.type, data.limit, data.expiresAt, clean);
    } catch { setKeyStatus({ type: "err", msg: "Erro de conexão. Tente novamente." }); }
  }

  async function handleDeleteKey() {
    const step1 = window.confirm("⚠️ Tem certeza? Essa ação é IRREVERSÍVEL — a chave será deletada permanentemente e não poderá ser recuperada.");
    if (!step1) return;
    const step2 = window.confirm("✋ Confirme novamente: a chave será deletada e você voltará ao plano gratuito. Não há como desfazer isso.");
    if (!step2) return;
    setKeyStatus({ type: "loading", msg: "Removendo chave..." });
    try {
      const res = await fetch("/api/activate", {
        method: "DELETE",
        credentials: "include",
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      const data = await res.json();
      if (!res.ok) { setKeyStatus({ type: "err", msg: data.error || "Erro ao remover chave." }); return; }
      localStorage.removeItem("keyType");
      localStorage.removeItem("genExpiresAt");
      localStorage.removeItem("activatedKey");
      setKeyStatus({ type: "ok", msg: "Chave removida." });
      if (onActivated) onActivated("free", 3, null, null);
    } catch { setKeyStatus({ type: "err", msg: "Erro de conexão." }); }
  }

  async function handleForceSync() {
    setSyncStatus({ type: "loading", msg: "⟳ Sincronizando..." });
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(dataRef.current),
      });
      if (!res.ok) throw new Error("Erro na sincronização");
      if (isMountedRef.current) setSyncStatus({ type: "ok", msg: "✓ Sincronizado com sucesso!" });
    } catch {
      if (isMountedRef.current) setSyncStatus({ type: "err", msg: "Erro ao sincronizar." });
    }
    // Limpa a mensagem após 3s apenas se ainda montado
    setTimeout(() => { if (isMountedRef.current) setSyncStatus(null); }, 3000);
  }

  function exportBackup() {
    const payload = { version: "1.9", exportedAt: new Date().toISOString(), cards, archived };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `backup-flashcards-${todayLocal()}.json`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 200);
  }

  async function handleImportFile(e) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    try {
      const text = typeof f.text === "function" ? await f.text() : await new Promise((res, rej) => { const r = new FileReader(); r.onload = (ev) => res(ev.target.result); r.onerror = () => rej(); r.readAsText(f, "utf-8"); });
      const data = JSON.parse(text); if (!Array.isArray(data.cards)) throw new Error("Formato inválido.");
      if (!window.confirm(`Importar ${data.cards.length} card(s)? Isso vai SUBSTITUIR os dados atuais.`)) return;
      onImport(data); setSyncStatus({ type: "ok", msg: `✓ ${data.cards.length} cards importados.` });
      setTimeout(() => { if (isMountedRef.current) setSyncStatus(null); }, 4000);
    } catch { setSyncStatus({ type: "err", msg: "Erro ao importar." }); }
  }

  const secLbl = useMemo(() => ({ ...ST.secLblBase, color: C.textFaint, marginBottom: "0.45rem" }), [C]);
  const rowBtn = useMemo(() => ({
    width: "100%", display: "flex", alignItems: "center", gap: "0.55rem",
    background: C.surface, border: `1px solid ${C.border}`, color: C.textDim,
    padding: "0.6rem 0.9rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif",
    cursor: "pointer", borderRadius: "12px", textAlign: "left",
    transition: "border-color 0.2s, background 0.2s",
  }), [C]);

  return (
    <ModalBase title="Minha Conta" labelId="conta-title" onClose={onClose} C={C} maxWidth="480px">
      <div style={{ display: "flex", alignItems: "center", gap: "0.9rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.8rem 1rem" }}>
        <div style={{ width: "40px", height: "40px", borderRadius: "50%", background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1rem", color: "#fff", fontWeight: "bold", fontFamily: "'Inter', sans-serif", flexShrink: 0 }}>
          {(user?.email || user?.name || "U")[0].toUpperCase()}
        </div>
        <div>
          <div style={{ fontSize: "0.82rem", color: C.text, fontFamily: "'Inter', sans-serif" }}>{user?.email || user?.name || "Conta conectada"}</div>
          <div style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginTop: "0.1rem" }}>Google</div>
        </div>
      </div>

      {/* Plano atual + chave + validade */}
      {(() => {
        const planNames  = { dev: "Desenvolvedor Premium", test: "Plano Parceiro", paid: "Plano Premium", free: "Plano Gratuito" };
        const planColors = { dev: C.green, test: C.gold, paid: C.gold, free: C.textFaint };
        const planLimits = { dev: null, test: 50, paid: 30, free: 3 };

        // Calcula dias restantes e se expirou
        const daysLeft = genExpiresAt
          ? Math.max(0, Math.ceil((new Date(genExpiresAt) - new Date()) / 86400000))
          : null;
        const isExpired = daysLeft !== null && daysLeft === 0;

        // Plano efetivo: se expirou, trata como gratuito para exibição
        const effectiveType = isExpired ? "free" : (keyType || "free");
        const hasRealKey    = effectiveType !== "free" && effectiveType !== null;
        const name          = planNames[effectiveType] || "Plano Gratuito";
        const color         = planColors[effectiveType] || C.textFaint;
        const lim           = planLimits[effectiveType] ?? 3;
        const limitLabel    = effectiveType === "dev" ? null : `${genUsedToday ?? 0} de ${lim} gerações disponíveis hoje`;

        return (
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "1rem 1rem 0.85rem", display: "flex", flexDirection: "column", gap: "0.6rem", alignItems: "center", textAlign: "center" }}>

            {/* Linha 1: Label "Plano atual:" centralizado */}
            <div style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em" }}>Plano atual:</div>

            {/* Linha 2: Nome do plano como badge/botão centralizado */}
            <div style={{ background: `linear-gradient(135deg,${color}18,${color}30)`, border: `1.5px solid ${color}`, borderRadius: "20px", padding: "0.38rem 1.4rem", fontSize: "0.92rem", color, fontFamily: "'Lora', Georgia, serif", fontWeight: "bold", letterSpacing: "0.02em", display: "inline-block" }}>
              {name}
            </div>

            {/* Contador de gerações */}
            {limitLabel && <div style={{ fontSize: "0.65rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>{limitLabel}</div>}

            {/* Separador */}
            <div style={{ borderTop: `1px solid ${C.divider}`, width: "100%", margin: "0.1rem 0" }} />

            {/* Linha 3: "Chave de Ativação" centralizado, dias restantes na mesma linha */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem" }}>
              <div style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em" }}>Chave de Ativação</div>
              {hasRealKey && effectiveType !== "dev" && daysLeft !== null && (
                <div style={{ fontSize: "0.62rem", color: daysLeft < 30 ? C.red : C.textFaint, fontFamily: "'Inter', sans-serif" }}>
                  · {daysLeft} dia{daysLeft !== 1 ? "s" : ""} restante{daysLeft !== 1 ? "s" : ""}
                </div>
              )}
            </div>

            {/* Mensagem de expiração */}
            {isExpired && (
              <div style={{ fontSize: "0.68rem", color: C.red, fontFamily: "'Inter', sans-serif" }}>
                Sua chave expirou. Adquira uma nova para continuar com o plano Premium.
              </div>
            )}

            {/* Linha 4: Caixa com chave ativa OU campo para inserir */}
            {hasRealKey ? (
              <div style={{ fontSize: "0.68rem", fontFamily: "monospace", color: C.textDim, letterSpacing: "0.04em", padding: "0.45rem 0.65rem", background: C.inputBg, border: `1px solid ${C.border}`, borderRadius: "10px", wordBreak: "break-all", width: "100%", boxSizing: "border-box", textAlign: "center" }}>
                {activatedKey || "···················································"}
              </div>
            ) : (
              <div style={{ display: "flex", gap: "0.4rem", width: "100%" }}>
                <input
                  value={keyInput}
                  onChange={handleKeyInput}
                  onKeyDown={(e) => e.key === "Enter" && handleActivateKey()}
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                  autoComplete="off" spellCheck={false}
                  style={{ flex: 1, background: C.inputBg, border: `1px solid ${keyStatus?.type === "err" ? C.red : C.border}`, color: C.text, borderRadius: "10px", padding: "0.5rem 0.65rem", fontSize: "0.72rem", fontFamily: "monospace", letterSpacing: "0.06em", outline: "none", textAlign: "center", transition: "border-color 0.2s" }}
                />
                <button
                  onClick={handleActivateKey}
                  disabled={keyInput.length < 35 || keyStatus?.type === "loading"}
                  style={{ padding: "0.5rem 0.8rem", borderRadius: "10px", background: keyInput.length >= 35 ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.surface, border: `1px solid ${C.border}`, color: keyInput.length >= 35 ? "#fff" : C.textFaint, fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: keyInput.length >= 35 ? "pointer" : "not-allowed", whiteSpace: "nowrap", flexShrink: 0, transition: "background 0.2s" }}
                >
                  {keyStatus?.type === "loading" ? "..." : "Ativar"}
                </button>
              </div>
            )}

            {keyStatus && (
              <div style={{ fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: keyStatus.type === "ok" ? C.green : keyStatus.type === "err" ? C.red : C.textDim }}>{keyStatus.msg}</div>
            )}

            {/* Linha 5: Deletar chave centralizado — só quando há chave ativa */}
            {hasRealKey && (
              <button
                onClick={handleDeleteKey}
                style={{ background: "none", border: "none", color: C.red, fontSize: "0.62rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", padding: "0.1rem 0", opacity: 0.7, textAlign: "center", width: "100%" }}
              >
                Deletar chave permanentemente
              </button>
            )}
          </div>
        );
      })()}

      <div>
        <label style={secLbl}>Sincronização</label>
        <button onClick={handleForceSync} style={rowBtn}>
          <Icons.Sync color={C.textDim} size={14} /> Forçar sincronização com a nuvem
        </button>
        {syncStatus && <div style={{ marginTop: "0.35rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", color: syncStatus.type === "ok" ? C.green : syncStatus.type === "err" ? C.red : C.textDim }}>{syncStatus.msg}</div>}
      </div>
      <div>
        <label style={secLbl}>Backup</label>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
          <button onClick={exportBackup} style={rowBtn}>
            <Icons.Download color={C.textDim} size={14} /> Exportar backup JSON
          </button>
          <button onClick={() => fileRef.current?.click()} style={rowBtn}>
            <Icons.Upload color={C.textDim} size={14} /> Importar backup JSON
          </button>
          <input ref={fileRef} type="file" accept=".json" onChange={handleImportFile} style={{ display: "none" }} />
        </div>
      </div>
      <button onClick={onLogout} style={{ width: "100%", background: "transparent", border: "1px solid rgba(200,80,80,0.4)", color: C.red, padding: "0.65rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "12px", fontWeight: "bold", transition: "background 0.2s" }}>
        Sair da conta
      </button>
    </ModalBase>
  );
});

// ==================== CadernoView — Cadernos de Lei Seca ====================
const CadernoView = memo(({ caderno, setCaderno, persist, C, isMobile, safeHtml, onGenerateFlashcards, lsGenLoading, lsGenStatus, allMaterias = [], allSubcatMap = {} }) => {
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [viewArticle, setViewArticle] = useState(null); // bloco to view in modal
  const [activeExpIdx, setActiveExpIdx] = useState(0); // active explanation index in modal
  const [editNote, setEditNote] = useState(""); // anotacao editing
  const [confirmDelete, setConfirmDelete] = useState(null); // bloco id to confirm delete
  const [editingMateria, setEditingMateria] = useState(null); // { pageId, value }
  const [editingBlocoMateria, setEditingBlocoMateria] = useState(null); // { pageId, blocoId, targetPageMateria, targetCategoria }
  const [editingExpId, setEditingExpId] = useState(null);
  const [editingExpText, setEditingExpText] = useState("");
  const [editingTitulo, setEditingTitulo] = useState(false);
  const [editingTituloText, setEditingTituloText] = useState("");
  const [editingLei, setEditingLei] = useState(false);
  const [editingLeiText, setEditingLeiText] = useState("");
  const [articleIdx, setArticleIdx] = useState(0);
  const pagesScrollRef = useRef(null);
  const swipeStartX = useRef(null);
  const pages = caderno || [];
  const activePage = pages[activePageIdx] || null;

  const handleRenameMateria = useCallback((pageId, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setCaderno(prev => {
      // Check if target matéria already exists — merge if so
      const updated = JSON.parse(JSON.stringify(prev));
      const srcIdx = updated.findIndex(p => p.id === pageId);
      if (srcIdx < 0) return prev;
      const existingIdx = updated.findIndex(p => p.materia === trimmed && p.id !== pageId);
      if (existingIdx >= 0) {
        // Merge blocos into existing page
        updated[existingIdx].blocos.push(...updated[srcIdx].blocos);
        updated.splice(srcIdx, 1);
      } else {
        updated[srcIdx].materia = trimmed;
      }
      persist({ caderno: updated });
      return updated;
    });
    setEditingMateria(null);
  }, [setCaderno, persist]);

  const handleMoveBlocoToMateria = useCallback((pageId, blocoId, targetMateria, targetCategoria = "") => {
    const trimmed = targetMateria.trim();
    if (!trimmed) return;
    setCaderno(prev => {
      const updated = JSON.parse(JSON.stringify(prev));
      const srcPage = updated.find(p => p.id === pageId);
      if (!srcPage) return prev;
      const blocoIdx = srcPage.blocos.findIndex(b => b.id === blocoId);
      if (blocoIdx < 0) return prev;
      const bloco = srcPage.blocos.splice(blocoIdx, 1)[0];
      bloco.categoria = targetCategoria.trim();
      // Find or create target page
      let targetPage = updated.find(p => p.materia === trimmed);
      if (!targetPage) {
        targetPage = { id: mkId(), materia: trimmed, blocos: [], createdAt: new Date().toISOString() };
        updated.push(targetPage);
      }
      targetPage.blocos.push(bloco);
      // Remove empty pages
      const cleaned = updated.filter(p => p.blocos.length > 0);
      persist({ caderno: cleaned });
      return cleaned;
    });
    setEditingBlocoMateria(null);
    setViewArticle(null);
  }, [setCaderno, persist]);

  const goToPage = useCallback((idx) => {
    if (idx < 0 || idx >= pages.length) return;
    setActivePageIdx(idx);
    if (pagesScrollRef.current) {
      pagesScrollRef.current.scrollTo({ left: idx * pagesScrollRef.current.offsetWidth, behavior: "smooth" });
    }
  }, [pages.length]);

  const groupPageBlocos = useCallback((blocos) => {
    const sorted = [...blocos].sort((a, b) => {
      const na = parseInt(a.artigo.replace(/\D/g, "")) || 0;
      const nb = parseInt(b.artigo.replace(/\D/g, "")) || 0;
      return na - nb || a.artigo.localeCompare(b.artigo, "pt-BR");
    });
    const groups = [];
    const lawIndex = new Map();
    const noLawGroup = { id: "__other__", label: "Outros artigos", blocos: [], isLawGroup: false };

    sorted.forEach((bloco) => {
      const law = (bloco.lei || "").trim();
      if (law) {
        if (!lawIndex.has(law)) {
          lawIndex.set(law, groups.length);
          groups.push({ id: `law-${law}`, label: law, blocos: [], isLawGroup: true });
        }
        groups[lawIndex.get(law)].blocos.push(bloco);
      } else {
        noLawGroup.blocos.push(bloco);
      }
    });

    if (noLawGroup.blocos.length) groups.push(noLawGroup);
    return groups;
  }, []);

  const handleDeleteBloco = useCallback((pageId, blocoId) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return { ...p, blocos: p.blocos.filter(b => b.id !== blocoId) };
      }).filter(p => p.blocos.length > 0);
      persist({ caderno: updated });
      return updated;
    });
    setViewArticle(null);
    setConfirmDelete(null);
  }, [setCaderno, persist]);

  const handleDeleteExplicacao = useCallback((pageId, blocoId, expId) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => {
            if (b.id !== blocoId) return b;
            return { ...b, explicacoes: b.explicacoes.filter(e => e.id !== expId) };
          }).filter(b => b.explicacoes.length > 0),
        };
      }).filter(p => p.blocos.length > 0);
      persist({ caderno: updated });
      // Sync viewArticle so modal reflects deletion immediately
      const updatedPage = updated.find(p => p.id === pageId);
      const updatedBloco = updatedPage?.blocos.find(b => b.id === blocoId);
      setViewArticle(updatedBloco || null);
      return updated;
    });
  }, [setCaderno, persist]);

  const handleSaveNote = useCallback((pageId, blocoId, note) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => b.id === blocoId ? { ...b, anotacao: note } : b),
        };
      });
      persist({ caderno: updated });
      return updated;
    });
  }, [setCaderno, persist]);

  const handleSaveTitulo = useCallback((pageId, blocoId, titulo) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => b.id === blocoId ? { ...b, titulo } : b),
        };
      });
      persist({ caderno: updated });
      const updatedPage = updated.find(p => p.id === pageId);
      const updatedBloco = updatedPage?.blocos.find(b => b.id === blocoId);
      if (updatedBloco) setViewArticle(updatedBloco);
      return updated;
    });
    setEditingTitulo(false);
  }, [setCaderno, persist]);

  const handleSaveLei = useCallback((pageId, blocoId, lei) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => b.id === blocoId ? { ...b, lei } : b),
        };
      });
      persist({ caderno: updated });
      const updatedPage = updated.find(p => p.id === pageId);
      const updatedBloco = updatedPage?.blocos.find(b => b.id === blocoId);
      if (updatedBloco) setViewArticle(updatedBloco);
      return updated;
    });
    setEditingLei(false);
  }, [setCaderno, persist]);

  const handleStartEditExplicacao = useCallback((expId, text) => {
    setEditingExpId(expId);
    setEditingExpText(text || "");
  }, []);

  const handleSaveExplicacao = useCallback((pageId, blocoId, expId) => {
    if (!editingExpId) return;
    const newText = editingExpText;
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => {
            if (b.id !== blocoId) return b;
            return {
              ...b,
              explicacoes: b.explicacoes.map(e => e.id === expId ? { ...e, explicacao: newText } : e),
            };
          }),
        };
      });
      persist({ caderno: updated });
      // Sync viewArticle so the modal reflects the saved text immediately
      const updatedPage = updated.find(p => p.id === pageId);
      if (updatedPage) {
        const updatedBloco = updatedPage.blocos.find(b => b.id === blocoId);
        if (updatedBloco) setViewArticle(updatedBloco);
      }
      return updated;
    });
    setEditingExpId(null);
    setEditingExpText("");
  }, [editingExpId, editingExpText, persist, setCaderno]);

  const handleCancelEditExplicacao = useCallback(() => {
    setEditingExpId(null);
    setEditingExpText("");
  }, []);

  const activeExp = viewArticle
    ? (viewArticle.explicacoes[activeExpIdx] ?? viewArticle.explicacoes[0])
    : null;

  const openTituloEditor = useCallback(() => {
    if (!viewArticle) return;
    setEditingTituloText(viewArticle.titulo || "");
    setEditingTitulo(true);
  }, [viewArticle]);

  const openLeiEditor = useCallback(() => {
    if (!viewArticle) return;
    setEditingLeiText(viewArticle.lei || "");
    setEditingLei(true);
  }, [viewArticle]);

  const closeArticleModal = useCallback(() => {
    setViewArticle(null);
    setEditingExpId(null);
    setEditingExpText("");
    setEditingTitulo(false);
    setEditingTituloText("");
    setEditingLei(false);
    setEditingLeiText("");
  }, []);

  const handleDeleteActiveExplicacao = useCallback(() => {
    if (!activePage || !viewArticle || !activeExp) return;
    if (viewArticle.explicacoes.length <= 1) {
      handleDeleteBloco(activePage.id, viewArticle.id);
      return;
    }
    setActiveExpIdx(i => Math.max(0, Math.min(i, viewArticle.explicacoes.length - 2)));
    handleDeleteExplicacao(activePage.id, viewArticle.id, activeExp.id);
  }, [activeExp, activePage, handleDeleteBloco, handleDeleteExplicacao, viewArticle]);

  const handleGenerateActiveExpFlashcards = useCallback(() => {
    if (!onGenerateFlashcards || !activeExp || !activePage) return;
    onGenerateFlashcards([activeExp], activePage.materia, viewArticle?.categoria || "");
  }, [onGenerateFlashcards, activeExp, activePage, viewArticle]);

  const goArticle = (dir) => {
    const blocos = activePage?.blocos || [];
    const next = articleIdx + dir;
    if (next < 0 || next >= blocos.length) return;
    const bloco = blocos[next];
    setArticleIdx(next);
    setViewArticle(bloco);
    setEditNote(bloco.anotacao || "");
    setConfirmDelete(null);
    setEditingBlocoMateria(null);
  };

  if (pages.length === 0) {
    return (
      <div style={{ textAlign: "center", padding: "3rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>
        <div style={{ fontSize: "2rem", marginBottom: "0.6rem" }}>📓</div>
        <div style={{ fontSize: "0.88rem", marginBottom: "0.4rem", color: C.textDim }}>Nenhum caderno ainda</div>
        <div style={{ fontSize: "0.72rem", lineHeight: 1.6 }}>
          Use a aba <strong>Estudar</strong> → Lei Seca para explicar artigos,<br/>
          depois clique em "📓 Salvar no Caderno" para adicionar aqui.
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* ── Notebook-style category tabs ── */}
      <div style={{ overflowX: "auto", scrollbarWidth: "none", marginBottom: 0 }}>
        <div style={{ display: "flex", gap: 0, alignItems: "flex-end", minWidth: "max-content", borderBottom: `2px solid ${C.gold}` }}>
          {pages.map((page, idx) => (
            editingMateria?.pageId === page.id ? (
              <input
                key={page.id}
                autoFocus
                value={editingMateria.value}
                onChange={(e) => setEditingMateria(prev => ({ ...prev, value: e.target.value }))}
                onBlur={() => handleRenameMateria(page.id, editingMateria.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleRenameMateria(page.id, editingMateria.value); if (e.key === "Escape") setEditingMateria(null); }}
                style={{
                  background: C.inputBg, border: `1.5px solid ${C.goldMid}`,
                  color: C.text, padding: "0.5rem 0.85rem", borderRadius: "6px 6px 0 0",
                  fontFamily: "'Inter', sans-serif", fontSize: "0.76rem", outline: "none",
                  minWidth: "100px", maxWidth: "200px",
                }}
              />
            ) : (
              <button
                key={page.id}
                onClick={() => goToPage(idx)}
                onDoubleClick={() => setEditingMateria({ pageId: page.id, value: page.materia })}
                title="Duplo clique para renomear"
                style={{
                  background: idx === activePageIdx ? C.gold : C.surface,
                  border: `1px solid ${idx === activePageIdx ? C.gold : C.border}`,
                  borderBottom: idx === activePageIdx ? `2px solid ${C.gold}` : `1px solid ${C.border}`,
                  color: idx === activePageIdx ? "#fff" : C.textDim,
                  padding: idx === activePageIdx ? "0.65rem 1.1rem 0.75rem" : "0.5rem 1rem 0.6rem",
                  borderRadius: "6px 6px 0 0",
                  cursor: "pointer",
                  fontFamily: "'Inter', sans-serif", fontSize: "0.76rem",
                  fontWeight: idx === activePageIdx ? 700 : 400,
                  whiteSpace: "nowrap", transition: "all 0.18s",
                  position: "relative", bottom: idx === activePageIdx ? "-2px" : "0",
                  marginRight: "2px",
                }}
              >
                📓 {page.materia}
              </button>
            )
          ))}
        </div>
      </div>

      {/* ── Horizontal-scroll page container (all matérias side by side) ── */}
      <div
        ref={pagesScrollRef}
        style={{ display: "flex", overflowX: "hidden", scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch", marginTop: "1rem" }}
      >
        {pages.map((page) => (
          <div key={page.id} style={{ flex: "0 0 100%", scrollSnapAlign: "start", boxSizing: "border-box" }}>
            
            {(() => {
              const groups = groupPageBlocos(page.blocos);
              const hasLawGroups = groups.some(g => g.isLawGroup);
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "1rem", paddingBottom: "0.4rem" }}>
                  {groups.map((group) => (
                    <div
                      key={group.id}
                      style={{
                        padding: "0.9rem",
                        background: C.surface,
                        border: `1px solid ${C.border}`,
                        borderRadius: "18px",
                        boxShadow: C.shadowCard,
                        borderLeft: group.isLawGroup ? `4px solid ${C.gold}` : `1px solid ${C.border}`,
                      }}
                    >
                      {group.label && (hasLawGroups || group.isLawGroup) && (
                        <div style={{ fontSize: "0.62rem", letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 700, color: C.textDim, fontFamily: "var(--font-ui)", marginBottom: "0.55rem" }}>
                          {group.label}
                        </div>
                      )}
                      <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                        {group.blocos.map((bloco) => (
                          <button
                            key={bloco.id}
                            onClick={() => { setViewArticle(bloco); setArticleIdx(activePage.blocos.indexOf(bloco)); setEditNote(bloco.anotacao || ""); setActiveExpIdx(0); }}
                            style={{
                              background: C.card, border: `1px solid ${C.border}`,
                              borderRadius: "10px", padding: "0.65rem 0.75rem",
                              cursor: "pointer", textAlign: "left",
                              display: "flex", alignItems: "center", justifyContent: "center",
                              transition: "all 0.2s",
                              boxShadow: C.shadowCard,
                              minWidth: "80px", maxWidth: "105px",
                              flex: "0 0 auto",
                            }}
                          >
                            <div style={{ fontSize: "0.94rem", fontWeight: 700, color: C.text, fontFamily: "'Lora', Georgia, serif", textAlign: "center", lineHeight: 1.2 }}>
                              {bloco.artigo}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        ))}
      </div>

      {/* ── Article full-page view (horizontal-scroll explanations) ── */}
      {viewArticle && (
        <div
            onClick={closeArticleModal}
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 800, padding: isMobile ? "0" : "1.5rem", animation: "backdropIn 0.2s ease" }}
          >
            {!isMobile && activePage && articleIdx > 0 && (
              <button
                onClick={(e) => { e.stopPropagation(); goArticle(-1); }}
                style={{
                  position: 'absolute', left: '12px', top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'rgba(255,255,255,0.15)',
                  backdropFilter: 'blur(6px)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: '#fff', borderRadius: '50%',
                  width: '40px', height: '40px',
                  cursor: 'pointer', fontSize: '18px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  opacity: 0.6, transition: 'opacity 0.15s',
                  zIndex: 10,
                }}
                onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                onMouseLeave={e => e.currentTarget.style.opacity = '0.6'}
              >‹</button>
            )}
            {!isMobile && activePage && articleIdx < (activePage?.blocos?.length || 0) - 1 && (
              <button
                onClick={(e) => { e.stopPropagation(); goArticle(1); }}
                style={{
                  position: 'absolute', right: '12px', top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'rgba(255,255,255,0.15)',
                  backdropFilter: 'blur(6px)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: '#fff', borderRadius: '50%',
                  width: '40px', height: '40px',
                  cursor: 'pointer', fontSize: '18px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  opacity: 0.6, transition: 'opacity 0.15s',
                  zIndex: 10,
                }}
                onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                onMouseLeave={e => e.currentTarget.style.opacity = '0.6'}
              >›</button>
            )}
            <div
              onClick={(e) => e.stopPropagation()}
              role="dialog" aria-modal="true"
              onTouchStart={(e) => { swipeStartX.current = e.touches[0].clientX }}
              onTouchEnd={(e) => {
                const diff = swipeStartX.current - e.changedTouches[0].clientX
                if (Math.abs(diff) > 50) goArticle(diff > 0 ? 1 : -1)
              }}
              style={{ background: C.bg, border: isMobile ? "none" : `1px solid ${C.border}`, borderRadius: isMobile ? 0 : "22px", boxShadow: "0 26px 64px rgba(0,0,0,0.26)", width: "100%", maxWidth: isMobile ? "100%" : "1100px", height: isMobile ? "100%" : "auto", maxHeight: isMobile ? "100%" : "92vh", display: "flex", flexDirection: "column", overflow: "hidden", animation: "modalIn 0.25s ease" }}
            >
            {/* Header */}
            <div style={{ padding: isMobile ? "0.9rem 1rem" : "1.1rem 2rem", borderBottom: `1px solid ${C.divider}`, background: C.surface, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexShrink: 0, borderRadius: isMobile ? 0 : "22px 22px 0 0" }}>
              <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: isMobile ? "flex-start" : "baseline", gap: "0.35rem", flexWrap: "wrap" }}>
                <div style={{ fontSize: isMobile ? "1rem" : "1.2rem", color: C.text, fontFamily: "'Lora', Georgia, serif", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flexShrink: 0, lineHeight: 1.3 }}>
                  {viewArticle.artigo}
                </div>
                <span style={{ color: C.textFaint, fontSize: "0.95em", lineHeight: 1.3, flexShrink: 0 }}>-</span>
                {editingTitulo ? (
                  <input
                    autoFocus
                    value={editingTituloText}
                    onChange={(e) => setEditingTituloText(e.target.value)}
                    onBlur={() => handleSaveTitulo(activePage.id, viewArticle.id, editingTituloText.trim())}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveTitulo(activePage.id, viewArticle.id, editingTituloText.trim());
                      if (e.key === "Escape") { setEditingTitulo(false); setEditingTituloText(viewArticle.titulo || ""); }
                    }}
                    placeholder="Sem título"
                    style={{ minWidth: isMobile ? "180px" : "240px", maxWidth: "420px", background: C.inputBg, border: `1px solid ${C.goldMid}`, color: C.text, padding: "0.38rem 0.55rem", fontSize: "0.8rem", fontFamily: "'Inter', sans-serif", borderRadius: "10px", outline: "none", flex: "1 1 220px" }}
                  />
                ) : (
                  <button
                    onClick={openTituloEditor}
                    style={{ background: "none", border: "none", padding: 0, color: viewArticle.titulo?.trim() ? C.textDim : C.textFaint, fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", cursor: "text", textAlign: "left", opacity: viewArticle.titulo?.trim() ? 1 : 0.72, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, maxWidth: isMobile ? "100%" : "420px" }}
                    title="Editar título"
                  >
                    {viewArticle.titulo?.trim() || "Sem título"}
                  </button>
                )}
                {viewArticle.lei && <div style={{ width: "100%", marginTop: "0.05rem" }}>
                  {editingLei ? (
                    <input
                      autoFocus
                      value={editingLeiText}
                      onChange={(e) => setEditingLeiText(e.target.value)}
                      onBlur={() => handleSaveLei(activePage.id, viewArticle.id, editingLeiText.trim())}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveLei(activePage.id, viewArticle.id, editingLeiText.trim());
                        if (e.key === "Escape") { setEditingLei(false); setEditingLeiText(viewArticle.lei || ""); }
                      }}
                      placeholder="Nome da legislação"
                      style={{ width: "100%", maxWidth: isMobile ? "100%" : "500px", background: C.inputBg, border: `1px solid ${C.goldMid}`, color: C.text, padding: "0.25rem 0.5rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", fontWeight: 700, borderRadius: "8px", outline: "none" }}
                    />
                  ) : (
                    <button
                      onClick={openLeiEditor}
                      style={{ background: "none", border: "none", padding: 0, color: C.text, fontSize: "0.75rem", fontFamily: "'Inter', sans-serif", fontWeight: 700, cursor: "text", textAlign: "left" }}
                      title="Editar legislação"
                    >
                      {viewArticle.lei}
                    </button>
                  )}
                </div>}
              </div>
              <div style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexShrink: 0 }}>
                  <button onClick={() => setEditingBlocoMateria({ pageId: activePage.id, blocoId: viewArticle.id, targetPageMateria: activePage.materia, targetCategoria: viewArticle.categoria || "" })} title="Mover artigo" style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.4rem", cursor: "pointer", borderRadius: "8px", lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                    <Icons.Tag color={C.textDim} size={14} />
                  </button>
                  <button onClick={() => setConfirmDelete(viewArticle.id)} title="Excluir artigo" style={{ background: "none", border: `1px solid rgba(200,80,80,0.3)`, color: C.red, padding: "0.4rem", cursor: "pointer", borderRadius: "8px", lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                    <Icons.Trash color={C.red} size={14} />
                  </button>
                  <button onClick={closeArticleModal} style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.textFaint, padding: "0.4rem", cursor: "pointer", borderRadius: "8px", display: "inline-flex", alignItems: "center", justifyContent: "center" }} title="Fechar modal">
                    <span style={{ fontSize: "18px", lineHeight: 1 }}>✕</span>
                  </button>
              </div>
            </div>

            {/* Move bloco to different disciplina/categoria */}
            {editingBlocoMateria?.blocoId === viewArticle.id && (
              <div style={{ padding: "0.8rem 1.5rem", background: C.surface, borderBottom: `1px solid ${C.border}`, display: "grid", gridTemplateColumns: isMobile ? "1fr" : "auto minmax(180px,1fr) auto minmax(180px,1fr) auto auto", alignItems: "center", gap: "0.5rem" }}>
                <span style={{ fontSize: "0.68rem", color: C.textDim, fontFamily: "'Inter', sans-serif", whiteSpace: "nowrap" }}>Disciplina:</span>
                <select
                  className="custom-select"
                  autoFocus
                  value={editingBlocoMateria.targetPageMateria}
                  onChange={(e) => setEditingBlocoMateria(prev => ({ ...prev, targetPageMateria: e.target.value }))}
                  style={{ minWidth: "120px", height: "34px", padding: "0.3rem 2rem 0.3rem 0.5rem", fontSize: "0.72rem", background: C.inputBg, borderColor: C.goldMid, color: editingBlocoMateria.targetPageMateria ? C.text : C.textFaint }}
                >
                  <option value="">Selecione</option>
                  {allMaterias.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
                <span style={{ fontSize: "0.68rem", color: C.textDim, fontFamily: "'Inter', sans-serif", whiteSpace: "nowrap" }}>Categoria:</span>
                <input
                  value={editingBlocoMateria.targetCategoria}
                  onChange={(e) => setEditingBlocoMateria(prev => ({ ...prev, targetCategoria: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === "Enter") handleMoveBlocoToMateria(editingBlocoMateria.pageId, editingBlocoMateria.blocoId, editingBlocoMateria.targetPageMateria, editingBlocoMateria.targetCategoria); if (e.key === "Escape") setEditingBlocoMateria(null); }}
                  placeholder="Opcional"
                  list="caderno-move-sub-list"
                  style={{ minWidth: "120px", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.35rem 0.6rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "8px" }}
                />
                <datalist id="caderno-move-sub-list">
                  {(allSubcatMap[editingBlocoMateria.targetPageMateria] || []).map(s => <option key={s} value={s} />)}
                </datalist>
                <button onClick={() => handleMoveBlocoToMateria(editingBlocoMateria.pageId, editingBlocoMateria.blocoId, editingBlocoMateria.targetPageMateria, editingBlocoMateria.targetCategoria)} style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.35rem 0.75rem", fontSize: "0.68rem", cursor: "pointer", borderRadius: "8px", fontFamily: "'Inter', sans-serif", fontWeight: 600 }}>Confirmar</button>
                <button onClick={() => setEditingBlocoMateria(null)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.35rem 0.6rem", fontSize: "0.68rem", cursor: "pointer", borderRadius: "8px", fontFamily: "'Inter', sans-serif" }}>Cancelar</button>
              </div>
            )}

            {/* Confirm delete */}
            {confirmDelete === viewArticle.id && (
              <div style={{ padding: "0.8rem 1.5rem", background: C.red + "14", borderBottom: `1px solid ${C.red}30`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                <span style={{ fontSize: "0.72rem", color: C.red, fontFamily: "'Inter', sans-serif" }}>Excluir este artigo e todas as explicações?</span>
                <div style={{ display: "flex", gap: "0.3rem" }}>
                  <button onClick={() => handleDeleteBloco(activePage.id, viewArticle.id)} style={{ background: C.red, color: "#fff", border: "none", padding: "0.35rem 0.75rem", fontSize: "0.68rem", cursor: "pointer", borderRadius: "8px", fontFamily: "'Inter', sans-serif", fontWeight: 600 }}>Sim</button>
                  <button onClick={() => setConfirmDelete(null)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.35rem 0.75rem", fontSize: "0.68rem", cursor: "pointer", borderRadius: "8px", fontFamily: "'Inter', sans-serif" }}>Não</button>
                </div>
              </div>
            )}

            {/* Generate status toast */}
            {lsGenStatus && (
              <div style={{ padding: "0.55rem 1.5rem", background: lsGenStatus.type === "ok" ? C.green + "18" : C.red + "14", borderBottom: `1px solid ${lsGenStatus.type === "ok" ? C.green : C.red}30`, fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", color: lsGenStatus.type === "ok" ? C.green : C.red, fontWeight: 600 }}>
                {lsGenStatus.type === "ok" ? `✅ ${lsGenStatus.count} card${lsGenStatus.count > 1 ? "s" : ""} adicionado${lsGenStatus.count > 1 ? "s" : ""} com sucesso` : `❌ ${lsGenStatus.msg}`}
              </div>
            )}

            {activeExp && (
              <div style={{ padding: isMobile ? "0.45rem 1rem" : "0.45rem 1.5rem", borderBottom: `1px solid ${C.divider}`, background: C.surface, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.6rem", flexShrink: 0 }}>
                <button
                  disabled={activeExpIdx === 0}
                  onClick={() => setActiveExpIdx(i => i - 1)}
                  style={{ background: "transparent", border: `1px solid ${C.border}`, padding: "0.24rem 0.45rem", borderRadius: "7px", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: C.textDim, cursor: activeExpIdx === 0 ? "not-allowed" : "pointer", opacity: activeExpIdx === 0 ? 0.35 : 1 }}
                >← Anterior</button>
                <div style={{ minWidth: "98px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem", textAlign: "center", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: C.textFaint, fontWeight: 600 }}>
                  <span>{activeExpIdx + 1} de {viewArticle.explicacoes.length}</span>
                  {editingExpId === activeExp.id ? (
                    <>
                      <button onClick={() => handleSaveExplicacao(activePage.id, viewArticle.id, activeExp.id)} style={{ background: "none", border: `1px solid ${C.goldMid}`, color: C.goldMid, padding: "0.2rem 0.45rem", borderRadius: "999px", fontSize: "0.66rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", fontWeight: 600 }}>Salvar</button>
                      <button onClick={handleCancelEditExplicacao} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.2rem 0.45rem", borderRadius: "999px", fontSize: "0.66rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", fontWeight: 600 }}>Cancelar</button>
                    </>
                  ) : (
                    <button onClick={() => handleStartEditExplicacao(activeExp.id, activeExp.explicacao)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.2rem 0.45rem", borderRadius: "999px", fontSize: "0.66rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.3rem" }} title="Editar esta explicação"><Icons.Edit color={C.textDim} size={13} />Editar</button>
                  )}
                </div>
                <button
                  disabled={activeExpIdx === viewArticle.explicacoes.length - 1}
                  onClick={() => setActiveExpIdx(i => i + 1)}
                  style={{ background: "transparent", border: `1px solid ${C.border}`, padding: "0.24rem 0.45rem", borderRadius: "7px", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: C.textDim, cursor: activeExpIdx === viewArticle.explicacoes.length - 1 ? "not-allowed" : "pointer", opacity: activeExpIdx === viewArticle.explicacoes.length - 1 ? 0.35 : 1 }}
                >Próxima →</button>
              </div>
            )}

            {/* Single explanation content */}
            {activeExp && (
              <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? "1rem" : "1.5rem 2rem", boxSizing: "border-box" }}>
                <div className="section-eyebrow" style={{ marginBottom: "0.65rem" }}>📖 Explicação</div>

                {/* Dispositivo */}
                <div style={{ padding: "0.8rem 1rem", background: C.surface, borderRadius: "10px", borderLeft: `3px solid ${C.goldMid}`, marginBottom: "1.4rem", fontSize: "0.88rem", lineHeight: 1.7, color: C.textMid, fontFamily: "var(--font-body)", fontStyle: "italic" }}
                  dangerouslySetInnerHTML={{ __html: safeHtml(activeExp.dispositivo) }}
                />

                {/* Explicação */}
                {activeExp.explicacao && (
                  <div style={{ marginBottom: "1.2rem" }}>
                    {editingExpId === activeExp.id ? (
                      <textarea
                        value={editingExpText}
                        onChange={(e) => setEditingExpText(e.target.value)}
                        style={{ width: "100%", minHeight: "220px", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "1rem", fontSize: "0.9rem", fontFamily: "'Lora', Georgia, serif", lineHeight: 1.75, resize: "none", outline: "none", boxSizing: "border-box", borderRadius: "12px" }}
                      />
                    ) : (
                      <div style={{ fontSize: "0.88rem", lineHeight: 1.85, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(activeExp.explicacao) }} />
                    )}
                  </div>
                )}

                {/* Exemplos */}
                {activeExp.exemplos && (Array.isArray(activeExp.exemplos) ? activeExp.exemplos.length > 0 : activeExp.exemplos) && (
                  <div style={{ marginBottom: "1.2rem" }}>
                    <div className="section-eyebrow" style={{ marginBottom: "0.4rem" }}>🎭 Exemplos</div>
                    {Array.isArray(activeExp.exemplos) ? activeExp.exemplos.map((ex, j) => (
                      <div key={j} className="exemplo-block">
                        <span className="exemplo-label">Exemplo {j + 1}</span>
                        <div style={{ fontSize: "0.88rem", lineHeight: 1.85, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(ex) }} />
                      </div>
                    )) : (
                      <div style={{ fontSize: "0.88rem", lineHeight: 1.85, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(String(activeExp.exemplos)) }} />
                    )}
                  </div>
                )}

                {/* Jurisprudências */}
                {activeExp.jurisprudencia && (
                  <div style={{ marginBottom: "1.2rem" }}>
                    <div className="section-eyebrow" style={{ marginBottom: "0.4rem" }}>⚖️ Jurisprudências</div>
                    <div style={{ fontSize: "0.88rem", lineHeight: 1.85, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(activeExp.jurisprudencia) }} />
                  </div>
                )}

                {/* Fundamentação */}
                {activeExp.fundamentacao && (
                  <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "var(--font-ui)", marginTop: "0.7rem", paddingTop: "0.5rem", borderTop: `1px solid ${C.divider}` }}
                    dangerouslySetInnerHTML={{ __html: safeHtml(activeExp.fundamentacao) }}
                  />
                )}

                {/* Saved at moved to tooltip/metadata */}

                <div
                  style={{ marginTop: "1.4rem", paddingTop: "1rem", borderTop: `1px solid ${C.divider}`, display: "flex", justifyContent: "center", gap: "0.4rem", flexWrap: "wrap" }}
                  title={activeExp && activeExp.savedAt ? `Salvo em ${new Date(activeExp.savedAt).toLocaleDateString("pt-BR")} às ${new Date(activeExp.savedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : undefined}
                  data-saved-at={activeExp && activeExp.savedAt ? activeExp.savedAt : undefined}
                >
                  <button
                    onClick={handleGenerateActiveExpFlashcards}
                    disabled={lsGenLoading || !activeExp}
                    style={{ background: "none", border: `1px solid ${(lsGenLoading || !activeExp) ? C.border : C.gold}80`, color: (lsGenLoading || !activeExp) ? C.textFaint : C.gold, padding: "0.34rem 0.62rem", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem", cursor: (lsGenLoading || !activeExp) ? "not-allowed" : "pointer", borderRadius: "8px", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", fontWeight: 600, opacity: (lsGenLoading || !activeExp) ? 0.5 : 1 }}
                  >
                    <span style={{ fontSize: "12px" }}>{lsGenLoading ? "⏳" : "⚡"}</span>
                    Gerar Flashcards
                  </button>
                  <button
                    onClick={handleDeleteActiveExplicacao}
                    style={{ background: "none", border: `1px solid rgba(200,80,80,0.25)`, color: C.red, padding: "0.34rem 0.62rem", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem", cursor: "pointer", borderRadius: "8px", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", fontWeight: 600 }}
                  >
                    <Icons.Trash color={C.red} size={14} /> Excluir essa explicação
                  </button>
                </div>
              </div>
            )}

            
          </div>
        </div>
      )}
    </div>
  );
});

// StatsView — heatmap 120d, agenda semanal, stats por matéria reformuladas
const StatsView = memo(({ cards, streak, dailyGoal, C, materias, subcatMap, isMobile, statsActivityByDay, canEditDailyGoal, onDailyGoalChange, onResetStats, revisoes, onRevisoesChange }) => {
  const [expandedMat, setExpandedMat] = useState(null);
  const [heatTip, setHeatTip] = useState(null);
  const [novaRevisao, setNovaRevisao] = useState({ texto: "", data: todayLocal() });
  const [revisaoSRSModal, setRevisaoSRSModal] = useState(null);
  const [srsQtd, setSrsQtd] = useState(10);

  const { dueAll, todayReviewed, newCards, learning, mastered, mature, mStats, last7Detailed, retentionRate } = useStatsHook(cards, materias, subcatMap);
  const goalPct = Math.min(100, Math.round((todayReviewed / dailyGoal) * 100));

  const secLbl = useMemo(() => ({ ...ST.secLblBase, color: C.textFaint }), [C]);

  const buildDonut = (segs, cx, cy, r, ir) => {
    const total = segs.reduce((s, d) => s + d.val, 0);
    if (total === 0) return <svg width={cx*2} height={cy*2}><circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth={r - ir} /></svg>;
    let angle = -Math.PI / 2;
    const paths = segs.map(seg => {
      if (seg.val === 0) return null;
      const a = (seg.val / total) * 2 * Math.PI;
      if (a < 0.001) return null;
      const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
      const endA = angle + a;
      const x2 = cx + r * Math.cos(endA), y2 = cy + r * Math.sin(endA);
      const ix1 = cx + ir * Math.cos(endA), iy1 = cy + ir * Math.sin(endA);
      const ix2 = cx + ir * Math.cos(angle), iy2 = cy + ir * Math.sin(angle);
      const la = a > Math.PI ? 1 : 0;
      const d = `M${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${la},1 ${x2.toFixed(1)},${y2.toFixed(1)} L${ix1.toFixed(1)},${iy1.toFixed(1)} A${ir},${ir} 0 ${la},0 ${ix2.toFixed(1)},${iy2.toFixed(1)} Z`;
      angle = endA;
      return <path key={seg.label} d={d} fill={seg.color} />;
    });
    return <svg width={cx*2} height={cy*2} viewBox={`0 0 ${cx*2} ${cy*2}`}>{paths}</svg>;
  };

  const donutSegs = [
    { val: newCards, color: "#ca0303", label: "Novos" },
    { val: learning, color: "#0d49fb", label: "Aprendendo" },
    { val: mastered, color: "#007926", label: "Dominados" },
  ];
  const donutTotal = donutSegs.reduce((s, d) => s + d.val, 0);
  const donutSvg = buildDonut(donutSegs, 45, 45, 32, 18);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>

      {/* KPIs — 4 colunas: Total | Inéditos | Dominados | Maduros */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2,1fr)" : "repeat(4,1fr)", gap: "0.5rem" }}>
        {[
          { v: cards.length, l: "Total", c: C.goldMid },
          { v: dueAll, l: "Inéditos", c: dueAll > 0 ? C.goldMid : C.green },
          { v: mastered, l: "Dominados", c: C.green, tip: "≥ 3× Fácil" },
          { v: mature, l: "Maduros", c: mature > 0 ? C.green : C.textFaint, tip: "Intervalo ≥ 21 dias" },
        ].map((k, i) => (
          <div key={i} title={k.tip || ""} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "12px", padding: "0.6rem 0.75rem", boxShadow: C.shadowCard, cursor: k.tip ? "help" : "default" }}>
            <div style={{ fontSize: "1.9rem", fontWeight: "bold", color: k.c, lineHeight: 1, fontFamily: "'Inter', sans-serif" }}>{k.v}</div>
            <div style={{ fontSize: "0.54rem", color: C.textFaint, textTransform: "uppercase", letterSpacing: "0.09em", fontFamily: "'Inter', sans-serif", marginTop: "0.2rem" }}>{k.l}</div>
          </div>
        ))}
      </div>

      {/* Linha desktop: 25% Meta | 25% Distribuição | 50% Últimos 7 dias — coluna no mobile */}
      <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "1fr 1fr 2fr", gap: "0.65rem" }}>

        {/* Meta + Streak */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.9rem", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "0.5rem" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.35rem", flexWrap: "wrap" }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Meta diária</label>
              <input type="number" value={dailyGoal} min="1" max="300"
                disabled={!canEditDailyGoal}
                onChange={(e) => onDailyGoalChange(e.target.value)}
                style={{ width: "46px", background: C.surface, border: `1px solid ${C.border}`, color: C.text, padding: "0.18rem 0.4rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "8px", textAlign: "center", opacity: canEditDailyGoal ? 1 : 0.55, cursor: canEditDailyGoal ? "text" : "not-allowed" }} />
              <span style={{ fontSize: "0.64rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>/ dia</span>
              <button onClick={onResetStats} title="Zerar heatmap e liberar meta diária" type="button"
                style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textFaint, padding: "0.15rem 0.35rem", fontSize: "0.62rem", cursor: "pointer", borderRadius: "8px", lineHeight: 1 }}>⟲</button>
            </div>
            <div style={{ height: "7px", background: C.divider, borderRadius: "6px", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${goalPct}%`, background: goalPct >= 100 ? C.green : `linear-gradient(90deg,${C.gold},${C.goldLight})`, borderRadius: "6px", transition: "width 0.4s" }} />
            </div>
            <div style={{ fontSize: "0.64rem", color: C.textDim, fontFamily: "'Inter', sans-serif", marginTop: "0.22rem" }}>
              <span style={{ fontWeight: "bold", color: goalPct >= 100 ? C.green : C.goldMid }}>{todayReviewed}</span> de {dailyGoal} hoje · {goalPct}%
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", padding: "0.4rem 0", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "10px" }}>
            <span style={{ fontSize: "1.3rem" }}>🔥</span>
            <span style={{ fontSize: "1.6rem", fontWeight: "bold", color: C.goldMid, fontFamily: "'Inter', sans-serif", lineHeight: 1 }}>{streak.count}</span>
            <span style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.08em" }}>dias</span>
          </div>
        </div>

        {/* Distribuição (donut) */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.9rem", boxShadow: C.shadowCard }}>
          <label style={secLbl}>Distribuição</label>
          <div style={{ display: "flex", alignItems: "center", gap: "0.9rem", flexWrap: "wrap" }}>
            <div style={{ flexShrink: 0 }}>{donutSvg}</div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.3rem", minWidth: "100px" }}>
              {donutSegs.map((s) => (
                <div key={s.label} style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <div style={{ width: "8px", height: "8px", borderRadius: "2px", background: s.color, flexShrink: 0 }} />
                  <span style={{ fontSize: "0.66rem", color: C.textDim, fontFamily: "'Inter', sans-serif", flex: 1 }}>{s.label}</span>
                  <span style={{ fontSize: "0.7rem", fontWeight: "bold", color: C.text, fontFamily: "'Inter', sans-serif" }}>{s.val}</span>
                  {donutTotal > 0 && <span style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", minWidth: "26px" }}>{Math.round((s.val / donutTotal) * 100)}%</span>}
                </div>
              ))}
              {retentionRate !== null && (
                <div style={{ marginTop: "0.3rem", paddingTop: "0.3rem", borderTop: `1px solid ${C.divider}`, display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <span style={{ fontSize: "0.58rem", color: C.textDim, fontFamily: "'Inter', sans-serif", flex: 1 }}>Acerto 30d</span>
                  <span style={{ fontSize: "0.7rem", fontWeight: "bold", fontFamily: "'Inter', sans-serif", color: retentionRate >= 70 ? C.green : retentionRate >= 50 ? C.goldMid : C.red }}>{retentionRate}%</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Gráfico 7 dias — barras agrupadas lado a lado, fonte e contraste melhorados */}
        {(() => {
          const maxBarH = Math.max(...last7Detailed.map(d => d.total), 1);
          const BAR_CHART_H = 88;
          const RATING_KEYS = ["fail", "hard", "good", "easy"];
          return (
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.9rem", boxShadow: C.shadowCard }}>
              <label style={secLbl}>Últimos 7 dias</label>
              <div style={{ display: "flex", alignItems: "flex-end", gap: "0.3rem", height: `${BAR_CHART_H}px` }}>
                {last7Detailed.map((d) => (
                  <div key={d.ds} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end", gap: "3px" }}>
                    {d.total > 0 && <span style={{ fontSize: "0.58rem", color: d.isToday ? C.goldMid : C.textDim, fontFamily: "'Inter', sans-serif", fontWeight: "bold", lineHeight: 1 }}>{d.total}</span>}
                    {/* 4 barras finas lado a lado */}
                    <div style={{ display: "flex", alignItems: "flex-end", gap: "1px", width: "100%" }}>
                      {RATING_KEYS.map(k => {
                        const h = maxBarH > 0 ? Math.max(d.counts[k] > 0 ? 3 : 0, Math.round((d.counts[k] / maxBarH) * (BAR_CHART_H - 20))) : 0;
                        const col = RATINGS.find(r => r.key === k)?.color || C.goldMid;
                        return (
                          <div key={k} style={{ flex: 1, height: `${h}px`, background: h > 0 ? col : "transparent", borderRadius: "1px 1px 0 0", minWidth: "2px" }} />
                        );
                      })}
                    </div>
                    <span style={{ fontSize: "0.56rem", color: d.isToday ? C.goldMid : C.textDim, fontFamily: "'Inter', sans-serif", fontWeight: d.isToday ? "bold" : "normal", lineHeight: 1 }}>{d.label}</span>
                  </div>
                ))}
              </div>
              {/* Separador ultra-minimalista */}
              <div style={{ height: "1px", background: C.divider, margin: "0.45rem 0 0.4rem", opacity: 0.5 }} />
              {/* Legenda centralizada — mesma fonte da distribuição */}
              <div style={{ display: "flex", gap: "0.65rem", justifyContent: "center", flexWrap: "wrap" }}>
                {RATINGS.map(r => (
                  <div key={r.key} style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                    <div style={{ width: "8px", height: "8px", borderRadius: "2px", background: r.color, flexShrink: 0 }} />
                    <span style={{ fontSize: "0.62rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>{r.label}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Tabela por matéria — simplificada: Total + % Acerto + pizza de cards estudados */}
      {mStats.length > 0 && (() => {
        // Pizza de cards estudados por matéria (quantos têm pelo menos 1 revisão)
        const estudadosSegs = mStats
          .map((s, i) => {
            const estudados = cards.filter(c => c.materia === s.materia && c.reviewHistory?.length > 0).length;
            const PALETA = ["#c9a850","#5ab56a","#0d49fb","#ca0303","#ba8404","#259404","#8a7455","#d4b060"];
            return { label: s.materia, val: estudados, color: PALETA[i % PALETA.length] };
          })
          .filter(s => s.val > 0);
        const pizzaStudied = buildDonut(estudadosSegs, 46, 46, 34, 17);

        return (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", overflow: "hidden", boxShadow: C.shadowCard }}>
            <div style={{ padding: "0.55rem 0.9rem", borderBottom: `1px solid ${C.divider}`, background: C.surface }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Por disciplina</label>
            </div>
            <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "70% 30%", gap: "0" }}>
              {/* Tabela: Total + % Acerto */}
              <div style={{ overflowX: "auto" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 52px 60px", minWidth: "200px" }}>
                  {["Disciplina","Total","Acerto*"].map((h, i) => (
                    <div key={i} style={{ padding: "0.3rem 0.6rem", fontSize: "0.46rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.08em", borderBottom: `1px solid ${C.divider}`, textAlign: i > 0 ? "center" : "left", background: C.surface }}>
                      {h}
                    </div>
                  ))}
                  {mStats.map((s) => {
                    const acerto = s.errRate !== null ? `${Math.round((1 - s.errRate) * 100)}%` : "—";
                    const acertoColor = s.errRate === null ? C.textFaint : (1 - s.errRate) >= 0.7 ? C.green : (1 - s.errRate) >= 0.5 ? C.goldMid : C.red;
                    return (
                      <>
                        <div key={s.materia + "-n"} onClick={() => setExpandedMat(e => e === s.materia ? null : s.materia)}
                          style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", color: C.gold, fontFamily: "'Lora', Georgia, serif", fontWeight: "bold", borderBottom: `1px solid ${C.divider}`, cursor: s.subcatStats?.length > 0 ? "pointer" : "default", display: "flex", alignItems: "center", gap: "0.2rem" }}>
                          {s.subcatStats?.length > 0 && <span style={{ fontSize: "0.48rem", color: C.textFaint }}>{expandedMat === s.materia ? "▼" : "▶"}</span>}
                          {s.materia}
                        </div>
                        <div key={s.materia + "-c"} style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", color: C.textDim, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{s.count}</div>
                        <div key={s.materia + "-a"} style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", fontWeight: "bold", color: acertoColor, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{acerto}</div>
                        {expandedMat === s.materia && s.subcatStats?.map(sub => {
                          const subAcerto = sub.errRate !== null ? `${Math.round((1 - sub.errRate) * 100)}%` : "—";
                          const subColor = sub.errRate === null ? C.textFaint : (1 - sub.errRate) >= 0.7 ? C.green : (1 - sub.errRate) >= 0.5 ? C.goldMid : C.red;
                          return (
                            <>
                              <div key={sub.sub+"-n"} style={{ padding: "0.28rem 0.6rem 0.28rem 1.2rem", fontSize: "0.62rem", color: C.textDim, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, fontStyle: "italic" }}>{sub.sub}</div>
                              <div key={sub.sub+"-c"} style={{ padding: "0.28rem 0.6rem", fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{sub.count}</div>
                              <div key={sub.sub+"-a"} style={{ padding: "0.28rem 0.6rem", fontSize: "0.62rem", fontWeight: "bold", color: subColor, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{subAcerto}</div>
                            </>
                          );
                        })}
                      </>
                    );
                  })}
                </div>
              </div>
              {/* Pizza de cards estudados por matéria */}
              {estudadosSegs.length > 0 && (
                <div style={{ padding: "0.7rem 0.9rem", borderLeft: isMobile ? "none" : `1px solid ${C.divider}`, borderTop: isMobile ? `1px solid ${C.divider}` : "none", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.4rem", minWidth: isMobile ? undefined : "130px" }}>
                  <span style={{ fontSize: "0.46rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em" }}>Estudados</span>
                  {pizzaStudied}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem", width: "100%" }}>
                    {estudadosSegs.map(s => (
                      <div key={s.label} style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                        <div style={{ width: "6px", height: "6px", borderRadius: "1px", background: s.color, flexShrink: 0 }} />
                        <span style={{ fontSize: "0.52rem", color: C.textDim, fontFamily: "'Inter', sans-serif", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.label}</span>
                        <span style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>{s.val}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Heatmap + Agenda — 50/50 no desktop, coluna no mobile */}
      {(() => {
        const todayStr = todayLocal();
        const countMap = statsActivityByDay || {};

        // ── HEATMAP ──────────────────────────────────────────────────────────
        // Célula 14×14px, gap 2px — igual ao estado anterior que estava bom.
        // Número de semanas: suficiente para 1 ano completo → preenche o card.
        const CELL     = 28;
        const GAP      = 3;
        const NUM_WEEKS = 20;

        const endDay   = new Date(todayStr + "T12:00:00");
        const startDay = new Date(endDay);
        startDay.setDate(startDay.getDate() - (NUM_WEEKS * 7 - 1));
        startDay.setDate(startDay.getDate() - startDay.getDay()); // alinha ao domingo

        const weeks = [];
        const cursor = new Date(startDay);
        while (cursor <= endDay) {
          const week = [];
          for (let d = 0; d < 7; d++) {
            const ds = `${cursor.getFullYear()}-${String(cursor.getMonth()+1).padStart(2,'0')}-${String(cursor.getDate()).padStart(2,'0')}`;
            week.push({ ds, count: countMap[ds] || 0, isToday: ds === todayStr, isFuture: ds > todayStr });
            cursor.setDate(cursor.getDate() + 1);
          }
          weeks.push(week);
        }

        const cutoff30 = (() => {
          const d = new Date(); d.setDate(d.getDate() - 29);
          return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        })();
        let total30 = 0, bestDay = 0;
        Object.entries(countMap).forEach(([dt, cnt]) => {
          if (dt >= cutoff30) { total30 += cnt; if (cnt > bestDay) bestDay = cnt; }
        });
        const avg30 = Math.round(total30 / 30);

        const getColor = (count, isFuture) => {
          if (isFuture) return "transparent";
          if (count === 0) return C.heatmapEmpty;
          if (count <= 3)  return C.gold + "66";
          if (count <= 8)  return C.goldMid + "aa";
          if (count <= 15) return C.goldMid;
          return C.green;
        };

        const DAY_NAMES   = ["D","S","T","Q","Q","S","S"];
        const MONTH_NAMES = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

        const monthLabels = weeks.map((wk, wi) => {
          const first = wk.find(d => !d.isFuture);
          if (!first) return "";
          const mo = first.ds.slice(0, 7);
          const prev = wi > 0 ? weeks[wi-1].find(d => !d.isFuture) : null;
          return (!prev || prev.ds.slice(0,7) !== mo) ? MONTH_NAMES[new Date(first.ds+"T12:00:00").getMonth()] : "";
        });

        // Dimensões SVG baseadas em CELL/GAP — viewBox escala para 100% da largura
        // mantendo as células perfeitamente quadradas
        const svgW = 20 + weeks.length * (CELL + GAP);
        const svgH = 16 + 7 * (CELL + GAP);

        const heatmapBlock = (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, overflow: "hidden" }}>
            {/* Cabeçalho */}
            <div style={{ padding: "0.5rem 1rem", borderBottom: `1px solid ${C.divider}`, background: C.surface }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Atividade (90 dias)</label>
            </div>
            {/* 3 stats */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", borderBottom: `1px solid ${C.divider}` }}>
              {[
                { v: total30, l: "revisões (30d)" },
                { v: bestDay || "—", l: "melhor dia" },
                { v: avg30 > 0 ? `${avg30}/dia` : "—", l: "média diária" },
              ].map((k, i) => (
                <div key={i} style={{ textAlign: "center", padding: "0.5rem 0.4rem", borderRight: i < 2 ? `1px solid ${C.divider}` : "none" }}>
                  <div style={{ fontSize: "1.1rem", fontWeight: "bold", color: C.goldMid, fontFamily: "'Inter', sans-serif", lineHeight: 1 }}>{k.v}</div>
                  <div style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.07em", marginTop: "0.15rem" }}>{k.l}</div>
                </div>
              ))}
            </div>
            {/* Grid SVG — viewBox escala para 100% da largura mantendo células quadradas */}
            <div style={{ padding: "0.7rem 0.9rem" }}>
              <svg viewBox={`0 0 ${svgW} ${svgH}`} width="100%" height="auto" style={{ display: "block" }}>
                {/* Rótulos dos meses */}
                {weeks.map((_, wi) => monthLabels[wi] ? (
                  <text key={`m${wi}`} x={20 + wi * (CELL + GAP) + CELL / 2} y={12}
                    textAnchor="middle" fontSize="11" fill={C.textFaint} fontFamily="'Inter', sans-serif">
                    {monthLabels[wi]}
                  </text>
                ) : null)}
                {/* Rótulos dos dias */}
                {DAY_NAMES.map((dn, di) => di % 2 === 0 ? (
                  <text key={`d${di}`} x={16} y={16 + di * (CELL + GAP) + CELL / 2 + 4}
                    textAnchor="end" fontSize="11" fill={C.textFaint} fontFamily="'Inter', sans-serif">
                    {dn}
                  </text>
                ) : null)}
                {/* Células */}
                {weeks.map((wk, wi) =>
                  wk.map((day, di) => {
                    const x = 20 + wi * (CELL + GAP);
                    const y = 16 + di * (CELL + GAP);
                    const bg = getColor(day.count, day.isFuture);
                    const cellKey = `${wi}-${di}`;
                    const isHovered = heatTip?.key === cellKey;
                    return (
                      <g key={cellKey}
                        onMouseEnter={() => { if (!day.isFuture) setHeatTip({ key: cellKey, ds: day.ds, count: day.count }); }}
                        onMouseLeave={() => setHeatTip(null)}
                        style={{ cursor: day.isFuture ? "default" : "pointer" }}>
                        <rect x={x} y={y} width={CELL} height={CELL} rx={2}
                          fill={bg}
                          stroke={isHovered ? C.text : day.isToday ? C.goldMid : day.isFuture ? C.divider : "none"}
                          strokeWidth={isHovered ? 2 : day.isToday ? 1.5 : 0.5}
                        />
                        {!day.isFuture && day.count > 0 && (
                          <text x={x + CELL / 2} y={y + CELL / 2 + 4}
                            textAnchor="middle" fontSize="11" fontWeight="700"
                            fill={day.count > 8 ? "#fff" : C.textDim} fontFamily="'Inter', sans-serif"
                            style={{ pointerEvents: "none" }}>
                            {day.count}
                          </text>
                        )}
                      </g>
                    );
                  })
                )}
              </svg>
              {/* Tooltip hover */}
              {heatTip && (
                <div style={{ marginTop: "0.3rem", fontSize: "0.62rem", color: C.textDim, fontFamily: "'Inter', sans-serif", textAlign: "right", minHeight: "1rem" }}>
                  {heatTip.ds.split("-").reverse().join("/")} · {heatTip.count === 1 ? "1 revisão" : `${heatTip.count} revisões`}
                </div>
              )}
              {!heatTip && <div style={{ minHeight: "1rem", marginTop: "0.3rem" }} />}
              {/* Legenda */}
              <div style={{ display: "flex", alignItems: "center", gap: "4px", marginTop: "0.1rem", justifyContent: "flex-end" }}>
                <span style={{ fontSize: "0.6rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginRight: "2px" }}>Menos</span>
                {[C.heatmapEmpty, C.gold+"66", C.goldMid+"aa", C.goldMid, C.green].map((bg, i) => (
                  <div key={i} style={{ width: "12px", height: "12px", borderRadius: "2px", background: bg }} />
                ))}
                <span style={{ fontSize: "0.6rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginLeft: "2px" }}>Mais</span>
              </div>
            </div>
          </div>
        );

        // ── AGENDA: hoje + 6 próximos dias ───────────────────────────────────
        const listaRevisoes = revisoes || [];
        const revisoesMap = {};
        listaRevisoes.forEach(r => {
          if (!revisoesMap[r.data]) revisoesMap[r.data] = [];
          revisoesMap[r.data].push(r);
        });

        // 7 dias: hoje (offset=0) até +6
        const dias = Array.from({ length: 7 }, (_, i) => {
          const d = new Date(); d.setDate(d.getDate() + i);
          const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
          return {
            ds, isToday: i === 0,
            weekDay: ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"][d.getDay()],
            dayNum: d.getDate(),
          };
        });

        const srsMap = {};
        cards.forEach(c => {
          if (!c.nextReview) return;
          if (!srsMap[c.nextReview]) srsMap[c.nextReview] = { fail: 0, hard: 0, good: 0, easy: 0, total: 0 };
          const lastKey = c.reviewHistory?.length ? c.reviewHistory[c.reviewHistory.length - 1].key : "fail";
          if (srsMap[c.nextReview][lastKey] !== undefined) srsMap[c.nextReview][lastKey]++;
          srsMap[c.nextReview].total++;
        });

        const RATING_COLORS = { fail: "#ff0008", hard: "#ba8404", good: "#259404", easy: "#0011ff" };
        const RATING_LABELS = { fail: "Errei", hard: "Difícil", good: "Média", easy: "Fácil" };

        const handleAddRevisao = () => {
          if (!novaRevisao.texto.trim() || !novaRevisao.data) return;
          const nova = { id: mkId(), texto: novaRevisao.texto.trim(), data: novaRevisao.data, concluida: false, tipo: "manual" };
          onRevisoesChange([...listaRevisoes, nova]);
          setNovaRevisao({ texto: "", data: todayLocal() });
        };
        const handleToggleRevisao = (id) => onRevisoesChange(listaRevisoes.map(r => r.id === id ? { ...r, concluida: !r.concluida } : r));
        const handleDeleteRevisao  = (id) => onRevisoesChange(listaRevisoes.filter(r => r.id !== id));
        const handleIniciarSRS = (ds, srs) => {
          const cardsDodia = cards.filter(c => c.nextReview === ds);
          setRevisaoSRSModal({ ds, cards: cardsDodia, total: srs.total });
          setSrsQtd(Math.min(srs.total, 10));
        };

        const agendaBlock = (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, overflow: "hidden", display: "flex", flexDirection: "column" }}>
            {/* Cabeçalho */}
            <div style={{ padding: "0.5rem 1rem", borderBottom: `1px solid ${C.divider}`, background: C.surface }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Agenda da semana</label>
            </div>
            {/* Formulário lembrete */}
            <div style={{ padding: "0.6rem 1rem", borderBottom: `1px solid ${C.divider}`, display: "flex", gap: "0.5rem", alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 180px" }}>
                <div style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "0.2rem" }}>Lembrete</div>
                <input value={novaRevisao.texto}
                  onChange={e => setNovaRevisao(p => ({ ...p, texto: e.target.value }))}
                  onKeyDown={e => { if (e.key === "Enter") handleAddRevisao(); }}
                  placeholder="Ex: Rever Direito Civil"
                  style={{ width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.4rem 0.65rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "10px", boxSizing: "border-box" }} />
              </div>
              <div style={{ flex: "0 0 auto" }}>
                <div style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "0.2rem" }}>Data</div>
                <input type="date" value={novaRevisao.data}
                  onChange={e => setNovaRevisao(p => ({ ...p, data: e.target.value }))}
                  style={{ background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.4rem 0.65rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "10px", colorScheme: "auto" }} />
              </div>
              <button onClick={handleAddRevisao} disabled={!novaRevisao.texto.trim()}
                style={{ height: "34px", padding: "0 1rem", background: novaRevisao.texto.trim() ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.divider, color: novaRevisao.texto.trim() ? "#fff" : C.textFaint, border: "none", borderRadius: "10px", fontSize: "0.74rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: novaRevisao.texto.trim() ? "pointer" : "not-allowed", whiteSpace: "nowrap" }}>
                + Add
              </button>
            </div>
            {/* 7 dias — desktop: linha horizontal, mobile: coluna */}
            <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "repeat(7, 1fr)", flex: 1 }}>
              {dias.map((dia, di) => {
                const srs     = srsMap[dia.ds];
                const manuais = revisoesMap[dia.ds] || [];
                const hasContent = (srs && srs.total > 0) || manuais.length > 0;
                return (
                  <div key={dia.ds} style={{
                    borderRight:  !isMobile && di < 6 ? `1px solid ${C.divider}` : "none",
                    borderBottom: isMobile  && di < 6 ? `1px solid ${C.divider}` : "none",
                    padding: "0.65rem 0.6rem 0",
                    background: dia.isToday ? C.surface : "transparent",
                    display: "flex", flexDirection: "column", minHeight: isMobile ? undefined : "160px",
                  }}>
                    {/* Cabeçalho do dia */}
                    <div style={{ marginBottom: "0.45rem", display: "flex", alignItems: "baseline", gap: "0.3rem", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "1.2rem", fontWeight: "bold", lineHeight: 1, color: dia.isToday ? C.goldMid : C.text, fontFamily: "'Inter', sans-serif" }}>{dia.dayNum}</span>
                      <span style={{ fontSize: "0.62rem", color: dia.isToday ? C.goldMid : C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: dia.isToday ? "bold" : "normal" }}>{dia.weekDay}</span>
                      {dia.isToday && <span style={{ fontSize: "0.48rem", background: C.goldMid, color: "#fff", borderRadius: "3px", padding: "0.05rem 0.28rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginLeft: "auto" }}>hoje</span>}
                    </div>

                    {/* Linha separadora minimalista */}
                    {srs && srs.total > 0 && (
                      <div style={{ height: "1px", background: C.divider, opacity: 0.5, margin: "0 -0.6rem 0.4rem" }} />
                    )}
                    {/* Badges SRS — quadrados com número, máx 2 por linha, centralizados */}
                    {srs && srs.total > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", marginBottom: "0.3rem" }}>
                          {["fail","hard","good","easy"].filter(k => srs[k] > 0).map(k => (
                            <div key={k}
                              title={RATING_LABELS[k]}
                              style={{ display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", background: RATING_COLORS[k]+"22", border: `1.5px solid ${RATING_COLORS[k]}55`, borderRadius: "8px", padding: "6px 4px", gap: "2px" }}>
                              <span style={{ fontSize: "0.88rem", color: RATING_COLORS[k], fontFamily: "'Inter', sans-serif", fontWeight: "bold", lineHeight: 1 }}>{srs[k]}</span>
                              <span style={{ fontSize: "0.42rem", color: RATING_COLORS[k], fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.06em", opacity: 0.8 }}>{RATING_LABELS[k]}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Lembretes manuais */}
                    {manuais.map(r => (
                      <div key={r.id} style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.25rem", background: C.surface, border: `1px solid ${C.divider}`, borderRadius: "10px", padding: "0.3rem 0.45rem" }}>
                        <button onClick={() => handleToggleRevisao(r.id)}
                          aria-label={r.concluida ? "Desmarcar" : "Concluir"}
                          style={{ width: "14px", height: "14px", minWidth: "14px", borderRadius: "3px", border: `1.5px solid ${r.concluida ? C.green : C.border}`, background: r.concluida ? C.green : "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          {r.concluida && <span style={{ fontSize: "0.5rem", color: "#fff", lineHeight: 1 }}>✓</span>}
                        </button>
                        <span style={{ flex: 1, fontSize: "0.68rem", color: r.concluida ? C.textFaint : C.text, fontFamily: "'Inter', sans-serif", textDecoration: r.concluida ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.texto}</span>
                        <button onClick={() => handleDeleteRevisao(r.id)}
                          aria-label="Excluir"
                          style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.7rem", lineHeight: 1, padding: 0, opacity: 0.5, flexShrink: 0 }}>✕</button>
                      </div>
                    ))}

                    {!hasContent && (
                      <div style={{ fontSize: "0.56rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center", opacity: 0.5, flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>—</div>
                    )}
                    {/* Botão revisar — fixo no rodapé da coluna */}
                    {srs && srs.total > 0 && (
                      <div style={{ marginTop: "auto" }}>
                        <div style={{ height: "1px", background: C.divider, opacity: 0.5, margin: "0 -0.6rem" }} />
                        <button onClick={() => handleIniciarSRS(dia.ds, srs)}
                          style={{ width: "100%", background: "transparent", border: "none", color: C.goldMid, padding: "0.5rem 0", fontSize: "0.68rem", fontFamily: "'Lora', Georgia, serif", cursor: "pointer", textAlign: "center", fontWeight: "bold", letterSpacing: "0.05em" }}>
                          ▶ Revisar {srs.total}
                        </button>
                      </div>
                    )}
                    {!srs && <div style={{ height: "0.65rem" }} />}
                  </div>
                );
              })}
            </div>
          </div>
        );

        return (
          <>
            {/* Modal SRS */}
            {revisaoSRSModal && (
              <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 900, padding: "1rem" }}
                onClick={() => setRevisaoSRSModal(null)}>
                <div onClick={e => e.stopPropagation()} style={{ background: C.bg, border: `1px solid ${C.borderStrong}`, borderRadius: "16px", padding: "1.4rem", maxWidth: "340px", width: "100%", boxShadow: C.shadowCard }}>
                  <div style={{ fontSize: "0.92rem", color: C.text, marginBottom: "0.25rem" }}>Iniciar revisão</div>
                  <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginBottom: "1.1rem" }}>
                    {revisaoSRSModal.total} card{revisaoSRSModal.total !== 1 ? "s" : ""} agendado{revisaoSRSModal.total !== 1 ? "s" : ""} para {revisaoSRSModal.ds.split("-").reverse().join("/")}
                  </div>
                  <label style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", display: "block", marginBottom: "0.35rem" }}>Quantos revisar?</label>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginBottom: "1.1rem" }}>
                    <input type="range" min={1} max={revisaoSRSModal.total} value={srsQtd}
                      onChange={e => setSrsQtd(Number(e.target.value))} style={{ flex: 1 }} />
                    <span style={{ fontSize: "1rem", fontWeight: "bold", color: C.goldMid, fontFamily: "'Inter', sans-serif", minWidth: "32px", textAlign: "right" }}>{srsQtd}</span>
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button onClick={() => setRevisaoSRSModal(null)} style={{ flex: 1, background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.55rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "10px" }}>Cancelar</button>
                    <button onClick={() => {
                      const pool = revisaoSRSModal.cards.slice(0, srsQtd);
                      setRevisaoSRSModal(null);
                      if (pool.length > 0 && typeof onRevisoesChange === "function") {
                        onRevisoesChange([...listaRevisoes, { _srsSession: true, cardIds: pool.map(c => c.id), id: "_srs_tmp" }]);
                      }
                    }} style={{ flex: 1, background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, border: "none", color: "#fff", padding: "0.55rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: "pointer", borderRadius: "10px" }}>
                      ▶ Iniciar
                    </button>
                  </div>
                </div>
              </div>
            )}
            {/* Desktop: lado a lado 50/50 | Mobile: coluna */}
            <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "1fr 1fr", gap: "0.65rem" }}>
              {heatmapBlock}
              {agendaBlock}
            </div>
          </>
        );
      })()}

    </div>
  );
});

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

  // ── Lei Seca tab states ──
  const [lsInput, setLsInput] = useState("");
  const [lsRamo, setLsRamo] = useState("");
  const [lsResult, setLsResult] = useState(null);
  const [lsLoading, setLsLoading] = useState(false);
  const [lsStatus, setLsStatus] = useState(null);
  const [lsProgress, setLsProgress] = useState(0);
  const [lsProgressMsg, setLsProgressMsg] = useState("");
  const [lsGenMateria, setLsGenMateria] = useState("");
  const [lsGenSub, setLsGenSub] = useState("");
  const [lsGenLoading, setLsGenLoading] = useState(false);
  const [lsGenStatus, setLsGenStatus] = useState(null);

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

  const studyHook = useStudyHook(cards, derivedMaterias, derivedSubcatMap, lastFails, handleRate, persist);
  const { studyMateria, setStudyMateria, studySub, setStudySub, studyFilter, setStudyFilter, focusQueue, setFocusQueue, studyPool, studyDue, startFocus, handleSessionEnd } = studyHook;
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
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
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
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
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
  }, [authToken]);

  // Busca flags resolvidas por tipo de chave + overrides por usuário.
  useEffect(() => {
    if (!authToken) return;

    const loadFlags = async () => {
      try {
        const res = await fetch("/api/flags", {
          credentials: "include",
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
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
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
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
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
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
    const c = data.cards || []; const a = data.archived || [];
    const sk = data.stats?.streak || { count: 0, lastDate: null };
    const dg = data.stats?.dailyGoal || 20; const lf = data.stats?.lastFails || [];
    const sabRaw = data.statsActivityByDay || data.stats?.statsActivityByDay || data.stats?.activityByDay || null;
    const sab = sabRaw && typeof sabRaw === "object" && Object.keys(sabRaw).length ? sabRaw : null;
    const slge = data.statsLastGoalEdit || data.stats?.statsLastGoalEdit || data.stats?.lastGoalEdit || null;
    setCards(c); setArchived(a); setStreak(sk); setDailyGoal(dg); setLastFails(lf);
    setStatsActivityByDay(sab);
    setStatsLastGoalEdit(slge);
    setRevisoes(data.revisoes || []);
    persist({ cards: c, archived: a, streak: sk, dailyGoal: dg, lastFails: lf, statsActivityByDay: sab, statsLastGoalEdit: slge, revisoes: data.revisoes || [] });
  }, [persist]);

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
          headers: {
            "Content-Type": "application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ payload: input.trim(), subject: mat, subcats }),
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
        if (res.status === 401) {
          setLsStatus({ type: "err", msg: "Sessão expirada. Faça login novamente para usar a explicação." });
          setLsLoading(false);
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
  }, [input, loading, genMateria, derivedMaterias, genSubmateria, derivedSubcatMap, cards, persist, authToken]);

  const handleSaveCard = useCallback((updated) => {
    updateCard(updated); setEditingCard(null); setShowManualCreate(false);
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
    const leiMatch = dispositivo.match(/\b(C[PF]|CC|CDC|CLT|CF|CTN|CPC|CPP|ECA|LCP|LEP|CP|LINDB)\b/i)
      || dispositivo.match(/Lei\s*(?:n[.ºo°]?\s*)?[\d.]+/i);
    const lei = leiMatch ? leiMatch[0] : "";
    return { artigo, lei };
  }, []);

  // ── Caderno: salvar explicação — abre modal para editar antes de confirmar ──
  const handleSaveToCaderno = useCallback((item, idx) => {
    const { artigo, lei } = extractArticle(item.dispositivo);
    const materia = lsRamo.trim() || lsGenMateria.trim() || "Geral";
    const categoria = lsGenSub.trim();
    setCadernoSaveModal({
      item: { ...item },
      artigo,
      lei,
      materia,
      categoria,
      idx,
    });
  }, [extractArticle, lsGenMateria, lsGenSub, lsRamo]);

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
      // Find or create the bloco for this article and law. Same artigo in different leis must stay separated.
      let bloco = page.blocos.find(b => b.artigo === artigo && (b.lei?.trim() || "") === normalizedLei);
      if (!bloco) {
        bloco = { id: mkId(), artigo, titulo: "", categoria: categoria?.trim() || "", lei: normalizedLei, explicacoes: [], cardIds: [], anotacao: "", createdAt: new Date().toISOString() };
        page.blocos.push(bloco);
      } else if (!bloco.categoria && categoria?.trim()) {
        bloco.categoria = categoria.trim();
      }
      // Check for duplicate dispositivo
      const existing = bloco.explicacoes.find(e => e.dispositivo === dispositivo);
      if (existing) {
        // Open dedup modal instead of saving directly
        setCadernoDedupModal({
          materia, artigo, dispositivo,
          resultItemId: item.id,
          existingExp: existing,
          newExp: {
            id: mkId(), dispositivo,
            ...normalizedExp,
            savedAt: new Date().toISOString(),
          },
        });
        return prev; // don't update yet
      }
      // No duplicate — add new explicacao
      bloco.explicacoes.push({
        id: mkId(), dispositivo,
        ...normalizedExp,
        savedAt: new Date().toISOString(),
      });
      persist({ caderno: updated });
      return updated;
    });
    setCadernoSaveModal(null);
    // Remove the saved item from lsResult by stable id
    setLsResult(prev => {
      if (!prev || !Array.isArray(prev)) return prev;
      const filtered = prev.filter(r => r.id !== item.id);
      return filtered.length > 0 ? filtered : null;
    });
  }, [persist]);

  // ── Caderno: resolver DEDUP (user picks which explanation to keep) ──
  const handleDedupResolve = useCallback((keepNew) => {
    if (!cadernoDedupModal) return;
    const { materia, artigo, dispositivo, existingExp, newExp } = cadernoDedupModal;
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
    setLsResult(prev => {
      if (!prev || !Array.isArray(prev)) return prev;
      const removeId = cadernoDedupModal.resultItemId || cadernoDedupModal.newExp.id;
      const filtered = prev.filter(r => r.id !== removeId);
      return filtered.length > 0 ? filtered : null;
    });
    setCadernoDedupModal(null);
  }, [cadernoDedupModal, persist]);

  // ── Lei Seca: explicar dispositivos ────────────────────────────────────────
  const handleExplain = useCallback(async () => {
    if (!lsInput.trim() || !lsRamo.trim() || lsLoading) return;
    setLsLoading(true); setLsStatus(null); setLsResult(null); setLsGenStatus(null);
    setLsProgress(0); setLsProgressMsg("");
    const MAX_ATTEMPTS = 2;
    const HARD_TIMEOUT_MS = 10 * 60 * 1000; // 10 min (limite absoluto)
    const IDLE_TIMEOUT_MS = 90 * 1000; // 90s sem atividade de stream
    let finalError = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const ctrl = new AbortController();
      let hardTimedOut = false;
      let idleTimedOut = false;
      let idleTimer = null;
      const hardTimer = setTimeout(() => {
        hardTimedOut = true;
        ctrl.abort();
      }, HARD_TIMEOUT_MS);
      const touchActivity = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          idleTimedOut = true;
          ctrl.abort();
        }, IDLE_TIMEOUT_MS);
      };
      touchActivity();

      try {
        let res;
        try {
          res = await fetch("/api/explain", {
            method: "POST",
            signal: ctrl.signal,
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({ payload: lsInput.trim(), materia: lsRamo.trim() }),
          });
        } catch (err) {
          if (err.name === "AbortError") {
            if (hardTimedOut) throw new Error("timeout_hard");
            if (idleTimedOut) throw new Error("timeout_idle");
            throw new Error("timeout_explain");
          }
          throw err;
        }

        if (!res.ok) {
          let errData;
          try { errData = await res.json(); } catch { errData = {}; }
          if (res.status === 429 && errData.limitReached) {
            setLsStatus({ type: "err", msg: errData.error });
            setLsLoading(false);
            clearTimeout(hardTimer);
            if (idleTimer) clearTimeout(idleTimer);
            return;
          }
          if (res.status === 401) {
            setLsStatus({ type: "err", msg: "Sessão expirada. Faça login novamente para usar a explicação." });
            setLsLoading(false);
            clearTimeout(hardTimer);
            if (idleTimer) clearTimeout(idleTimer);
            return;
          }
          throw new Error(errData.error || `Erro na API: ${res.status}`);
        }

        const contentType = res.headers.get("content-type") || "";

        if (contentType.includes("text/event-stream")) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let streamDone = false;

          while (!streamDone) {
            let chunk;
            try {
              chunk = await reader.read();
            } catch (readErr) {
              const rawMsg = String(readErr?.message || readErr || "");
              const lower = rawMsg.toLowerCase();
              if (hardTimedOut) throw new Error("timeout_hard");
              if (idleTimedOut) throw new Error("timeout_idle");
              if (lower.includes("bodystreambuffer was aborted") || lower.includes("stream") || lower.includes("aborted")) {
                throw new Error("stream_interrupted");
              }
              throw readErr;
            }
            const { done, value } = chunk;
            if (done) break;
            touchActivity();

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              if (!line.startsWith("data: ")) continue;
              const payload = line.slice(6).trim();
              if (payload === "[DONE]") { streamDone = true; break; }

              try {
                const evt = JSON.parse(payload);
                if (evt.error) throw new Error(evt.error);

                if (evt.progress !== undefined) {
                  setLsProgress(evt.progress);
                  if (evt.message) setLsProgressMsg(evt.message);
                }

                if (evt.result) {
                  setLsResult(evt.result.map((item) => ({ id: item.id || mkId(), ...item })));
                  if (evt.result.length > 0) setGenUsedToday(prev => prev + 1);
                  setLsStatus({ type: "ok", count: evt.result.length });
                  if (evt.logs) setDevLogs({ endpoint: "explain", logs: evt.logs, ts: Date.now() });
                }
              } catch (parseErr) {
                if (parseErr.message && !parseErr.message.includes("JSON")) throw parseErr;
              }
            }
          }
        } else {
          setGenUsedToday(prev => prev + 1);
          let parsed;
          try { parsed = await res.json(); } catch { throw new Error("Resposta inválida da IA. Tente novamente."); }

          if (!Array.isArray(parsed) || parsed.length === 0) {
            setLsStatus({ type: "err", msg: "Texto insuficiente para explicação jurídica." });
            setLsLoading(false);
            clearTimeout(hardTimer);
            if (idleTimer) clearTimeout(idleTimer);
            return;
          }

          setLsResult(parsed.map((item) => ({ id: item.id || mkId(), ...item })));
          setLsStatus({ type: "ok", count: parsed.length });
        }

        clearTimeout(hardTimer);
        if (idleTimer) clearTimeout(idleTimer);
        finalError = null;
        break;
      } catch (err) {
        clearTimeout(hardTimer);
        if (idleTimer) clearTimeout(idleTimer);
        const msg = String(err?.message || "");
        const isRetryableInterruption = msg === "stream_interrupted";

        if (isRetryableInterruption && attempt < MAX_ATTEMPTS) {
          setLsStatus({ type: "loading", msg: "Conexão instável detectada. Tentando novamente..." });
          await new Promise((resolve) => setTimeout(resolve, 700));
          continue;
        }

        if (msg === "timeout_hard") finalError = new Error("Tempo limite máximo (10min). Tente dividir o texto em partes menores.");
        else if (msg === "timeout_idle") finalError = new Error("Sem atividade de processamento por 90s. Tente novamente.");
        else if (msg === "timeout_explain") finalError = new Error("Tempo limite. Tente com menos dispositivos.");
        else if (msg === "stream_interrupted") finalError = new Error("A conexão da explicação foi interrompida. Tente novamente em alguns segundos.");
        else finalError = err;
        break;
      }
    }

    if (finalError) setLsStatus({ type: "err", msg: finalError.message || "Erro ao explicar." });
    setLsLoading(false);
    setLsProgress(0);
    setLsProgressMsg("");
    setLsInput("");
  }, [lsInput, lsRamo, lsLoading, authToken]);

  // ── Lei Seca: gerar flashcards a partir da explicação ──────────────────────
  const handleGenerateFromExplanation = useCallback(async () => {
    if (!lsResult || lsGenLoading) return;
    setLsGenLoading(true); setLsGenStatus(null);

    const anatomiaText = (a) => "";
    const exemplosText = (e) => Array.isArray(e) ? e.join("\n") : String(e || "");
    const explanationText = lsResult.map(item =>
      `${item.dispositivo}\n${item.explicacao || ""}\n${exemplosText(item.exemplos)}\n${item.jurisprudencia || ""}`
    ).join("\n\n---\n\n");

    const mat = lsGenMateria.trim() || "Geral";
    const subcats = lsGenSub.trim() ? [lsGenSub.trim()] : [];

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);

    try {
      setLsGenStatus({ type: "loading" });

      let res;
      try {
        res = await fetch("/api/generate", {
          method: "POST",
          signal: ctrl.signal,
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ payload: explanationText, subject: mat, subcats }),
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
        if (res.status === 401) {
          localStorage.removeItem('authToken');
          setAuthToken(null);
          setUser(null);
          setLsGenStatus({ type: "err", msg: errData.error || "Sessão expirada. Faça login novamente." });
          setLsGenLoading(false);
          return;
        }
        if (res.status === 429 && errData.limitReached) {
          setLsGenStatus({ type: "err", msg: errData.error });
          setLsGenLoading(false);
          return;
        }
        throw new Error(errData.error || `Erro na API: ${res.status}`);
      }

      setGenUsedToday(prev => prev + 1);

      let parsed;
      try {
        const raw = await res.json();
        if (raw && !Array.isArray(raw) && Array.isArray(raw.cards)) {
          parsed = raw.cards;
          if (raw.logs) setDevLogs({ endpoint: "generate (lei seca)", logs: raw.logs, elapsed: raw.elapsed, ts: Date.now() });
        } else {
          parsed = raw;
        }
      } catch { throw new Error("Resposta inválida."); }

      if (!Array.isArray(parsed) || parsed.length === 0) {
        setLsGenStatus({ type: "err", msg: "Não foi possível gerar cards." });
        setLsGenLoading(false);
        return;
      }

      const nc = parsed
        .map(item => ({
          front:    (item.frente || "").trim(),
          back:     (item.verso_resposta || "").trim(),
          citation: (item.verso_fundamentacao || "").trim(),
          materia:    mat,
          submateria: lsGenSub.trim() || "",
          id: mkId(),
          createdAt: new Date().toISOString(),
        }))
        .filter(c => c.front.length > 10 && c.back.length > 5);

      if (!nc.length) {
        setLsGenStatus({ type: "err", msg: "Não foi possível gerar cards." });
        setLsGenLoading(false);
        return;
      }

      const updated = [...cards, ...nc];
      setCards(updated);
      persist({ cards: updated });
      setLsGenStatus({ type: "ok", count: nc.length });
    } catch (err) {
      clearTimeout(timer);
      setLsGenStatus({ type: "err", msg: err.message || "Erro ao gerar." });
    }
    setLsGenLoading(false);
  }, [lsResult, lsGenLoading, lsGenMateria, lsGenSub, cards, persist, authToken, setCards]);

  // ── Caderno: gerar flashcards a partir de artigo salvo ────────────────────
  const handleGenerateFromCadernoBloco = useCallback(async (explicacoes, materia, categoria = "") => {
    if (!explicacoes || !explicacoes.length || lsGenLoading) return;
    setLsGenLoading(true); setLsGenStatus(null);
    const exemplosText = (e) => Array.isArray(e) ? e.join("\n") : String(e || "");
    const explanationText = explicacoes.map(item =>
      `${item.dispositivo}\n${item.explicacao || ""}\n${exemplosText(item.exemplos)}\n${item.jurisprudencia || ""}`
    ).join("\n\n---\n\n");
    const mat = (materia || "").trim() || "Geral";
    const sub = (categoria || "").trim();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      let res;
      try {
        res = await fetch("/api/generate", {
          method: "POST", signal: ctrl.signal, credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ payload: explanationText, subject: mat, subcats: sub ? [sub] : [] }),
        });
        clearTimeout(timer);
      } catch (err) {
        clearTimeout(timer);
        if (err.name === "AbortError") throw new Error("Tempo limite (90s).");
        throw err;
      }
      if (!res.ok) {
        let errData; try { errData = await res.json(); } catch { errData = {}; }
        if (res.status === 401) {
          localStorage.removeItem('authToken');
          setAuthToken(null);
          setUser(null);
          setLsGenStatus({ type: "err", msg: errData.error || "Sessão expirada. Faça login novamente." });
          setLsGenLoading(false);
          return;
        }
        if (res.status === 429 && errData.limitReached) {
          setLsGenStatus({ type: "err", msg: errData.error });
          setLsGenLoading(false); return;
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
        setLsGenStatus({ type: "err", msg: "Não foi possível gerar cards." });
        setLsGenLoading(false); return;
      }
      const nc = parsed
        .map(item => ({
          front: (item.frente || "").trim(), back: (item.verso_resposta || "").trim(),
          citation: (item.verso_fundamentacao || "").trim(),
          materia: mat, submateria: sub, id: mkId(), createdAt: new Date().toISOString(),
        }))
        .filter(c => c.front.length > 10 && c.back.length > 5);
      if (!nc.length) {
        setLsGenStatus({ type: "err", msg: "Não foi possível gerar cards." });
        setLsGenLoading(false); return;
      }
      const updated = [...cards, ...nc];
      setCards(updated); persist({ cards: updated });
      setLsGenStatus({ type: "ok", count: nc.length });
    } catch (err) {
      clearTimeout(timer);
      setLsGenStatus({ type: "err", msg: err.message || "Erro ao gerar." });
    }
    setLsGenLoading(false);
  }, [lsGenLoading, cards, persist, setCards]);

  const handleRateWithStreak = useCallback((cardId, key) => {
    const newCards = handleRate(cardId, key);
    if (newCards) {
      const t = todayLocal();
      const y = yesterdayLocal();
      const todayCount = newCards.reduce(
        (s, c) => s + (c.reviewHistory?.filter((r) => r.date === t).length || 0), 0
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
    }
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
      const lastKey = c.reviewHistory?.length ? c.reviewHistory[c.reviewHistory.length - 1].key : null;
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
  const tabSt = useCallback((act) => ({
    background: act ? C.gold + "18" : "none", border: "none",
    padding: isMobile ? "0.65rem 0.6rem" : "0.72rem 1rem",
    fontSize: isMobile ? "0.65rem" : "0.67rem",
    letterSpacing: "0.08em", textTransform: "uppercase", fontFamily: "'Inter', sans-serif",
    cursor: "pointer", color: act ? C.gold : C.textFaint,
    borderBottom: act ? `2px solid ${C.goldMid}` : "2px solid transparent",
    borderRadius: act ? "8px 8px 0 0" : "0",
    marginBottom: "-1px", whiteSpace: "nowrap", fontWeight: act ? 600 : 500,
    transition: "color 0.2s, border-color 0.2s, background 0.2s",
  }), [isMobile, C]);

  const secLbl = useMemo(() => ({ ...ST.secLblBase, color: C.textFaint }), [C]);
  const secLblLong = useMemo(() => ({ ...ST.secLblLongBase, color: C.textDim }), [C]);

  const hdrBtnSt = useMemo(() => ({
    background: "none", border: `1px solid ${C.border}`, color: C.textFaint,
    padding: "0.32rem 0.5rem", cursor: "pointer", borderRadius: "10px",
    display: "flex", alignItems: "center", justifyContent: "center",
    transition: "border-color 0.2s, background 0.2s",
  }), [C]);

  const textInpSt = useMemo(() => ({
    background: C.inputBg, border: `1px solid ${C.border}`, color: C.text,
    padding: "0 12px", fontSize: "12px", fontFamily: "var(--font-ui)",
    height: "40px", outline: "none", borderRadius: "8px", boxSizing: "border-box",
    transition: "border-color 0.15s",
  }), [C]);

  const handleInputFocus = useCallback((e) => { e.target.style.borderColor = C.borderStrong; }, [C]);
  const handleInputBlur  = useCallback((e) => { e.target.style.borderColor = C.border; }, [C]);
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
        authToken={authToken}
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
        <ContaModal user={user} authToken={authToken} keyType={keyType} genUsedToday={genUsedToday} genLimit={genLimit} genExpiresAt={genExpiresAt} activatedKey={activatedKey}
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
      <header style={{ padding: isMobile ? "0.75rem 1rem" : "0.9rem 1.6rem", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem", background: C.surface, backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <BalancaIcon color={C.goldMid} size={isMobile ? 28 : 34} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <h1 style={{ margin: 0, fontSize: isMobile ? "0.95rem" : "1.1rem", fontWeight: 600, color: C.text, fontFamily: "'Lora', Georgia, serif", display: 'inline-flex', alignItems: 'center' }}>Flashcards Jurídicos</h1>
            {canAccessBeta && (
              <span style={{ display: "inline-flex", alignItems: "center", marginLeft: "0.25rem", padding: "0.06rem 0.5rem", borderRadius: "999px", fontSize: isMobile ? "0.48rem" : "0.56rem", fontFamily: "'Inter', sans-serif", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.goldMid, border: `1px solid ${C.goldMid}55`, background: `${C.goldLight}22` }}>
                BETA
              </span>
            )}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
          <button onClick={() => setShowArchive(true)} style={{ ...hdrBtnSt, position: "relative" }} aria-label="Arquivo">
            <Icons.Archive color={C.textFaint} size={16} />
            {archived.length > 0 && (
              <span style={{ position: "absolute", top: "-5px", right: "-5px", background: C.goldMid, color: "#fff", fontSize: "0.48rem", borderRadius: "50%", width: "15px", height: "15px", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Inter', sans-serif", fontWeight: 700 }}>{archived.length}</span>
            )}
          </button>
          <button onClick={() => setShowConta(true)} title="Minha Conta" aria-label="Minha Conta" style={hdrBtnSt}>
            <Icons.User color={C.textFaint} size={16} />
          </button>
          <button onClick={toggleDark} title={dark === 'light' ? 'Modo escuro' : dark === 'dark' ? 'Modo AMOLED' : 'Modo claro'} aria-label="Alternar tema" style={hdrBtnSt}>
            {dark === 'amoled'
              ? <Icons.Sun  color={C.textFaint} size={16} />
              : dark === 'dark'
              ? <Icons.Star color={C.textFaint} size={16} />
              : <Icons.Moon color={C.textFaint} size={16} />
            }
          </button>
        </div>
      </header>

      <nav style={{ display: "flex", borderBottom: `1px solid ${C.border}`, padding: `0 ${isMobile ? "0.3rem" : "1.2rem"}`, background: C.surface, overflowX: "auto" }}>
        {[["cards", `Cards (${cards.length})`], ["estudar", "Estudar"], ["cadernos", "Cadernos"], ["stats", "Estatísticas"]].map(([key, label]) => (
          <button key={key} onClick={() => setActiveTab(key)} aria-selected={activeTab === key} role="tab" style={tabSt(activeTab === key)}>{label}</button>
        ))}
      </nav>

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
            {/* ── Linha lado a lado: Lei Seca (70%) + Gerar Flashcards (30%) ── */}
            <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, marginBottom: "1.5rem" }}>
              <div style={{ display: "flex", gap: "1rem", flexDirection: isMobile ? "column" : "row", alignItems: "stretch" }}>
                {/* Left column: matéria, subtítulo e botão (30%) */}
                <div style={{ flex: isMobile ? "1 1 auto" : "0 0 30%", minWidth: 0, display: "flex", flexDirection: "column", paddingRight: isMobile ? 0 : "0.5rem" }}>
                  <div className="section-eyebrow" style={{ marginBottom: "0.6rem" }}>📖 Lei Seca</div>

                  {/* Tipo de Direito — obrigatório */}
                  <div style={{ marginBottom: "0.5rem" }}>
                    <label style={secLbl}>
                      Disciplina <span style={{ color: C.red, fontWeight: 700 }}>*</span>
                    </label>
                    <select
                      className="custom-select"
                      value={lsRamo}
                      onChange={(e) => { setLsRamo(e.target.value); setLsGenMateria(e.target.value); }}
                      style={{ background: C.inputBg, borderColor: C.border, color: lsRamo ? C.text : C.textFaint }}
                      onFocus={handleInputFocus} onBlur={handleInputBlur}
                    >
                      <option value="">Selecione uma disciplina</option>
                      {ramoOptions.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>

                  {/* Subcategoria — opcional */}
                  <div style={{ marginBottom: "0.6rem" }}>
                    <label style={secLbl}>Categoria</label>
                    <input
                      value={lsGenSub}
                      onChange={(e) => setLsGenSub(e.target.value)}
                      placeholder="Ex: Crimes contra a vida, Lei de Improbidade..."
                      list="ls-sub-list"
                      style={{ ...textInpSt, width: "100%" }}
                      onFocus={handleInputFocus} onBlur={handleInputBlur}
                    />
                    <datalist id="ls-sub-list">
                      {(derivedSubcatMap[lsRamo] || []).map(s => <option key={s} value={s} />)}
                    </datalist>
                  </div>

                  {/* Spacer then button aligned to start/bottom */}
                  <div style={{ marginTop: "auto", display: "flex", justifyContent: "flex-start", gap: "0.5rem" }}>
                    <button
                      onClick={handleExplain}
                      disabled={lsLoading || !lsInput.trim() || !lsRamo.trim()}
                      className="btn-action"
                      style={{
                        height: "38px",
                        background: lsLoading || !lsInput.trim() || !lsRamo.trim() ? "#c8c0a8" : "transparent",
                        color: lsLoading || !lsInput.trim() || !lsRamo.trim() ? "#888" : C.gold,
                        border: lsLoading || !lsInput.trim() || !lsRamo.trim() ? "none" : `1.5px solid ${C.gold}`,
                        cursor: lsLoading || !lsInput.trim() || !lsRamo.trim() ? "not-allowed" : "pointer",
                        fontFamily: "'Inter', sans-serif", fontWeight: "bold", borderRadius: "10px",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        gap: "0.45rem", fontSize: "0.82rem", letterSpacing: "0.08em",
                        textTransform: "uppercase", whiteSpace: "nowrap",
                        padding: "0 1.4rem",
                        width: "100%",
                        transition: "background 0.2s, color 0.2s, border-color 0.2s",
                      }}
                    >
                      📖 Explicar Lei Seca
                    </button>
                  </div>
                  {explainEstimate && (
                    <div style={{ marginTop: "0.45rem", fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>
                      tempo estimado: {explainEstimate}
                    </div>
                  )}
                </div>

                {/* Right column: caixa para colar o texto (restante) */}
                <div style={{ flex: isMobile ? "1 1 auto" : "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <label htmlFor="ls-input" style={secLbl}>Cole artigos de lei para explicação detalhada</label>
                  <textarea id="ls-input" value={lsInput} onChange={(e) => setLsInput(e.target.value)}
                    placeholder={"Cole aqui artigos, parágrafos ou incisos de qualquer lei...\nEx: Art. 121 - Matar alguém:\nPena - reclusão, de seis a vinte anos."}
                    style={{ width: "100%", minHeight: isMobile ? "90px" : "120px", maxHeight: "400px", overflowY: "auto", flex: 1, background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.85rem", fontSize: "0.82rem", fontFamily: "'Lora', Georgia, serif", lineHeight: 1.75, resize: "none", outline: "none", boxSizing: "border-box", borderRadius: "12px", transition: "border-color 0.2s" }}
                    onFocus={handleInputFocus} onBlur={handleInputBlur} />
                </div>
              </div>

            {/* ── Loading / Error indicators (full width) ── */}
            {lsLoading && (
              <div style={{ marginBottom: "1rem", padding: "0.9rem 1.1rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.85rem", marginBottom: lsProgress > 0 ? "0.6rem" : 0 }}>
                  <div style={{ width: "18px", height: "18px", border: `2px solid ${C.border}`, borderTop: `2px solid ${C.goldMid}`, borderRadius: "50%", animation: "spin 0.8s linear infinite", flexShrink: 0 }} />
                  <span style={{ fontSize: "0.84rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.5, flex: 1 }}>
                    {lsProgressMsg || "Analisando os dispositivos legais, por favor aguarde..."}
                    {explainEstimate ? ` (estimado ${explainEstimate})` : ""}
                  </span>
                  {lsProgress > 0 && (
                    <span style={{ fontSize: "0.72rem", color: C.goldMid, fontFamily: "'Inter', sans-serif", fontWeight: "bold", flexShrink: 0 }}>
                      {lsProgress}%
                    </span>
                  )}
                </div>
                {lsProgress > 0 && (
                  <div style={{ height: "4px", background: C.border, borderRadius: "2px", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${lsProgress}%`, background: `linear-gradient(90deg,${C.gold},${C.goldMid})`, borderRadius: "2px", transition: "width 0.5s ease" }} />
                  </div>
                )}
              </div>
            )}

            {!lsLoading && lsStatus?.type === "err" && (
              <div style={{ marginBottom: "1rem", padding: "0.7rem 1rem", background: C.red + "14", border: `1px solid ${C.red}`, borderRadius: "10px", fontSize: "0.8rem", fontFamily: "'Inter', sans-serif", color: C.red }}>
                {lsStatus.msg}
              </div>
            )}

            {/* ── Resultado da explicação (full width) ── */}
            {lsResult && lsResult.length > 0 && (
              <div style={{ marginBottom: "1.5rem" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
                  <span style={{ fontSize: "0.58rem", letterSpacing: "0.12em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>
                    {lsResult.length} dispositivo{lsResult.length !== 1 ? "s" : ""} {lsStatus?.type === "ok" ? "explicado" : "carregando"}{lsResult.length !== 1 ? "s" : ""}
                  </span>
                  {!lsLoading && (
                    <button onClick={() => { setLsResult(null); setLsStatus(null); setLsGenStatus(null); }}
                      style={{ background: "none", border: `1px solid ${C.border}`, color: C.textFaint, padding: "0.3rem 0.65rem", fontSize: "0.65rem", cursor: "pointer", fontFamily: "'Inter', sans-serif", borderRadius: "999px" }}>
                      Limpar
                    </button>
                  )}
                </div>

                {lsResult.map((item, i) => {
                  const skeletonLine = (w = "100%") => (
                    <div key={w} style={{ height: "0.8rem", width: w, background: `linear-gradient(90deg, ${C.surface} 25%, ${C.border} 50%, ${C.surface} 75%)`, backgroundSize: "200% 100%", animation: "shimmer 1.5s infinite", borderRadius: "4px", marginBottom: "0.4rem" }} />
                  );
                  const skeletonBlock = (
                    <div style={{ marginBottom: "0.6rem" }}>
                      {skeletonLine("100%")}{skeletonLine("90%")}{skeletonLine("60%")}
                    </div>
                  );

                  return (
                  <div key={item.id || i} style={{ marginBottom: "1.2rem", padding: "1.2rem", background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", boxShadow: C.shadowCard }}>
                    {/* Card header: item number + action icons */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.75rem" }}>
                      <span style={{ fontSize: "0.55rem", letterSpacing: "0.1em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>
                        Dispositivo {i + 1} de {lsResult.length}
                      </span>
                    </div>
                    <div style={{ padding: "0.7rem 0.9rem", background: C.surface, borderRadius: "10px", borderLeft: `3px solid ${C.goldMid}`, marginBottom: "1rem", fontSize: "0.88rem", lineHeight: 1.7, color: C.textMid, fontFamily: "var(--font-body)", fontStyle: "italic" }}
                      dangerouslySetInnerHTML={{ __html: safeHtml(item.dispositivo) }}
                    />
                    <div style={{ marginBottom: "0.9rem" }}>
                      <div className="section-eyebrow" style={{ marginBottom: "0.35rem" }}>📖 Explicação Completa</div>
                      {item.explicacao === null ? skeletonBlock : (
                        <div
                          id={`ls-exp-${item.id || i}`}
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) => {
                            const newText = e.currentTarget.innerText;
                            setLsResult(prev => prev.map((it, idx) => idx === i ? { ...it, explicacao: newText } : it));
                          }}
                          style={{ fontSize: "0.84rem", lineHeight: 1.75, color: C.text, outline: "none", borderRadius: "6px", padding: isMobile ? "0.6rem" : "0.2rem", transition: "box-shadow 0.2s", cursor: "text" }}
                          dangerouslySetInnerHTML={{ __html: safeHtml(item.explicacao) }}
                        />
                      )}
                    </div>
                    <div style={{ marginBottom: "0.9rem" }}>
                      <div className="section-eyebrow" style={{ marginBottom: "0.35rem" }}>🎭 Exemplos Práticos</div>
                      {item.exemplos === null ? skeletonBlock : Array.isArray(item.exemplos) && item.exemplos.length > 0 ? (
                        <div style={{ fontSize: "0.84rem", lineHeight: 1.75, color: C.text }}>
                          {item.exemplos.map((ex, j) => (
                            <div key={j} className="exemplo-block">
                              <span className="exemplo-label">Exemplo {j + 1}</span>
                              <div dangerouslySetInnerHTML={{ __html: safeHtml(ex) }} />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ fontSize: "0.84rem", lineHeight: 1.75, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(String(item.exemplos || "")) }} />
                      )}
                    </div>
                    <div style={{ marginBottom: "0.5rem" }}>
                      <div className="section-eyebrow" style={{ marginBottom: "0.35rem" }}>⚖️ Jurisprudências</div>
                      <div style={{ fontSize: "0.84rem", lineHeight: 1.75, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(item.jurisprudencia || "Não foram encontradas súmulas ou jurisprudências diretamente relacionadas a este dispositivo.") }} />
                    </div>
                    <div style={{ marginTop: "0.7rem", paddingTop: "0.6rem", borderTop: `1px solid ${C.divider}`, fontSize: "0.7rem", color: C.textFaint, fontFamily: "var(--font-ui)" }}
                      dangerouslySetInnerHTML={{ __html: safeHtml(item.fundamentacao) }}
                    />
                    {/* Salvar no Caderno */}
                    {lsStatus?.type === "ok" && (
                      <button
                        onClick={() => handleSaveToCaderno(item, i)}
                        style={{
                          marginTop: "0.75rem", width: "100%", height: "34px",
                          background: "transparent", border: `1px solid ${C.gold}`,
                          color: C.gold, cursor: "pointer", borderRadius: "10px",
                          fontFamily: "'Inter', sans-serif", fontWeight: 600, fontSize: "0.72rem",
                          letterSpacing: "0.06em", display: "flex", alignItems: "center",
                          justifyContent: "center", gap: "0.4rem",
                          transition: "background 0.2s, color 0.2s",
                        }}
                      >
                        📓 Salvar no Caderno
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </div>

            {/* ── Divisor assimétrico ── */}
            <div style={{ position: "relative", margin: "1.2rem 0", height: "1px" }}>
              <div style={{ position: "absolute", left: 0, right: "60%", height: "1px", background: `linear-gradient(90deg, transparent, ${C.goldMid})` }} />
              <div style={{ position: "absolute", left: "40%", right: 0, height: "1px", background: `linear-gradient(90deg, ${C.goldMid}, transparent)` }} />
              <div style={{ position: "absolute", left: "50%", top: "-3px", transform: "translateX(-50%)", width: "7px", height: "7px", borderRadius: "50%", background: C.goldMid }} />
            </div>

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
              onGenerateFlashcards={handleGenerateFromCadernoBloco} lsGenLoading={lsGenLoading} lsGenStatus={lsGenStatus} allMaterias={allMaterias} allSubcatMap={derivedSubcatMap} />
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
        {canAccessBeta && (aiOpsSummary || devLogs) && (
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
              title="Logs de IA e debug"
            >
              🧾
            </button>
            {showLogsPanel && (
              <div style={{
                position: "fixed", bottom: "3.8rem", right: "1rem", zIndex: 900,
                width: isMobile ? "calc(100vw - 2rem)" : "460px", maxHeight: "55vh",
                background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px",
                boxShadow: "0 6px 24px rgba(0,0,0,0.26)", overflowY: "auto",
                color: C.text,
              }}>
                <div style={{ padding: "0.65rem 0.95rem", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", background: C.surface, borderRadius: "14px 14px 0 0" }}>
                  <span style={{ fontFamily: "'Inter', sans-serif", fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.textDim }}>
                    Logs unificados
                  </span>
                  <button onClick={() => setShowLogsPanel(false)} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.85rem" }}>✕</button>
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
                            <div style={{ color: C.text, fontSize: "0.82rem", marginBottom: "0.15rem" }}>
                              <span style={{ color: C.gold, fontWeight: 700 }}>{log.provider}</span>
                              <span style={{ color: C.textDim }}> · {log.model}</span>
                              {log.step && <span style={{ color: C.textDim }}> · {log.step}</span>}
                            </div>
                            {log.error && <div style={{ color: C.red, fontSize: "0.74rem", marginTop: "0.1rem" }}>{log.error}</div>}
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
