// src/components/study/FocusMode.jsx
import { useState, useEffect, useCallback, useMemo, useRef, memo, useLayoutEffect } from "react";
import { RATINGS, safeHtml, getNextDays, focusFontSize } from "../../utils/appCore";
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
  const queueCard = queue[idx];
  // Busca o card atualizado do estado real para refletir mudanças de flag em tempo real
  const card = (allCards && queueCard) ? (allCards.find(c => c.id === queueCard.id) || queueCard) : queueCard;
  const pct = Math.round(((idx + 1) / queue.length) * 100);
  const timerRef = useRef(null);
  const frontFocusButtonRef = useRef(null);
  const backFocusButtonRef = useRef(null);
  const frontFocusTextRef = useRef(null);
  const backFocusTextRef = useRef(null);
  const [focusFsIdx, setFocusFsIdx] = useState(2);
  const [focusCitation, setFocusCitation] = useState(false);

  const flip = useCallback(() => {
    setFlipped(f => !f);
    setHasFlipped(true);
    setFocusCitation(false);
  }, []);

  const handleUndo = useCallback(() => {
    if (history.length === 0 || done) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setResults((prev) => prev.slice(0, -1));
    if (onUndoRating) {
      onUndoRating(last.cardSnapshot);
    }
    setIdx(last.idx);
    setFlipped(true);
    setHasFlipped(true);
  }, [history, done, onUndoRating]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (done) return;
      if (e.key === " " || e.key === "f") { e.preventDefault(); flip(); return; }
      if (e.key === "z" || e.key === "Z") { e.preventDefault(); handleUndo(); return; }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [done, flip, handleUndo]);

  useEffect(() => { return () => { if (timerRef.current) clearTimeout(timerRef.current); }; }, []);

  const next = useCallback((cb) => {
    setAnimating(true);
    timerRef.current = setTimeout(() => { cb(); setAnimating(false); }, 200);
  }, []);

  const rate = useCallback((key) => {
    setHistory((prev) => [...prev, { cardSnapshot: JSON.parse(JSON.stringify(card)), idx }]);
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
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", order: isMobile ? 2 : undefined }}>
          <button onClick={onClose} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontFamily: "var(--font-ui)", fontSize: "0.78rem", fontWeight: 500 }}>← Sair</button>
          {history.length > 0 && !done && (
            <button
              onClick={handleUndo}
              title="Desfazer última avaliação (Z)"
              aria-label="Desfazer última avaliação"
              style={{
                background: "transparent",
                border: `1px solid ${C.border}`,
                color: C.textDim,
                padding: "0.2rem 0.6rem",
                borderRadius: "8px",
                fontSize: "0.68rem",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                fontFamily: "var(--font-ui)",
                transition: "all 0.15s",
              }}
            >
              ↩ Desfazer (Z)
            </button>
          )}
        </div>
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
                      style={{ fontSize: `${FOCUS_FONT_STEPS[focusFsIdx]}rem`, color: isFront ? C.text : C.textMid, lineHeight: 1.75, fontFamily: "'Lora', Georgia, serif", textAlign: "center", wordBreak: "break-word", width: "100%" }}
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

export default FocusMode;