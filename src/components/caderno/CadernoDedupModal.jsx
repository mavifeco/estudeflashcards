import React from 'react';
import ModalBase from '../ModalBase';
import { safeHtml } from '../../utils/appCore';

export default function CadernoDedupModal({ modalData, onClose, onResolve, C }) {
  if (!modalData) return null;

  return (
    <ModalBase title="Explicação duplicada" labelId="caderno-dedup-title" onClose={onClose} C={C} maxWidth="560px">
      <div style={{ fontSize: "0.78rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.6, marginBottom: "0.5rem" }}>
        Já existe uma explicação para <strong style={{ color: C.text }}>{modalData.dispositivo}</strong> no artigo <strong style={{ color: C.text }}>{modalData.artigo}</strong>. Qual deseja manter?
      </div>
      <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "1fr 1fr" }}>
        <div style={{ padding: "0.9rem", background: C.card, border: `1px solid ${C.border}`, borderRadius: "12px", fontSize: "0.78rem", lineHeight: 1.7, color: C.text, maxHeight: "200px", overflowY: "auto" }}>
          <div style={{ fontSize: "0.5rem", letterSpacing: "0.1em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginBottom: "0.3rem" }}>Existente</div>
          <div dangerouslySetInnerHTML={{ __html: safeHtml(modalData.existingExp.explicacao || "") }} />
        </div>
        <div style={{ padding: "0.9rem", background: C.card, border: `1.5px solid ${C.goldMid}`, borderRadius: "12px", fontSize: "0.78rem", lineHeight: 1.7, color: C.text, maxHeight: "200px", overflowY: "auto" }}>
          <div style={{ fontSize: "0.5rem", letterSpacing: "0.1em", textTransform: "uppercase", color: C.gold, fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginBottom: "0.3rem" }}>Nova</div>
          <div dangerouslySetInnerHTML={{ __html: safeHtml(modalData.newExp.explicacao || "") }} />
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", gap: "0.6rem", marginTop: "0.5rem" }}>
        <button onClick={() => onResolve(false)} style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.textDim, padding: "0.6rem 1.2rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "999px", fontWeight: 500 }}>Manter existente</button>
        <button onClick={() => onResolve(true)} style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.6rem 1.2rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "999px", fontWeight: 600 }}>Usar nova</button>
      </div>
    </ModalBase>
  );
}
