// src/components/study/FocusMode.jsx
import { useState, useEffect, useCallback, useMemo, useRef, memo, useLayoutEffect } from "react";
import { RATINGS, safeHtml, getNextDays, focusFontSize } from "../../utils/appCore";
import { speakText, stopSpeech } from "../../utils/speech.js";
import { triggerHaptic } from "../../utils/haptics.js";
import Icons from "../Icons.jsx";

const FOCUS_FONT_STEPS = [1.2, 1.05, 0.92, 0.80, 0.70];

const FocusMode = memo(({ queue, onClose, onRate, onUndoRating, onSessionEnd, onFlag, cards: allCards, C, dark, isMobile }) => {
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [hasFlipped, setHasFlipped] = useState(false);
  const [results, setResults] = useState([]);
  const [history, setHistory] = useState([]);
  const [done, setDone] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [timedMode, setTimedMode] = useState(0); // 0 = desligado, 30 = 30s, 60 = 60s
  const [timeLeft, setTimeLeft] = useState(0);
  const [dragX, setDragX] = useState(0);

  const queueCard = queue[idx];
  // Busca o card atualizado do estado real para refletir mudanças de flag em tempo real
  const card = (allCards && queueCard) ? (allCards.find(c => c.id === queueCard.id) || queueCard) : queueCard;
  const pct = Math.round(((idx + 1) / queue.length) * 100);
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
    setFlipped(f => !f);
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
    if (onUndoRating) {
      onUndoRating(last.cardSnapshot);
    }
    setIdx(last.idx);
    setFlipped(true);
    setHasFlipped(true);
    if (timedMode > 0) setTimeLeft(timedMode);
  }, [history, done, onUndoRating, timedMode]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (done) return;
      if (e.key === " " || e.key === "f") { e.preventDefault(); flip(); return; }
      if (e.key === "z" || e.key === "Z") { e.preventDefault(); handleUndo(); return; }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [done, flip, handleUndo]);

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

  const next = useCallback((cb) => {
    setAnimating(true);
    timerRef.current = setTimeout(() => { cb(); setAnimating(false); }, 200);
  }, []);

  const rate = useCallback((key) => {
    stopSpeech();
    setSpeaking(false);
    triggerHaptic(key);
    setHistory((prev) => [...prev, { cardSnapshot: JSON.parse(JSON.stringify(card)), idx }]);
    onRate(card.id, key);
    const nr = [...results, { id: card.id, key }];
    setResults(nr);
    if (idx + 1 >= queue.length) {
      triggerHaptic("celebrate");
      onSessionEnd(nr.filter((r) => r.key === "fail" || r.key === "hard").map((r) => r.id));
      next(() => setDone(true));
      return;
    }
    next(() => {
      setIdx((i) => i + 1);
      setFlipped(false);
      setHasFlipped(false);
      setSpeaking(false);
      if (timedMode > 0) setTimeLeft(timedMode);
    });
  }, [card, idx, queue, results, onRate, onSessionEnd, next, timedMode]);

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

  // Gestos de toque para celulares (Swipe to Flip & Swipe to Rate)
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
    if (Math.abs(dx) > 15 && Math.abs(dx) < 90) {
      setDragX(dx * 0.4);
    }
  };

  const handleTouchEnd = (e) => {
    setDragX(0);
    if (!touchStartRef.current.time) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    const dt = Date.now() - touchStartRef.current.time;

    // Swipe para cima -> virar card
    if (dy < -45 && Math.abs(dx) < 60) {
      flip();
      return;
    }

    // Swipe horizontal
    if (Math.abs(dx) > 65 && dt < 600) {
      if (flipped) {
        if (dx < 0) {
          rate("fail"); // Swipe esquerda: Errei
        } else {
          rate("easy"); // Swipe direita: Fácil/Bom
        }
      } else {
        flip();
      }
    }
  };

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
      textEl.style.fontSize = `${FOCUS_FONT_STEPS[i]}rem`;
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
          <h2 style={{ margin: "0 0 0.3rem", color: C.text, fontWeight: 600, fontSize: "1.15rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)" }}>Sessão Concluída!</h2>
          <p style={{ color: C.textFaint, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontSize: "0.76rem", marginBottom: "1.3rem" }}>{queue.length} card{queue.length !== 1 ? "s" : ""} revisado{queue.length !== 1 ? "s" : ""}</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem", marginBottom: "1.4rem" }}>
            {RATINGS.map((r) => (
              <div key={r.key} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.5rem", borderLeft: `3px solid ${r.color}` }}>
                <div style={{ fontSize: "1.4rem", fontWeight: 700, color: C.text, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", lineHeight: 1 }}>{cnts[r.key]}</div>
                <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 500, marginTop: "0.18rem" }}>{r.label}</div>
              </div>
            ))}
          </div>
          <button onClick={onClose} style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.7rem 2.5rem", fontSize: "0.78rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", cursor: "pointer", borderRadius: "999px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", transition: "all 0.15s" }}>Fechar</button>
        </div>
      </div>
    );
  }

  const FOCUS_CARD_H = 440;
  const HDR = 46;
  const FTR = 52;
  const flipBtnSt = {
    background: "transparent",
    border: `1px solid ${C.border}`,
    color: C.textDim,
    width: "42px",
    height: "38px",
    cursor: "pointer",
    borderRadius: "12px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.16s cubic-bezier(0.16, 1, 0.3, 1)",
    boxShadow: C.shadowSm,
  };
  const focusBaseBg = dark === 'amoled' ? "#000000" : dark === 'dark' ? "#100f0c" : "#14110a";

  return (
    <div
      role="dialog"
      aria-modal="true"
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
      {/* Barra Superior com Efeito Vidro */}
      <div style={{
        padding: isMobile ? "0.65rem 1rem" : "0.75rem 1.4rem",
        display: "flex",
        flexDirection: isMobile ? "column" : "row",
        justifyContent: isMobile ? "center" : "space-between",
        alignItems: "center",
        gap: isMobile ? "0.3rem" : undefined,
        borderBottom: `1px solid ${C.divider}`,
        background: "rgba(255, 255, 255, 0.02)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", order: isMobile ? 2 : undefined }}>
          <button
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
              padding: "0.28rem 0.75rem",
              borderRadius: "8px",
              boxShadow: C.shadowSm,
            }}
          >
            ← Sair
          </button>
          {history.length > 0 && !done && (
            <button
              onClick={handleUndo}
              title="Desfazer última avaliação (Z)"
              aria-label="Desfazer última avaliação"
              className="btn-press"
              style={{
                background: "transparent",
                border: `1px solid ${C.border}`,
                color: C.textDim,
                padding: "0.28rem 0.65rem",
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
              padding: "0.28rem 0.65rem",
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

        <span style={{ fontFamily: "var(--font-ui)", fontVariantNumeric: "tabular-nums", fontSize: "0.82rem", fontWeight: 600, color: C.textDim, order: isMobile ? 0 : undefined }}>{idx + 1}<span style={{ color: C.textFaint, fontWeight: 400 }}> / {queue.length}</span></span>

        <span style={{ fontFamily: "var(--font-ui)", fontSize: "0.68rem", color: C.goldLight, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: isMobile ? "90%" : "45%", textAlign: "center", order: isMobile ? 1 : undefined }}>
          {card.submateria ? `${card.materia} · ${card.submateria}` : card.materia}
        </span>
      </div>

      {/* Barra de Progresso Global da Fila (Delicada com Glow) */}
      <div style={{ height: "3px", background: "rgba(255,255,255,0.06)" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ height: "100%", width: `${pct}%`, background: `linear-gradient(90deg, ${C.gold}, ${C.goldLight})`, boxShadow: `0 0 8px ${C.gold}60`, transition: "width 0.35s ease" }} />
      </div>

      {/* Barra de Cronômetro Regressivo (se ativo) */}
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

      {/* Área Central do Card com Gestos Touch e Stage Spotlight */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "1.2rem 1rem", overflowY: "auto", userSelect: "none" }}
      >
        <div
          style={{
            maxWidth: "520px",
            width: "100%",
            perspective: "1200px",
            height: `${FOCUS_CARD_H}px`,
            marginBottom: "1.1rem",
            opacity: animating ? 0 : 1,
            transform: `translateX(${dragX}px)`,
            transition: dragX === 0 ? "transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease" : "none",
            WebkitPerspective: "1200px",
          }}
        >
          <div style={{ position: "relative", transformStyle: "preserve-3d", WebkitTransformStyle: "preserve-3d", transition: "transform 0.45s cubic-bezier(0.16, 1, 0.3, 1)", transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)", height: "100%", width: "100%", willChange: "transform" }}>
            {[true, false].map((isFront) => {
              return (
                <div key={isFront ? "f" : "b"}
                  style={{
                    position: "absolute",
                    inset: 0,
                    backfaceVisibility: "hidden",
                    WebkitBackfaceVisibility: "hidden",
                    transform: isFront ? "rotateY(0deg)" : "rotateY(180deg)",
                    background: isFront ? C.card : C.versoBack,
                    border: `1px solid ${C.border}`,
                    borderRadius: "22px",
                    boxShadow: dark === 'amoled'
                      ? "0 0 0 1px rgba(200, 180, 120, 0.25), 0 20px 60px rgba(0,0,0,0.95)"
                      : dark === 'dark'
                      ? "0 0 0 1px rgba(255, 255, 255, 0.10), 0 16px 48px rgba(0,0,0,0.70)"
                      : "0 0 0 1px rgba(0,0,0,0.08), 0 4px 16px -2px rgba(0,0,0,0.06), 0 20px 48px -6px rgba(0,0,0,0.14)",
                    display: "flex",
                    flexDirection: "column",
                    overflow: "hidden",
                  }}>
                  <div style={{ height: HDR, flexShrink: 0, background: C.surface, borderBottom: `1px solid ${C.divider}`, borderRadius: "22px 22px 0 0", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 1.1rem" }}>
                    <span style={{ fontSize: "0.68rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", letterSpacing: "0.1em", textTransform: "uppercase", color: C.goldMid, fontWeight: 700 }}>
                      {isFront ? "FRENTE" : "VERSO"}
                    </span>
                    {timedMode > 0 && !flipped && (
                      <span style={{ fontSize: "0.72rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 700, color: timeLeft <= 5 ? "#ef4444" : C.goldMid }}>
                        ⏱️ {timeLeft}s
                      </span>
                    )}
                  </div>
                  <button
                    ref={isFront ? frontFocusButtonRef : backFocusButtonRef}
                    onClick={isFront && !flipped ? flip : undefined}
                    style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem 1.4rem", background: "transparent", border: "none", cursor: isFront && !flipped ? "pointer" : "default", width: "100%", overflow: "hidden", position: "relative" }}
                  >
                    <div
                      ref={isFront ? frontFocusTextRef : backFocusTextRef}
                      style={{ fontSize: `${FOCUS_FONT_STEPS[focusFsIdx]}rem`, color: isFront ? C.text : C.textMid, lineHeight: 1.75, fontFamily: "'Lora', Georgia, serif", textAlign: "center", wordBreak: "break-word", width: "100%", maxWidth: "65ch", margin: "0 auto" }}
                      dangerouslySetInnerHTML={{ __html: isFront ? frontHtml : backHtml }}
                    />
                    {/* Bandeira + lupa no verso — canto inferior direito, igual aos cards avulsos */}
                    {!isFront && (
                      <div style={{ position: "absolute", bottom: "8px", right: "10px", display: "flex", alignItems: "center", gap: "6px" }}>
                        <span
                          role="button"
                          aria-label={card.flagged ? "Remover sinalização" : "Sinalizar card"}
                          tabIndex={0}
                          onClick={(e) => { e.stopPropagation(); onFlag(card.id); }}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onFlag(card.id); } }}
                          title={card.flagged ? "Sinalizado" : "Sinalizar"}
                          className="btn-press"
                          style={{ fontSize: "1.15rem", cursor: "pointer", lineHeight: 1, userSelect: "none", opacity: card.flagged ? 1 : 0.35, color: card.flagged ? "#e82222" : C.textFaint }}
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
                            className="btn-press"
                            style={{ fontSize: "1.05rem", cursor: "pointer", color: C.textFaint, lineHeight: 1, userSelect: "none", opacity: focusCitation ? 1 : 0.6 }}
                          >
                            🔍
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                  {!isFront && focusCitation && card.citation && (
                    <div style={{ margin: "0 0.8rem 0.5rem", padding: "0.4rem 0.85rem", background: C.surface, border: `1px solid ${C.divider}`, borderRadius: "10px", fontSize: "0.72rem", color: C.textDim, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", lineHeight: 1.45, boxShadow: C.shadowSm }}>
                      {card.citation}
                    </div>
                  )}
                  {/* Rodapé do Card com Virar e Leitura em Voz Alta (TTS) */}
                  <div style={{ height: FTR, flexShrink: 0, borderTop: `1px solid ${C.divider}`, background: C.surface, borderRadius: "0 0 22px 22px", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.85rem" }}>
                    <button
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
                      {speaking ? <Icons.VolumeX color={C.goldLight} size={16} /> : <Icons.Volume color={C.textDim} size={16} />}
                    </button>
                    <button
                      onClick={flip}
                      className="btn-press"
                      style={flipBtnSt}
                      title="Virar (F ou Espaço)"
                      aria-label="Virar card"
                    >
                      <Icons.Flip color={C.textDim} size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Botões de Avaliação (StageShow Tactile Cards) */}
        {hasFlipped && (
          <div style={{ maxWidth: "520px", width: "100%", opacity: animating ? 0 : 1, transition: "opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1)" }}>
            <div style={{ fontSize: "0.65rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, marginBottom: "0.65rem", textAlign: "center" }}>
              Como foi? {isMobile && <span style={{ opacity: 0.7 }}>(ou arraste: ⬅ Errei | Fácil ➡)</span>}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "0.45rem" }}>
              {RATINGS.map((r) => {
                const days = getNextDays(card, r.key);
                return (
                  <button
                    key={r.key}
                    onClick={() => rate(r.key)}
                    aria-label={r.label}
                    className="btn-press"
                    style={{
                      background: `${r.color}18`,
                      border: `1px solid ${r.color}50`,
                      boxShadow: `0 1px 3px ${r.color}15`,
                      color: r.color,
                      padding: isMobile ? "0.6rem 0.25rem" : "0.75rem 0.35rem",
                      borderRadius: "14px",
                      cursor: "pointer",
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      textAlign: "center",
                      minWidth: 0,
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: isMobile ? "0.76rem" : "0.82rem", letterSpacing: "0.02em" }}>{r.label}</div>
                    <div style={{
                      fontSize: "0.64rem",
                      opacity: 0.85,
                      marginTop: "0.25rem",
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
