// src/components/study/FocusMode.jsx
import { useState, useEffect, useCallback, useMemo, useRef, memo, useLayoutEffect } from "react";
import { RATINGS, safeHtml, hasCloze, isLeech, getNextDays, focusFontSize } from "../../utils/appCore";
import { speakText, stopSpeech } from "../../utils/speech.js";
import { triggerHaptic } from "../../utils/haptics.js";
import Icons from "../Icons.jsx";

const FOCUS_FONT_STEPS = [1.2, 1.05, 0.92, 0.80, 0.70];
const MAX_SESSION_REINFORCE = 2;

const FocusMode = memo(({
  queue,
  onClose,
  onRate,
  onUndoRating,
  onSessionEnd,
  onFlag,
  onEditCard,
  cards: allCards,
  C,
  dark,
  isMobile,
}) => {
  const [sessionQueue, setSessionQueue] = useState(() =>
    (queue || []).map((c) => ({ card: c, reinforceCount: 0 }))
  );
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [hasFlipped, setHasFlipped] = useState(false);
  const [ceChoice, setCeChoice] = useState(null); // "CERTO" | "ERRADO" | null
  const [results, setResults] = useState([]);
  const [history, setHistory] = useState([]);
  const [done, setDone] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [timedMode, setTimedMode] = useState(0); // 0 = desligado, 30 = 30s, 60 = 60s
  const [timeLeft, setTimeLeft] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [swipeDir, setSwipeDir] = useState(null); // "left" | "right" | null

  const currentItem = sessionQueue[idx];
  const queueCard = currentItem?.card;
  // Busca o card atualizado do estado real para refletir edições e mudanças de flag em tempo real
  const card = (allCards && queueCard) ? (allCards.find((c) => c.id === queueCard.id) || queueCard) : queueCard;

  const isCloze = Boolean(card && (card.cardType === "cloze" || hasCloze(card.front)));
  const isCertoErrado = Boolean(card && card.cardType === "certo_errado");
  const leech = Boolean(card && isLeech(card));
  const isReinforce = (currentItem?.reinforceCount || 0) > 0;

  const pct = sessionQueue.length > 0 ? Math.round(((idx + 1) / sessionQueue.length) * 100) : 100;
  const timerRef = useRef(null);
  const touchStartRef = useRef({ x: 0, y: 0, time: 0 });
  const frontFocusButtonRef = useRef(null);
  const backFocusButtonRef = useRef(null);
  const frontFocusTextRef = useRef(null);
  const backFocusTextRef = useRef(null);
  const [focusFsIdx, setFocusFsIdx] = useState(2);
  const [focusCitation, setFocusCitation] = useState(false);

  const flip = useCallback(() => {
    stopSpeech();
    setSpeaking(false);
    triggerHaptic("flip");
    setFlipped((f) => !f);
    setHasFlipped(true);
    setFocusCitation(false);
  }, []);

  const handleUndo = useCallback(() => {
    if (history.length === 0 || done) return;
    stopSpeech();
    setSpeaking(false);
    triggerHaptic("tap");
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setResults((prev) => prev.slice(0, -1));
    if (last.wasRequeued && typeof last.prevQueueLength === "number") {
      setSessionQueue((prev) => prev.slice(0, last.prevQueueLength));
    }
    if (onUndoRating) {
      onUndoRating(last.cardSnapshot);
    }
    setIdx(last.idx);
    setFlipped(true);
    setHasFlipped(true);
    setCeChoice(last.ceChoice ?? null);
    if (timedMode > 0) setTimeLeft(timedMode);
  }, [history, done, onUndoRating, timedMode]);

  const next = useCallback((cb) => {
    setAnimating(true);
    timerRef.current = setTimeout(() => { cb(); setAnimating(false); }, 200);
  }, []);

  const rate = useCallback((key) => {
    if (!card || animating || done) return;
    stopSpeech();
    setSpeaking(false);
    triggerHaptic(key);

    const prevQueueLength = sessionQueue.length;
    const canRequeue = key === "fail" && (currentItem?.reinforceCount || 0) < MAX_SESSION_REINFORCE;
    const nextSessionQueue = canRequeue
      ? [...sessionQueue, { card, reinforceCount: (currentItem?.reinforceCount || 0) + 1 }]
      : sessionQueue;

    if (canRequeue) {
      setSessionQueue(nextSessionQueue);
    }

    setHistory((prev) => [
      ...prev,
      {
        cardSnapshot: JSON.parse(JSON.stringify(card)),
        idx,
        prevQueueLength,
        wasRequeued: canRequeue,
        ceChoice,
      },
    ]);

    onRate(card.id, key);
    const nr = [...results, { id: card.id, key }];
    setResults(nr);

    if (idx + 1 >= nextSessionQueue.length) {
      triggerHaptic("celebrate");
      const uniqueFailIds = [...new Set(nr.filter((r) => r.key === "fail" || r.key === "hard").map((r) => r.id))];
      onSessionEnd(uniqueFailIds);
      next(() => setDone(true));
      return;
    }

    next(() => {
      setIdx((i) => i + 1);
      setFlipped(false);
      setHasFlipped(false);
      setCeChoice(null);
      setFocusCitation(false);
      setSpeaking(false);
      if (timedMode > 0) setTimeLeft(timedMode);
    });
  }, [card, animating, done, sessionQueue, currentItem, idx, ceChoice, onRate, results, onSessionEnd, next, timedMode]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (done) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return;
      // Ignora atalhos se outro modal (ex.: CardFormModal) estiver aberto por cima
      if (document.querySelectorAll('[role="dialog"]').length > 1) return;

      if (e.key === " " || e.key === "f" || e.key === "F") { e.preventDefault(); flip(); return; }
      if (e.key === "z" || e.key === "Z") { e.preventDefault(); handleUndo(); return; }
      if ((e.key === "e" || e.key === "E") && typeof onEditCard === "function" && card) {
        e.preventDefault();
        onEditCard(card);
        return;
      }

      if (hasFlipped && !animating) {
        const keyMap = { "1": "fail", "2": "hard", "3": "good", "4": "easy" };
        if (keyMap[e.key]) {
          e.preventDefault();
          rate(keyMap[e.key]);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [done, flip, handleUndo, onEditCard, card, hasFlipped, animating, rate]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      stopSpeech();
    };
  }, []);

  // Contagem regressiva no modo simulado / cronometrado
  useEffect(() => {
    if (timedMode === 0 || flipped || done) return;
    const t = setTimeout(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          triggerHaptic("warning");
          setFlipped(true);
          setHasFlipped(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearTimeout(t);
  }, [timedMode, flipped, done, timeLeft]);

  const toggleTts = useCallback(() => {
    if (speaking) {
      stopSpeech();
      setSpeaking(false);
      return;
    }
    const textToRead = flipped ? card?.back : card?.front;
    if (!textToRead) return;
    speakText(textToRead, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
  }, [speaking, flipped, card]);

  // Gestos de toque para celulares (Swipe to Flip & Swipe to Rate com trava de eixo horizontal)
  const handleTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
  };

  const handleTouchMove = (e) => {
    if (e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;

    if (flipped && Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 1.5 && Math.abs(dx) < 130) {
      setDragX(dx * 0.45);
      setSwipeDir(dx < 0 ? "left" : "right");
    } else if (Math.abs(dy) > Math.abs(dx)) {
      setDragX(0);
      setSwipeDir(null);
    }
  };

  const handleTouchEnd = (e) => {
    setDragX(0);
    setSwipeDir(null);
    if (!touchStartRef.current.time) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    const dt = Date.now() - touchStartRef.current.time;

    // Swipe para cima -> virar card
    if (dy < -45 && Math.abs(dy) > Math.abs(dx) * 1.5) {
      flip();
      return;
    }

    // Swipe horizontal com trava de eixo (evita disparo acidental durante scroll)
    if (Math.abs(dx) > Math.abs(dy) * 1.5 && Math.abs(dx) > 65 && dt < 600) {
      if (flipped) {
        if (dx < 0) {
          rate("fail");
        } else {
          rate("easy");
        }
      } else {
        flip();
      }
    }
  };

  const frontHtml = useMemo(
    () => (card ? safeHtml(card.front, { applyBold: false, clozeMode: isCloze ? "front" : null }) : ""),
    [card, isCloze]
  );

  const backHtml = useMemo(() => {
    if (!card) return "";
    if (isCloze) {
      const reveal = safeHtml(card.front, { applyBold: true, clozeMode: "back" });
      const extraBack = card.back && card.back.trim() !== card.front.trim()
        ? `<div style="margin-top:0.65rem;padding-top:0.55rem;border-top:1px solid rgba(128,128,128,0.22);font-size:0.88em;">${safeHtml(card.back, true)}</div>`
        : "";
      return reveal + extraBack;
    }
    return safeHtml(card.back, true);
  }, [card, isCloze]);

  const ceFeedback = useMemo(() => {
    if (!isCertoErrado || !ceChoice || !card?.back) return null;
    const m = card.back.match(/^\s*\*{0,2}(CERTO|ERRADO)\b/i);
    if (!m) return { chosen: ceChoice, expected: null, matched: null };
    const expected = m[1].toUpperCase();
    return { chosen: ceChoice, expected, matched: expected === ceChoice };
  }, [isCertoErrado, ceChoice, card]);

  useLayoutEffect(() => {
    if (!card) return;
    const btnEl = flipped ? backFocusButtonRef.current : frontFocusButtonRef.current;
    const textEl = flipped ? backFocusTextRef.current : frontFocusTextRef.current;
    if (!btnEl || !textEl) return;

    const activeHtml = flipped ? backHtml : frontHtml;
    const baseRem = focusFontSize(activeHtml);
    const baseIdx =
      baseRem === "1.2rem" ? 0 : baseRem === "1.05rem" ? 1 : baseRem === "0.92rem" ? 2 : baseRem === "0.80rem" ? 3 : 4;

    let targetIdx = baseIdx;
    for (let i = baseIdx; i >= 0; i--) {
      textEl.style.fontSize = `${FOCUS_FONT_STEPS[i]}rem`;
      if (textEl.scrollHeight <= btnEl.clientHeight + 1) {
        targetIdx = i;
        break;
      }
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFocusFsIdx((prev) => (prev === targetIdx ? prev : targetIdx));
  }, [flipped, frontHtml, backHtml, card, idx, focusCitation]);

  if (done) {
    const cnts = {};
    RATINGS.forEach((r) => { cnts[r.key] = results.filter((x) => x.key === r.key).length; });
    return (
      <div role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.93)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: "1rem" }}>
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "24px", padding: "2.5rem 2rem", maxWidth: "400px", width: "100%", textAlign: "center", boxShadow: "0 26px 54px rgba(0,0,0,0.32)" }}>
          <div style={{ fontSize: "1.6rem", marginBottom: "0.5rem" }}>✦</div>
          <h2 style={{ margin: "0 0 0.3rem", color: C.text, fontWeight: 600, fontSize: "1.15rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)" }}>Sessão Concluída!</h2>
          <p style={{ color: C.textFaint, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontSize: "0.78rem", marginBottom: "1.3rem" }}>
            {results.length} avaliaç{results.length !== 1 ? "ões" : "ão"} realizada{results.length !== 1 ? "s" : ""}
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem", marginBottom: "1.4rem" }}>
            {RATINGS.map((r) => (
              <div key={r.key} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.5rem", borderLeft: `3px solid ${r.color}` }}>
                <div style={{ fontSize: "1.4rem", fontWeight: 700, color: C.text, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>{cnts[r.key]}</div>
                <div style={{ fontSize: "0.64rem", color: C.textFaint, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 500, marginTop: "0.18rem" }}>{r.label}</div>
              </div>
            ))}
          </div>
          <button type="button" onClick={onClose} style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.75rem 2.5rem", minHeight: "44px", fontSize: "0.78rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", cursor: "pointer", borderRadius: "999px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", transition: "all 0.15s" }}>Fechar</button>
        </div>
      </div>
    );
  }

  if (!card) return null;

  const HDR = 46;
  const FTR = 54;
  const flipBtnSt = {
    background: "transparent",
    border: `1px solid ${C.border}`,
    color: C.textDim,
    width: "44px",
    height: "44px",
    minWidth: "44px",
    minHeight: "44px",
    cursor: "pointer",
    borderRadius: "12px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.16s cubic-bezier(0.16, 1, 0.3, 1)",
    boxShadow: C.shadowSm,
  };
  const focusBaseBg = dark === "amoled" ? "#000000" : dark === "dark" ? "#100f0c" : "#14110a";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Modo Foco de Estudo"
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: focusBaseBg,
        backgroundImage: `radial-gradient(circle at 50% 32%, ${C.gold}12 0%, transparent 68%)`,
        display: "flex",
        flexDirection: "column",
        zIndex: 1000,
        transform: "translateZ(0)",
        WebkitTransform: "translateZ(0)",
      }}
    >
      {/* Barra Superior */}
      <div style={{
        padding: isMobile ? "0.55rem 0.85rem" : "0.7rem 1.4rem",
        display: "flex",
        flexDirection: isMobile ? "column" : "row",
        justifyContent: isMobile ? "center" : "space-between",
        alignItems: "center",
        gap: isMobile ? "0.35rem" : "0.75rem",
        borderBottom: `1px solid ${C.divider}`,
        background: "rgba(255, 255, 255, 0.02)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap", justifyContent: "center", order: isMobile ? 2 : undefined }}>
          <button
            type="button"
            onClick={onClose}
            className="btn-press"
            style={{
              background: "transparent",
              border: `1px solid ${C.border}`,
              color: C.textDim,
              cursor: "pointer",
              fontFamily: "var(--font-ui)",
              fontSize: "0.74rem",
              fontWeight: 600,
              padding: "0.35rem 0.75rem",
              minHeight: "36px",
              borderRadius: "8px",
              boxShadow: C.shadowSm,
            }}
          >
            ← Sair
          </button>

          {typeof onEditCard === "function" && (
            <button
              type="button"
              onClick={() => onEditCard(card)}
              title="Editar card atual (E)"
              aria-label="Editar card atual"
              className="btn-press"
              style={{
                background: "transparent",
                border: `1px solid ${C.border}`,
                color: C.textDim,
                padding: "0.35rem 0.65rem",
                minHeight: "36px",
                borderRadius: "8px",
                fontSize: "0.72rem",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                fontFamily: "var(--font-ui)",
                fontWeight: 500,
                boxShadow: C.shadowSm,
              }}
            >
              <Icons.Edit color={C.textDim} size={13} />
              <span>Editar</span>
            </button>
          )}

          {history.length > 0 && !done && (
            <button
              type="button"
              onClick={handleUndo}
              title="Desfazer última avaliação (Z)"
              aria-label="Desfazer última avaliação"
              className="btn-press"
              style={{
                background: "transparent",
                border: `1px solid ${C.border}`,
                color: C.textDim,
                padding: "0.35rem 0.65rem",
                minHeight: "36px",
                borderRadius: "8px",
                fontSize: "0.72rem",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                fontFamily: "var(--font-ui)",
                fontWeight: 500,
                boxShadow: C.shadowSm,
              }}
            >
              ↩ Desfazer (Z)
            </button>
          )}

          {/* Seletor de Modo Simulado / Timer */}
          <button
            type="button"
            onClick={() => {
              const nextMode = timedMode === 0 ? 30 : timedMode === 30 ? 60 : 0;
              setTimedMode(nextMode);
              setTimeLeft(nextMode);
            }}
            title="Alternar Modo Simulado com Cronômetro por Card"
            aria-label="Modo Simulado"
            className="btn-press"
            style={{
              background: timedMode > 0 ? `${C.gold}24` : "transparent",
              border: `1px solid ${timedMode > 0 ? C.gold : C.border}`,
              color: timedMode > 0 ? C.goldLight : C.textDim,
              padding: "0.35rem 0.65rem",
              minHeight: "36px",
              borderRadius: "8px",
              fontSize: "0.72rem",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              fontFamily: "var(--font-ui)",
              fontWeight: 600,
              boxShadow: timedMode > 0 ? `0 0 8px ${C.gold}30` : C.shadowSm,
            }}
          >
            ⏱️ {timedMode === 0 ? "Timer Off" : `${timedMode}s`}
          </button>
        </div>

        <span style={{ fontFamily: "var(--font-ui)", fontVariantNumeric: "tabular-nums", fontSize: "0.82rem", fontWeight: 600, color: C.textDim, order: isMobile ? 0 : undefined }}>
          {idx + 1}<span style={{ color: C.textFaint, fontWeight: 400 }}> / {sessionQueue.length}</span>
        </span>

        <span style={{ fontFamily: "var(--font-ui)", fontSize: "0.7rem", color: C.goldLight, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: isMobile ? "92%" : "36%", textAlign: "center", order: isMobile ? 1 : undefined }}>
          {card.submateria ? `${card.materia} · ${card.submateria}` : card.materia}
        </span>
      </div>

      {/* Barra de Progresso */}
      <div style={{ height: "3px", background: "rgba(255,255,255,0.06)" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ height: "100%", width: `${pct}%`, background: `linear-gradient(90deg, ${C.gold}, ${C.goldLight})`, boxShadow: `0 0 8px ${C.gold}60`, transition: "width 0.35s ease" }} />
      </div>

      {/* Barra de Cronômetro Regressivo */}
      {timedMode > 0 && !flipped && (
        <div style={{ height: "3px", background: "rgba(255,255,255,0.08)" }}>
          <div
            style={{
              height: "100%",
              width: `${(timeLeft / timedMode) * 100}%`,
              background: timeLeft <= 5 ? "#ef4444" : C.gold,
              boxShadow: timeLeft <= 5 ? "0 0 8px #ef444480" : `0 0 8px ${C.gold}50`,
              transition: "width 1s linear, background 0.3s ease",
            }}
          />
        </div>
      )}

      {/* Área Central do Card com Gestos Touch */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: isMobile ? "0.9rem 0.85rem" : "1.2rem 1rem", overflowY: "auto", userSelect: "none" }}
      >
        <div
          style={{
            maxWidth: "540px",
            width: "100%",
            perspective: "1200px",
            height: isMobile ? "min(400px, 50dvh)" : "min(440px, 56dvh)",
            minHeight: "280px",
            marginBottom: "0.95rem",
            opacity: animating ? 0 : 1,
            transform: `translateX(${dragX}px)`,
            transition: dragX === 0 ? "transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease" : "none",
            WebkitPerspective: "1200px",
            position: "relative",
          }}
        >
          {/* Feedback visual do swipe horizontal */}
          {swipeDir && (
            <div style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              zIndex: 30,
              padding: "0.55rem 1.15rem",
              borderRadius: "999px",
              fontFamily: "var(--font-ui)",
              fontSize: "0.85rem",
              fontWeight: 700,
              pointerEvents: "none",
              background: swipeDir === "left" ? C.red : C.green,
              color: "#fff",
              boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
            }}>
              {swipeDir === "left" ? "← Errei!" : "Fácil →"}
            </div>
          )}

          <div style={{ position: "relative", transformStyle: "preserve-3d", WebkitTransformStyle: "preserve-3d", transition: "transform 0.45s cubic-bezier(0.16, 1, 0.3, 1)", transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)", height: "100%", width: "100%", willChange: "transform" }}>
            {[true, false].map((isFront) => {
              return (
                <div key={isFront ? "f" : "b"} aria-hidden={isFront ? flipped : !flipped}
                  style={{
                    position: "absolute",
                    inset: 0,
                    backfaceVisibility: "hidden",
                    WebkitBackfaceVisibility: "hidden",
                    transform: isFront ? "rotateY(0deg)" : "rotateY(180deg)",
                    background: isFront ? C.card : C.versoBack,
                    border: `1px solid ${C.border}`,
                    borderRadius: "22px",
                    boxShadow: dark === "amoled"
                      ? "0 0 0 1px rgba(200, 180, 120, 0.25), 0 20px 60px rgba(0,0,0,0.95)"
                      : dark === "dark"
                      ? "0 0 0 1px rgba(255, 255, 255, 0.10), 0 16px 48px rgba(0,0,0,0.70)"
                      : "0 0 0 1px rgba(0,0,0,0.08), 0 4px 16px -2px rgba(0,0,0,0.06), 0 20px 48px -6px rgba(0,0,0,0.14)",
                    display: "flex",
                    flexDirection: "column",
                    overflow: "hidden",
                  }}>
                  <div style={{ height: HDR, flexShrink: 0, background: C.surface, borderBottom: `1px solid ${C.divider}`, borderRadius: "22px 22px 0 0", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 1rem", gap: "0.45rem" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap", minWidth: 0 }}>
                      <span style={{ fontSize: "0.68rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", letterSpacing: "0.1em", textTransform: "uppercase", color: C.goldMid, fontWeight: 700 }}>
                        {isFront ? "FRENTE" : "VERSO"}
                      </span>
                      {isReinforce && (
                        <span className="badge badge-flag" style={{ fontSize: "0.56rem" }}>↻ Reforço da sessão</span>
                      )}
                      {isCloze && <span className="badge badge-new" style={{ fontSize: "0.54rem" }}>Cloze</span>}
                      {isCertoErrado && <span className="badge badge-gold" style={{ fontSize: "0.54rem" }}>C/E</span>}
                      {leech && <span className="badge badge-red" style={{ fontSize: "0.54rem" }}>Sanguessuga</span>}
                    </div>
                    {timedMode > 0 && !flipped && (
                      <span style={{ fontSize: "0.74rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontVariantNumeric: "tabular-nums", fontWeight: 700, color: timeLeft <= 5 ? "#ef4444" : C.goldMid }}>
                        ⏱️ {timeLeft}s
                      </span>
                    )}
                  </div>

                  {/* Feedback do julgamento Certo/Errado no verso */}
                  {!isFront && ceFeedback && (
                    <div style={{
                      margin: "0.5rem 0.9rem 0",
                      padding: "0.4rem 0.75rem",
                      borderRadius: "10px",
                      fontSize: "0.74rem",
                      fontWeight: 600,
                      fontFamily: "var(--font-ui)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      background: ceFeedback.matched === true ? `${C.green}18` : ceFeedback.matched === false ? `${C.red}18` : `${C.gold}18`,
                      border: `1px solid ${ceFeedback.matched === true ? C.green : ceFeedback.matched === false ? C.red : C.goldMid}55`,
                      color: ceFeedback.matched === true ? C.green : ceFeedback.matched === false ? C.red : C.goldMid,
                      flexShrink: 0,
                    }}>
                      <span>Você marcou: {ceFeedback.chosen}</span>
                      <span>
                        {ceFeedback.matched === true ? "✓ Acertou" : ceFeedback.matched === false ? `✕ Gabarito: ${ceFeedback.expected}` : ""}
                      </span>
                    </div>
                  )}

                  {/* Corpo do card separado dos botões irmãos */}
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
                    <button
                      type="button"
                      className="no-btn-shrink"
                      ref={isFront ? frontFocusButtonRef : backFocusButtonRef}
                      onClick={flip}
                      aria-label={isFront ? "Virar para ver a resposta" : "Virar para ver a pergunta"}
                      style={{
                        flex: 1,
                        minHeight: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: "0.9rem 1.3rem",
                        background: "transparent",
                        border: "none",
                        cursor: "pointer",
                        width: "100%",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        ref={isFront ? frontFocusTextRef : backFocusTextRef}
                        style={{
                          fontSize: `${FOCUS_FONT_STEPS[focusFsIdx]}rem`,
                          color: isFront ? C.text : C.textMid,
                          lineHeight: 1.7,
                          fontFamily: "'Lora', Georgia, serif",
                          textAlign: "center",
                          wordBreak: "break-word",
                          width: "100%",
                          maxWidth: "65ch",
                          margin: "0 auto",
                        }}
                        dangerouslySetInnerHTML={{ __html: isFront ? frontHtml : backHtml }}
                      />
                    </button>

                    {!isFront && (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "4px", padding: "0 0.6rem 0.25rem", flexShrink: 0 }}>
                        <button
                          type="button"
                          aria-label={card.flagged ? "Remover sinalização" : "Sinalizar card"}
                          aria-pressed={Boolean(card.flagged)}
                          onClick={(e) => { e.stopPropagation(); onFlag(card.id); }}
                          title={card.flagged ? "Sinalizado" : "Sinalizar"}
                          className="btn-press"
                          style={{
                            background: "transparent",
                            border: "none",
                            minWidth: "44px",
                            minHeight: "44px",
                            borderRadius: "10px",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "1.15rem",
                            cursor: "pointer",
                            lineHeight: 1,
                            opacity: card.flagged ? 1 : 0.45,
                            color: card.flagged ? C.red : C.textFaint,
                          }}
                        >
                          ⚑
                        </button>
                        {card.citation && (
                          <button
                            type="button"
                            aria-label="Ver fundamentação"
                            aria-expanded={focusCitation}
                            onClick={(e) => { e.stopPropagation(); setFocusCitation((s) => !s); }}
                            title="Ver fundamentação"
                            className="btn-press"
                            style={{
                              background: focusCitation ? `${C.gold}18` : "transparent",
                              border: "none",
                              minWidth: "44px",
                              minHeight: "44px",
                              borderRadius: "10px",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: "1.05rem",
                              cursor: "pointer",
                              color: focusCitation ? C.goldMid : C.textFaint,
                              lineHeight: 1,
                              opacity: focusCitation ? 1 : 0.75,
                            }}
                          >
                            🔍
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {!isFront && focusCitation && card.citation && (
                    <div style={{
                      margin: "0 0.8rem 0.5rem",
                      padding: "0.45rem 0.85rem",
                      background: C.surface,
                      border: `1px solid ${C.divider}`,
                      borderRadius: "10px",
                      fontSize: "0.74rem",
                      color: C.textDim,
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      lineHeight: 1.45,
                      whiteSpace: "normal",
                      overflowWrap: "anywhere",
                      boxShadow: C.shadowSm,
                      flexShrink: 0,
                    }}>
                      {card.citation}
                    </div>
                  )}

                  {/* Rodapé do Card com Virar e TTS */}
                  <div style={{ height: FTR, flexShrink: 0, borderTop: `1px solid ${C.divider}`, background: C.surface, borderRadius: "0 0 22px 22px", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.85rem" }}>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); toggleTts(); }}
                      className="btn-press"
                      style={{
                        ...flipBtnSt,
                        background: speaking ? `${C.gold}28` : "transparent",
                        border: `1px solid ${speaking ? C.gold : C.border}`,
                        color: speaking ? C.goldLight : C.textDim,
                      }}
                      title={speaking ? "Parar leitura em voz alta" : "Ouvir em voz alta (TTS)"}
                      aria-label={speaking ? "Parar leitura" : "Ouvir card em voz alta"}
                    >
                      {speaking ? <Icons.VolumeX color={C.goldLight} size={17} /> : <Icons.Volume color={C.textDim} size={17} />}
                    </button>
                    <button
                      type="button"
                      onClick={flip}
                      className="btn-press"
                      style={flipBtnSt}
                      title="Virar (F ou Espaço)"
                      aria-label="Virar card"
                    >
                      <Icons.Flip color={C.textDim} size={17} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Julgamento pré-virada para cards Certo/Errado */}
        {isCertoErrado && !flipped && !hasFlipped && (
          <div style={{ maxWidth: "540px", width: "100%", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem", marginBottom: "0.5rem" }}>
            <button
              type="button"
              onClick={() => { setCeChoice("CERTO"); flip(); }}
              className="btn-press"
              style={{
                minHeight: "48px",
                borderRadius: "14px",
                border: `1px solid ${C.green}66`,
                background: `${C.green}16`,
                color: C.green,
                fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                fontSize: "0.85rem",
                fontWeight: 700,
                letterSpacing: "0.05em",
                cursor: "pointer",
              }}
            >
              ✓ CERTO
            </button>
            <button
              type="button"
              onClick={() => { setCeChoice("ERRADO"); flip(); }}
              className="btn-press"
              style={{
                minHeight: "48px",
                borderRadius: "14px",
                border: `1px solid ${C.red}66`,
                background: `${C.red}16`,
                color: C.red,
                fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                fontSize: "0.85rem",
                fontWeight: 700,
                letterSpacing: "0.05em",
                cursor: "pointer",
              }}
            >
              ✕ ERRADO
            </button>
          </div>
        )}

        {/* Botões de Avaliação */}
        {hasFlipped && (
          <div style={{ maxWidth: "540px", width: "100%", opacity: animating ? 0 : 1, transition: "opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1)" }}>
            <div style={{ fontSize: "0.66rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, marginBottom: "0.6rem", textAlign: "center" }}>
              Como foi? {isMobile && <span style={{ opacity: 0.75 }}>(ou arraste: ⬅ Errei | Fácil ➡)</span>}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "0.45rem" }}>
              {RATINGS.map((r, rIdx) => {
                const days = getNextDays(card, r.key);
                return (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => rate(r.key)}
                    aria-label={`${r.label} (${rIdx + 1})`}
                    className="btn-press"
                    style={{
                      background: `${r.color}18`,
                      border: `1px solid ${r.color}50`,
                      boxShadow: `0 1px 3px ${r.color}15`,
                      color: r.color,
                      padding: isMobile ? "0.65rem 0.25rem" : "0.75rem 0.35rem",
                      minHeight: "54px",
                      borderRadius: "14px",
                      cursor: "pointer",
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      textAlign: "center",
                      minWidth: 0,
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: isMobile ? "0.76rem" : "0.82rem", letterSpacing: "0.02em" }}>
                      {r.label}{!isMobile && <span style={{ opacity: 0.55, fontSize: "0.68rem", marginLeft: "4px" }}>[{rIdx + 1}]</span>}
                    </div>
                    <div style={{
                      fontSize: "0.66rem",
                      opacity: 0.85,
                      marginTop: "0.22rem",
                      fontWeight: 500,
                      whiteSpace: "nowrap",
                    }}>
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

export default FocusMode;
