import { useState } from "react";
import Icons from "../Icons.jsx";
import EditalView from "./EditalView.jsx";
import { mockEdital } from "./mockEdital.js";

export default function EditalManager({ C, isMobile }) {
  // Estado para armazenar os editais do usuário (usaremos o mock para exibir agora)
  const [editais, setEditais] = useState([mockEdital]);
  const [activeEditalId, setActiveEditalId] = useState(null);

  const activeEdital = editais.find(e => e.id === activeEditalId);

  // Se um edital estiver selecionado, renderiza o View
  if (activeEdital) {
    return <EditalView edital={activeEdital} onBack={() => setActiveEditalId(null)} C={C} />;
  }

  // Senão, renderiza a lista de Editais (caixas)
  return (
    <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      
      {/* HEADER DA LISTA */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontFamily: "'Inter', sans-serif", fontSize: "0.62rem", letterSpacing: "0.12em", color: C.gold, textTransform: "uppercase", fontWeight: 700 }}>
          <span style={{ display: "inline-block", width: "6px", height: "6px", borderTop: `1.5px solid ${C.gold}`, borderRight: `1.5px solid ${C.gold}`, transform: "rotate(45deg)", flexShrink: 0 }} />
          Meus Editais Verticalizados
        </div>
        <button 
          style={{ display: "flex", alignItems: "center", gap: "6px", background: C.gold, color: C.bg, border: "none", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: "bold", cursor: "pointer", transition: "opacity 0.2s" }}
        >
          <Icons.Plus size={14} /> Novo Edital
        </button>
      </div>

      {/* AVISO / INFO */}
      <div style={{ background: `${C.border}33`, padding: "1rem", borderRadius: "8px", fontSize: "0.8rem", color: C.textDim, lineHeight: 1.4 }}>
        Faça o upload do seu edital em PDF e a Inteligência Artificial fará a leitura, separação por blocos e montagem automática do cronograma de estudos. (Até 10 editais).
      </div>

      {/* GRID DE CAIXAS (EDITAIS) */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(2, 1fr)", gap: "1rem" }}>
        {editais.map((edital) => {
          // Calcula % rápido para a caixa
          const total = edital.blocos.reduce((acc, b) => acc + b.topicos.length, 0);
          const concluidos = edital.blocos.reduce((acc, b) => acc + b.topicos.filter(t => t.concluido).length, 0);
          const pct = total > 0 ? Math.round((concluidos / total) * 100) : 0;

          return (
            <div 
              key={edital.id}
              onClick={() => setActiveEditalId(edital.id)}
              style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "1rem", cursor: "pointer", transition: "transform 0.2s, border-color 0.2s", ":hover": { transform: "translateY(-2px)", borderColor: C.gold } }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
                <h3 style={{ fontSize: "1rem", fontWeight: 700, color: C.text, margin: 0, lineHeight: 1.2 }}>{edital.cargo}</h3>
                <span style={{ background: `${C.gold}22`, color: C.gold, padding: "2px 6px", borderRadius: "4px", fontSize: "0.6rem", fontWeight: "bold" }}>{edital.instituicao}</span>
              </div>
              
              <div style={{ fontSize: "0.75rem", color: C.textDim, display: "flex", alignItems: "center", gap: "6px", marginBottom: "1rem" }}>
                <Icons.BookOpen size={12} /> {edital.blocos.length} Matérias | {total} Tópicos
              </div>

              <div style={{ width: "100%", height: "6px", background: C.border, borderRadius: "3px", overflow: "hidden", marginBottom: "4px" }}>
                <div style={{ width: `${pct}%`, height: "100%", background: C.green }}></div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.65rem", color: C.textFaint }}>
                <span>Progresso</span>
                <span>{pct}%</span>
              </div>
            </div>
          );
        })}
      </div>

    </div>
  );
}
