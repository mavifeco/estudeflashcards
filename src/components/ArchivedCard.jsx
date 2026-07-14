// src/components/ArchivedCard.jsx
// Component for displaying archived flashcards

import { memo, useMemo } from "react";
import { safeHtml } from "../utils/appCore";
import Icons from "./Icons.jsx";

export const ArchivedCard = memo(({ card, onRestore, onDelete, C }) => {
  const fHtml = useMemo(() => safeHtml(card.front, false), [card.front]);
  const bHtml = useMemo(() => safeHtml(card.back, true), [card.back]);

  return (
    <div style={{
      background: C.card,
      border: `1px solid ${C.border}`,
      borderRadius: "16px",
      boxShadow: C.shadowCard,
      overflow: "hidden",
      marginBottom: "0.8rem"
    }}>
      <div style={{
        padding: "0.5rem 0.9rem",
        background: C.surface,
        borderBottom: `1px solid ${C.divider}`,
        textAlign: "center"
      }}>
        <span style={{
          fontSize: "0.72rem",
          color: C.goldMid,
          fontFamily: "'Inter', sans-serif",
          fontWeight: 600
        }}>
          {card.submateria ? `${card.materia} · ${card.submateria}` : card.materia}
        </span>
      </div>
      <div style={{ padding: "0.8rem 1rem 0.6rem" }}>
        <div style={{
          fontSize: "0.6rem",
          fontFamily: "'Inter', sans-serif",
          fontWeight: 500,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: C.textFaint,
          marginBottom: "0.35rem"
        }}>
          Frente
        </div>
        <div style={{
          fontSize: "0.88rem",
          color: C.text,
          lineHeight: 1.65,
          fontFamily: "'Lora', Georgia, serif"
        }} dangerouslySetInnerHTML={{ __html: fHtml }} />
      </div>
      <div style={{ margin: "0 1rem", height: "1px", background: C.divider }} />
      <div style={{ padding: "0.6rem 1rem 0.8rem" }}>
        <div style={{
          fontSize: "0.6rem",
          fontFamily: "'Inter', sans-serif",
          fontWeight: 500,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: C.textFaint,
          marginBottom: "0.35rem"
        }}>
          Verso
        </div>
        <div style={{
          fontSize: "0.88rem",
          color: C.textMid,
          lineHeight: 1.65,
          fontFamily: "'Lora', Georgia, serif"
        }} dangerouslySetInnerHTML={{ __html: bHtml }} />
      </div>
      <div style={{
        padding: "0.45rem 1rem",
        borderTop: `1px solid ${C.divider}`,
        background: C.surface,
        display: "flex",
        justifyContent: "flex-end",
        gap: "0.4rem"
      }}>
        <button
          onClick={() => onRestore(card.id)}
          style={{
            background: "transparent",
            border: `1px solid ${C.border}`,
            color: C.textDim,
            padding: "0.28rem 0.75rem",
            fontSize: "0.68rem",
            fontFamily: "'Inter', sans-serif",
            cursor: "pointer",
            borderRadius: "999px",
            transition: "all 0.15s"
          }}
        >
          ↑ Restaurar
        </button>
        <button
          onClick={() => onDelete(card.id)}
          style={{
            background: "transparent",
            border: "1px solid rgba(220,38,38,0.3)",
            color: C.red,
            padding: "0.28rem 0.75rem",
            fontSize: "0.68rem",
            fontFamily: "'Inter', sans-serif",
            cursor: "pointer",
            borderRadius: "999px",
            transition: "all 0.15s"
          }}
        >
          ✕ Excluir
        </button>
      </div>
    </div>
  );
});

export default ArchivedCard;