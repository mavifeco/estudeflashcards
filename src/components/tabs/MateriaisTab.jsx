import { useState, memo } from "react";
import EditalManager from "../edital/EditalManager.jsx";
import CadernoView from "../caderno/CadernoView.jsx";

const MateriaisTab = memo(({ caderno, setCaderno, persist, C, isMobile, safeHtml, onGenerateFlashcards, genLoading, genStatus, allMaterias, allSubcatMap }) => {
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
          onClick={() => setMaterialTab("cadernos")}
          style={{ flex: 1, padding: "10px", borderRadius: "8px", border: "none", background: materialTab === "cadernos" ? `${C.gold}22` : "transparent", color: materialTab === "cadernos" ? C.gold : C.textDim, fontWeight: materialTab === "cadernos" ? 700 : 500, cursor: "pointer", transition: "all 0.2s", fontSize: "0.8rem", fontFamily: "'Inter', sans-serif" }}
        >
          📓 Cadernos de Lei Seca
        </button>
      </div>

      {/* Conteúdo condicional */}
      {materialTab === "editais" && (
        <EditalManager C={C} isMobile={isMobile} />
      )}

      {materialTab === "cadernos" && (
        <CadernoView 
          caderno={caderno} setCaderno={setCaderno} persist={persist} C={C} isMobile={isMobile} safeHtml={safeHtml}
          onGenerateFlashcards={onGenerateFlashcards} genLoading={genLoading} genStatus={genStatus} 
          allMaterias={allMaterias} allSubcatMap={allSubcatMap}
        />
      )}
    </div>
  );
});

export default MateriaisTab;
