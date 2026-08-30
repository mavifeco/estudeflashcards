import { useState, memo } from "react";
import EditalManager from "../edital/EditalManager.jsx";
import ResumoManager from "../resumos/ResumoManager.jsx";

const MateriaisTab = memo(({ C, isMobile }) => {
  const [materialTab, setMaterialTab] = useState("editais");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* Abas Secundárias */}
      <div style={{ display: "flex", gap: "0", background: C.surface, padding: "4px", borderRadius: "12px", border: `1px solid ${C.border}` }}>
        <button 
          onClick={() => setMaterialTab("editais")}
          style={{ flex: 1, padding: "10px", borderRadius: "8px", border: "none", background: materialTab === "editais" ? `${C.gold}22` : "transparent", color: materialTab === "editais" ? C.gold : C.textDim, fontWeight: materialTab === "editais" ? 700 : 500, cursor: "pointer", transition: "all 0.2s", fontSize: "0.8rem", fontFamily: "'Inter', sans-serif" }}
        >
          📋 Editais Verticalizados
        </button>
        <button 
          onClick={() => setMaterialTab("resumos")}
          style={{ flex: 1, padding: "10px", borderRadius: "8px", border: "none", background: materialTab === "resumos" ? `${C.gold}22` : "transparent", color: materialTab === "resumos" ? C.gold : C.textDim, fontWeight: materialTab === "resumos" ? 700 : 500, cursor: "pointer", transition: "all 0.2s", fontSize: "0.8rem", fontFamily: "'Inter', sans-serif" }}
        >
          📝 Meus Resumos
        </button>
      </div>

      {/* Conteúdo condicional */}
      {materialTab === "editais" && (
        <EditalManager C={C} isMobile={isMobile} />
      )}

      {materialTab === "resumos" && (
        <ResumoManager C={C} isMobile={isMobile} />
      )}
    </div>
  );
});

export default MateriaisTab;
