// src/components/FlashCard.jsx
// Individual flashcard component with flip animation

import { memo, useState, useCallback, useMemo, useLayoutEffect, useRef } from "react";
import { safeHtml } from "../utils/appCore";
import { FONT_SIZES, CARD_FIXED_H, HDR_H, FTR_H } from "../utils/appCore";
import { speakText, stopSpeech } from "../utils/speech.js";
import { triggerHaptic } from "../utils/haptics.js";
import Icons from "./Icons.jsx";

export const FlashCard = memo(({ card, onArchive, onChangeMateria, onEdit, onFlag, C, allMaterias = [], allSubcatMap = {}, isSelected = false, onToggleSelect }) => {
  const [flipped, setFlipped] = useState(false);
  const [showMat, setShowMat] = useState(false);
  const [showCitation, setShowCitation] = useState(false);
  const [speaking, setSpeaking] = useState(false);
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

  const flip = useCallback(() => {
    stopSpeech();
    setSpeaking(false);
    triggerHaptic("flip");
    setFlipped((f) => !f);
  }, []);

  const toggleTts = useCallback(() => {
    if (speaking) {
      stopSpeech();
      setSpeaking(false);
      return;
    }
    const textToRead = flipped ? card.back : card.front;
    if (!textToRead) return;
    speakText(textToRead, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
  }, [speaking, flipped, card.front, card.back]);
  const frontHtml = useMemo(() => safeHtml(card.front, false), [card.front]);
  const backHtml = useMemo(() => safeHtml(card.back, true), [card.back]);
  const fs = FONT_SIZES[effectiveFsIdx];

  const openTag = useCallback(() => {
    setEditM(card.materia || "");
    setEditS(card.submateria || "");
    setShowMat((m) => !m);
  }, [card.materia, card.submateria]);

  const applyTag = useCallback((e) => {
    e.stopPropagation();
    onChangeMateria(card.id, editM.trim(), editS.trim());
    setShowMat(false);
  }, [card.id, editM, editS, onChangeMateria]);

  // Theme-dependent styles - memoized by C (StageShow Craft)
  const btnSt = useMemo(() => ({
    background: "transparent",
    border: `1px solid ${C.border}`,
    color: C.textDim,
    width: "38px",
    height: "38px",
    cursor: "pointer",
    borderRadius: "10px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    boxShadow: C.shadowSm,
    transition: "all 0.16s cubic-bezier(0.16, 1, 0.3, 1)",
  }), [C]);

  const tagInpSt = useMemo(() => ({
    width: "100%",
    background: C.inputBg,
    border: `1px solid ${C.border}`,
    color: C.text,
    padding: "0.38rem 0.55rem",
    fontSize: "0.78rem",
    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
    outline: "none",
    borderRadius: "8px",
    boxSizing: "border-box",
    transition: "border-color 0.15s",
  }), [C]);

  const handleTagFocus = useCallback((e) => { e.target.style.borderColor = C.borderStrong; }, [C]);
  const handleTagBlur = useCallback((e) => { e.target.style.borderColor = C.border; }, [C]);

  // Auto-adjust font size for card content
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

  // Adjust citation font to fit in one line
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
        <div style={{
          position: "absolute",
          bottom: FTR_H + 6,
          right: 0,
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: "16px",
          boxShadow: "0 14px 44px rgba(0,0,0,0.16)",
          zIndex: 200,
          minWidth: "220px",
          padding: "0.75rem 0.85rem"
        }}>
          <div style={{
            fontSize: "0.6rem",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: C.textFaint,
            fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
            fontWeight: 500,
            marginBottom: "0.3rem"
          }}>Disciplina</div>
          <select
            className="custom-select"
            value={editM}
            onChange={(e) => setEditM(e.target.value)}
            style={{
              ...tagInpSt,
              height: "34px",
              padding: "0.3rem 2rem 0.3rem 0.5rem",
              fontSize: "0.74rem",
              color: editM ? C.text : C.textFaint
            }}
          >
            <option value="">Selecione</option>
            {allMaterias.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <div style={{
            fontSize: "0.6rem",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: C.textFaint,
            fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
            fontWeight: 500,
            marginTop: "0.5rem",
            marginBottom: "0.3rem"
          }}>Categoria</div>
          <input
            value={editS}
            onChange={(e) => setEditS(e.target.value)}
            placeholder="Opcional"
            list={`tag-sub-${card.id}`}
            style={tagInpSt}
            onFocus={handleTagFocus}
            onBlur={handleTagBlur}
          />
          <datalist id={`tag-sub-${card.id}`}>
            {tagSubSuggestions.map(s => <option key={s} value={s} />)}
          </datalist>
          <button
            onClick={applyTag}
            style={{
              marginTop: "0.5rem",
              width: "100%",
              background: `linear-gradient(135deg,${C.gold},${C.goldMid})`,
              border: "none",
              color: "#fff",
              padding: "0.38rem",
              fontSize: "0.74rem",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              cursor: "pointer",
              borderRadius: "999px",
              fontWeight: 600,
              transition: "all 0.15s"
            }}
          >
            Aplicar
          </button>
        </div>
      )}
      <div style={{ perspective: "1200px", height: `${CARD_FIXED_H}px` }}>
        <div style={{
          position: "relative",
          transformStyle: "preserve-3d",
          transition: "transform 0.45s ease",
          transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)",
          height: "100%",
          width: "100%"
        }}>
          {[true, false].map((isFront) => (
            <div key={isFront ? "f" : "b"} aria-hidden={isFront ? flipped : !flipped}
              style={{
                position: "absolute",
                inset: 0,
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                transform: isFront ? "rotateY(0deg)" : "rotateY(180deg)",
                background: isFront ? C.card : C.versoBack,
                border: isSelected ? `1px solid ${C.goldMid}` : `1px solid ${C.border}`,
                borderRadius: "18px",
                boxShadow: isSelected
                  ? `0 0 0 2px ${C.goldMid}, ${C.shadowRaised || C.shadowCard}`
                  : C.shadowCard,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                transition: "box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1), border 0.2s cubic-bezier(0.16, 1, 0.3, 1)"
              }}>
              <div style={{
                height: HDR_H,
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: C.surface,
                borderBottom: `1px solid ${C.divider}`,
                borderRadius: "18px 18px 0 0",
                padding: "0 0.65rem",
                gap: "0.3rem"
              }}>
                {onToggleSelect && (
                  <label
                    onClick={(e) => e.stopPropagation()}
                    style={{ display: "inline-flex", alignItems: "center", cursor: "pointer", marginRight: "4px" }}
                    title={isSelected ? "Desmarcar card" : "Selecionar card"}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleSelect(card.id)}
                      style={{
                        width: "16px",
                        height: "16px",
                        cursor: "pointer",
                        accentColor: C.goldMid,
                      }}
                      aria-label="Selecionar card"
                    />
                  </label>
                )}
                <span style={{
                  flex: 1,
                  fontSize: "0.74rem",
                  color: C.textDim,
                  fontFamily: "var(--font-ui)",
                  fontWeight: 500,
                  textAlign: "center",
                  lineHeight: 1.3,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap"
                }}>
                  {card.materia}
                </span>
                <button
                  onClick={(e) => { e.stopPropagation(); onEdit(card); }}
                  aria-label="Editar"
                  style={{
                    background: "none",
                    border: `1px solid ${C.border}`,
                    color: C.textFaint,
                    width: "28px",
                    height: "28px",
                    cursor: "pointer",
                    borderRadius: "8px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    transition: "all 0.15s"
                  }}
                >
                  <Icons.Edit color={C.textFaint} size={11} />
                </button>
              </div>
              <button
                ref={isFront ? frontButtonRef : backButtonRef}
                onClick={flip}
                aria-label={isFront ? "Ver resposta" : "Ver pergunta"}
                style={{
                  flex: 1,
                  padding: "0.5rem 0.8rem",
                  cursor: "pointer",
                  overflow: "hidden",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "transparent",
                  border: "none",
                  width: "100%",
                  position: "relative"
                }}
              >
                <div
                  ref={isFront ? frontTextRef : backTextRef}
                  style={{
                    fontSize: `${fs}rem`,
                    lineHeight: 1.65,
                    fontFamily: "'Lora', Georgia, serif",
                    color: isFront ? C.text : C.textMid,
                    textAlign: "center",
                    width: "100%",
                    wordBreak: "break-word",
                    overflowWrap: "break-word",
                    overflow: "hidden"
                  }}
                  dangerouslySetInnerHTML={{ __html: isFront ? frontHtml : backHtml }}
                />
                {card.tags && card.tags.length > 0 && (
                  <div style={{ position: "absolute", bottom: "4px", left: "6px", display: "flex", gap: "3px", maxWidth: "65%", overflow: "hidden", pointerEvents: "none" }}>
                    {card.tags.slice(0, 2).map((t) => (
                      <span key={t} style={{ fontSize: "0.52rem", color: C.goldMid, background: `${C.gold}18`, padding: "1px 4px", borderRadius: "4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        #{t}
                      </span>
                    ))}
                    {card.tags.length > 2 && (
                      <span style={{ fontSize: "0.52rem", color: C.textFaint }}>+{card.tags.length - 2}</span>
                    )}
                  </div>
                )}
                {!isFront && (card.citation || true) && (
                  <div style={{
                    position: "absolute",
                    bottom: "4px",
                    right: "6px",
                    display: "flex",
                    alignItems: "center",
                    gap: "4px"
                  }}>
                    <span
                      role="button"
                      aria-label={card.flagged ? "Remover sinalização" : "Sinalizar card"}
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); onFlag(card.id); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onFlag(card.id);
                        }
                      }}
                      title={card.flagged ? "Sinalizado" : "Sinalizar"}
                      style={{
                        fontSize: "0.88rem",
                        cursor: "pointer",
                        lineHeight: 1,
                        userSelect: "none",
                        opacity: card.flagged ? 1 : 0.35,
                        transition: "all 0.15s",
                        color: card.flagged ? "#e82222" : C.textFaint
                      }}
                    >
                      ⚑
                    </span>
                    {card.citation && (
                      <span
                        role="button"
                        aria-label="Ver fundamentação"
                        tabIndex={0}
                        onClick={(e) => { e.stopPropagation(); setShowCitation((s) => !s); }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setShowCitation((s) => !s);
                          }
                        }}
                        title={card.citation}
                        style={{
                          fontSize: "0.68rem",
                          cursor: "pointer",
                          color: C.textFaint,
                          lineHeight: 1,
                          userSelect: "none",
                          opacity: showCitation ? 1 : 0.7
                        }}
                      >
                        🔍
                      </span>
                    )}
                  </div>
                )}
              </button>
              {!isFront && showCitation && card.citation && (
                <div
                  ref={citationRef}
                  style={{
                    margin: "0 0.6rem 0.4rem",
                    padding: "0.3rem 0.6rem",
                    background: C.surface,
                    border: `1px solid ${C.divider}`,
                    borderRadius: "10px",
                    fontSize: `${citationFontRem * 0.88}rem`,
                    color: C.textDim,
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    lineHeight: 1.4,
                    textAlign: "left",
                    width: "100%",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "clip"
                  }}
                >
                  {card.citation}
                </div>
              )}
              <div style={{
                height: FTR_H,
                flexShrink: 0,
                borderTop: `1px solid ${C.divider}`,
                background: C.surface,
                borderRadius: "0 0 18px 18px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-evenly",
                padding: "0 1rem"
              }}>
                <button
                  onClick={(e) => { e.stopPropagation(); onArchive(card.id); }}
                  title="Arquivar"
                  aria-label="Arquivar card"
                  style={btnSt}
                >
                  <Icons.Archive color={C.textDim} size={13} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); openTag(); }}
                  aria-pressed={showMat}
                  title="Alterar disciplina"
                  aria-label="Alterar disciplina"
                  style={{
                    ...btnSt,
                    background: showMat ? C.gold : "transparent",
                    border: `1px solid ${showMat ? C.gold : C.border}`
                  }}
                >
                  <Icons.Tag color={showMat ? "#fff" : C.textDim} size={13} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); flip(); }}
                  title="Virar"
                  aria-label="Virar card"
                  style={btnSt}
                >
                  <Icons.Flip color={C.textDim} size={13} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); toggleTts(); }}
                  title={speaking ? "Parar leitura" : "Ouvir em voz alta (TTS)"}
                  aria-label={speaking ? "Parar leitura" : "Ouvir card em voz alta"}
                  style={{
                    ...btnSt,
                    background: speaking ? `${C.gold}33` : "transparent",
                    border: `1px solid ${speaking ? C.gold : C.border}`,
                    color: speaking ? C.gold : C.textDim,
                  }}
                >
                  {speaking ? <Icons.VolumeX color={C.gold} size={13} /> : <Icons.Volume color={C.textDim} size={13} />}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setFsIdx((i) => {
                      const next = Math.max(0, i - 1);
                      setEffectiveFsIdx(next);
                      return next;
                    });
                  }}
                  disabled={fsIdx === 0}
                  title="Diminuir fonte"
                  aria-label="Diminuir fonte"
                  style={{
                    ...btnSt,
                    fontSize: "0.68rem",
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    fontWeight: 600,
                    opacity: fsIdx === 0 ? 0.4 : 1
                  }}
                >
                  A−
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setFsIdx((i) => {
                      const next = Math.min(FONT_SIZES.length - 1, i + 1);
                      setEffectiveFsIdx(next);
                      return next;
                    });
                  }}
                  disabled={fsIdx === FONT_SIZES.length - 1}
                  title="Aumentar fonte"
                  aria-label="Aumentar fonte"
                  style={{
                    ...btnSt,
                    fontSize: "0.68rem",
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    fontWeight: 600,
                    opacity: fsIdx === FONT_SIZES.length - 1 ? 0.4 : 1
                  }}
                >
                  A+
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

export default FlashCard;