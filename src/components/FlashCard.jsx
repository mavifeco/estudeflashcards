// src/components/FlashCard.jsx
// Individual flashcard component with flip animation, Cloze, Certo/Errado, Leech badge and accessible controls

import { memo, useState, useCallback, useMemo, useLayoutEffect, useRef } from "react";
import { safeHtml, hasCloze, isLeech, FONT_SIZES, CARD_FIXED_H, HDR_H, FTR_H } from "../utils/appCore";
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
  const [editM, setEditM] = useState(card.materia || "");
  const [editS, setEditS] = useState(card.submateria || "");

  const isCloze = card.cardType === "cloze" || hasCloze(card.front);
  const isCertoErrado = card.cardType === "certo_errado";
  const leech = isLeech(card);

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

  const frontHtml = useMemo(
    () => safeHtml(card.front, { applyBold: false, clozeMode: isCloze ? "front" : null }),
    [card.front, isCloze]
  );

  const backHtml = useMemo(() => {
    if (isCloze) {
      const reveal = safeHtml(card.front, { applyBold: true, clozeMode: "back" });
      const extraBack = card.back && card.back.trim() !== card.front.trim()
        ? `<div style="margin-top:0.55rem;padding-top:0.45rem;border-top:1px solid rgba(128,128,128,0.2);font-size:0.88em;">${safeHtml(card.back, true)}</div>`
        : "";
      return reveal + extraBack;
    }
    return safeHtml(card.back, true);
  }, [card.front, card.back, isCloze]);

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

  const btnSt = useMemo(() => ({
    background: "transparent",
    border: `1px solid ${C.border}`,
    color: C.textDim,
    width: "38px",
    height: "38px",
    minWidth: "38px",
    minHeight: "38px",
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
  }, [flipped, frontHtml, backHtml, fsIdx, showCitation]);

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
              height: "36px",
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
            type="button"
            onClick={applyTag}
            style={{
              marginTop: "0.5rem",
              width: "100%",
              minHeight: "36px",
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
          {[true, false].map((isFront) => {
            const hasTags = Boolean(card.tags && card.tags.length > 0);
            const showMetaStrip = hasTags || !isFront;
            return (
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
                {/* Header */}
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
                  gap: "0.35rem"
                }}>
                  {onToggleSelect && (
                    <label
                      onClick={(e) => e.stopPropagation()}
                      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: "36px", minHeight: "36px", cursor: "pointer" }}
                      title={isSelected ? "Desmarcar card" : "Selecionar card"}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(card.id)}
                        style={{
                          width: "18px",
                          height: "18px",
                          cursor: "pointer",
                          accentColor: C.goldMid,
                        }}
                        aria-label="Selecionar card"
                      />
                    </label>
                  )}
                  <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: "0.35rem" }}>
                    <span style={{
                      fontSize: "0.74rem",
                      color: C.textDim,
                      fontFamily: "var(--font-ui)",
                      fontWeight: 500,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap"
                    }}>
                      {card.materia}
                    </span>
                    {isCloze && <span className="badge badge-new" style={{ fontSize: "0.52rem", padding: "2px 6px" }}>Cloze</span>}
                    {isCertoErrado && <span className="badge badge-gold" style={{ fontSize: "0.52rem", padding: "2px 6px" }}>C/E</span>}
                    {leech && <span className="badge badge-red" style={{ fontSize: "0.52rem", padding: "2px 6px" }} title="Card com ≥ 6 erros acumulados">Sanguessuga</span>}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onEdit(card); }}
                    aria-label="Editar card"
                    title="Editar card"
                    style={{
                      background: "none",
                      border: `1px solid ${C.border}`,
                      color: C.textFaint,
                      minWidth: "36px",
                      minHeight: "36px",
                      cursor: "pointer",
                      borderRadius: "8px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      transition: "all 0.15s"
                    }}
                  >
                    <Icons.Edit color={C.textFaint} size={13} />
                  </button>
                </div>

                {/* Corpo do card (sem botões aninhados!) */}
                <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
                  <button
                    type="button"
                    className="no-btn-shrink"
                    ref={isFront ? frontButtonRef : backButtonRef}
                    onClick={flip}
                    aria-label={isFront ? "Ver resposta" : "Ver pergunta"}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      padding: "0.55rem 0.85rem",
                      cursor: "pointer",
                      overflow: "hidden",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: "transparent",
                      border: "none",
                      width: "100%",
                    }}
                  >
                    <div
                      ref={isFront ? frontTextRef : backTextRef}
                      style={{
                        fontSize: `${fs}rem`,
                        lineHeight: 1.6,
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
                  </button>

                  {showMetaStrip && (
                    <div style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.35rem",
                      padding: "0 0.5rem 0.15rem",
                      flexShrink: 0,
                    }}>
                      <div style={{ display: "flex", gap: "3px", flex: 1, minWidth: 0, overflow: "hidden", alignItems: "center" }}>
                        {hasTags && card.tags.slice(0, 2).map((t) => (
                          <span key={t} style={{ fontSize: "0.56rem", color: C.goldMid, background: `${C.gold}18`, padding: "2px 5px", borderRadius: "4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            #{t}
                          </span>
                        ))}
                        {hasTags && card.tags.length > 2 && (
                          <span style={{ fontSize: "0.56rem", color: C.textFaint }}>+{card.tags.length - 2}</span>
                        )}
                      </div>

                      {!isFront && (
                        <div style={{ display: "flex", alignItems: "center", gap: "2px", flexShrink: 0 }}>
                          <button
                            type="button"
                            aria-label={card.flagged ? "Remover sinalização" : "Sinalizar card"}
                            aria-pressed={Boolean(card.flagged)}
                            onClick={(e) => { e.stopPropagation(); onFlag(card.id); }}
                            title={card.flagged ? "Sinalizado" : "Sinalizar"}
                            style={{
                              background: "transparent",
                              border: "none",
                              minWidth: "44px",
                              minHeight: "44px",
                              borderRadius: "10px",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: "1.05rem",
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
                              aria-expanded={showCitation}
                              onClick={(e) => { e.stopPropagation(); setShowCitation((s) => !s); }}
                              title="Ver fundamentação"
                              style={{
                                background: showCitation ? `${C.gold}18` : "transparent",
                                border: "none",
                                minWidth: "44px",
                                minHeight: "44px",
                                borderRadius: "10px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "0.9rem",
                                cursor: "pointer",
                                color: showCitation ? C.goldMid : C.textFaint,
                                lineHeight: 1,
                                opacity: showCitation ? 1 : 0.75,
                              }}
                            >
                              🔍
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {!isFront && showCitation && card.citation && (
                  <div
                    style={{
                      margin: "0 0.65rem 0.4rem",
                      padding: "0.38rem 0.65rem",
                      background: C.surface,
                      border: `1px solid ${C.divider}`,
                      borderRadius: "10px",
                      fontSize: "0.72rem",
                      color: C.textDim,
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      lineHeight: 1.45,
                      textAlign: "left",
                      whiteSpace: "normal",
                      overflowWrap: "anywhere",
                      maxHeight: "62px",
                      overflowY: "auto",
                      flexShrink: 0,
                    }}
                  >
                    {card.citation}
                  </div>
                )}

                {/* Rodapé de ações */}
                <div style={{
                  height: FTR_H,
                  flexShrink: 0,
                  borderTop: `1px solid ${C.divider}`,
                  background: C.surface,
                  borderRadius: "0 0 18px 18px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-evenly",
                  padding: "0 0.6rem"
                }}>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onArchive(card.id); }}
                    title="Arquivar"
                    aria-label="Arquivar card"
                    style={btnSt}
                  >
                    <Icons.Archive color={C.textDim} size={14} />
                  </button>
                  <button
                    type="button"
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
                    <Icons.Tag color={showMat ? "#fff" : C.textDim} size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); flip(); }}
                    title="Virar"
                    aria-label="Virar card"
                    style={btnSt}
                  >
                    <Icons.Flip color={C.textDim} size={14} />
                  </button>
                  <button
                    type="button"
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
                    {speaking ? <Icons.VolumeX color={C.gold} size={14} /> : <Icons.Volume color={C.textDim} size={14} />}
                  </button>
                  <button
                    type="button"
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
                      fontSize: "0.7rem",
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      fontWeight: 600,
                      opacity: fsIdx === 0 ? 0.4 : 1
                    }}
                  >
                    A−
                  </button>
                  <button
                    type="button"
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
                      fontSize: "0.7rem",
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      fontWeight: 600,
                      opacity: fsIdx === FONT_SIZES.length - 1 ? 0.4 : 1
                    }}
                  >
                    A+
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});

export default FlashCard;
