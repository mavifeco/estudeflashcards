import React from 'react';
import ArchivedCard from '../ArchivedCard';
import { useAppStore } from '../../store/useAppStore';

export default function ArchiveModal({ C, isMobile, archived, onClear, onRestore, onDelete }) {
  const { showArchive, setShowArchive } = useAppStore();

  if (!showArchive) return null;

  return (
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
            {archived.length > 0 && <button onClick={onClear} style={{ background: "none", border: "1px solid rgba(220,38,38,0.3)", color: C.red, padding: "0.32rem 0.7rem", fontSize: "0.68rem", cursor: "pointer", fontFamily: "'Inter', sans-serif", borderRadius: "999px" }}>Excluir tudo</button>}
            <button onClick={() => setShowArchive(false)} style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.textFaint, padding: "0.35rem 0.6rem", fontSize: "0.85rem", cursor: "pointer", borderRadius: "10px" }}>✕</button>
          </div>
        </div>
        <div style={{ padding: "1rem", flex: 1 }}>
          {archived.length === 0
            ? <div style={{ textAlign: "center", padding: "3rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>Nenhum card arquivado.</div>
            : archived.map((card) => <ArchivedCard key={card.id} card={card} onRestore={onRestore} onDelete={onDelete} C={C} />)}
        </div>
      </div>
    </div>
  );
}
