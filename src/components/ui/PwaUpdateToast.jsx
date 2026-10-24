// src/components/ui/PwaUpdateToast.jsx
import { memo } from "react";
import { usePwaUpdate } from "../../hooks/usePwaUpdate.js";
import Icons from "../Icons.jsx";

export const PwaUpdateToast = memo(({ C }) => {
  const { showReload, updateApp, dismissUpdate } = usePwaUpdate();

  if (!showReload) return null;

  return (
    <div
      role="alert"
      style={{
        position: "fixed",
        top: "1rem",
        right: "1rem",
        zIndex: 9999,
        background: C.card,
        border: `1.5px solid ${C.goldMid}`,
        borderRadius: "14px",
        boxShadow: "0 8px 30px rgba(0,0,0,0.35)",
        padding: "0.75rem 1rem",
        display: "flex",
        alignItems: "center",
        gap: "0.75rem",
        maxWidth: "92vw",
      }}
    >
      <div style={{ color: C.goldMid, display: "flex", alignItems: "center" }}>
        <Icons.Sparkles size={18} color={C.goldMid} />
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <span style={{ fontSize: "0.82rem", fontWeight: 600, color: C.text, fontFamily: "'Inter', sans-serif" }}>
          Nova versão disponível!
        </span>
        <span style={{ fontSize: "0.72rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>
          Atualize para receber as melhorias mais recentes.
        </span>
      </div>
      <div style={{ display: "flex", gap: "0.4rem", marginLeft: "0.4rem" }}>
        <button
          type="button"
          onClick={updateApp}
          style={{
            background: C.goldMid,
            color: "#fff",
            border: "none",
            borderRadius: "8px",
            padding: "0.4rem 0.8rem",
            fontSize: "0.72rem",
            fontWeight: 700,
            fontFamily: "'Inter', sans-serif",
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          Atualizar agora
        </button>
        <button
          type="button"
          onClick={dismissUpdate}
          aria-label="Dispensar aviso"
          style={{
            background: "none",
            border: "none",
            color: C.textFaint,
            cursor: "pointer",
            padding: "0.2rem 0.4rem",
            fontSize: "0.8rem",
          }}
        >
          ✕
        </button>
      </div>
    </div>
  );
});

export default PwaUpdateToast;
