import { useState, useMemo } from "react";
import Icons from "../Icons.jsx";

export default function EditalView({ edital, onBack, C }) {
  const [activeBloco, setActiveBloco] = useState(null);

  // Calcula estatísticas gerais
  const stats = useMemo(() => {
    let concluidos = 0;
    let total = 0;
    let tempoTotal = 0;
    let tempoRestante = 0;

    edital.blocos.forEach(b => {
      b.topicos.forEach(t => {
        total++;
        tempoTotal += t.tempoEstimado || 0;
        if (t.concluido) {
          concluidos++;
        } else {
          tempoRestante += t.tempoEstimado || 0;
        }
      });
    });

    const progressoPct = total > 0 ? Math.round((concluidos / total) * 100) : 0;
    
    return { concluidos, total, progressoPct, tempoTotal, tempoRestante };
  }, [edital]);

  const toggleBloco = (id) => {
    setActiveBloco(prev => prev === id ? null : id);
  };

  const getDifficultyColor = (diff) => {
    if (diff === "Fácil") return { bg: `${C.green}22`, color: C.green };
    if (diff === "Difícil") return { bg: `${C.red}22`, color: C.red };
    return { bg: `${C.gold}22`, color: C.gold }; // Média
  };

  return (
    <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      
      {/* HEADER */}
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        <button 
          onClick={onBack}
          style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: "6px", background: "transparent", border: "none", color: C.textDim, fontSize: "0.75rem", cursor: "pointer", padding: "4px 0" }}
        >
          <Icons.ChevronLeft size={14} /> Voltar para Meus Editais
        </button>
        <h2 style={{ fontSize: "1.3rem", fontWeight: 700, color: C.text }}>{edital.cargo}</h2>
        <p style={{ color: C.textFaint, fontSize: "0.8rem", margin: 0 }}>{edital.instituicao}</p>
      </div>

      {/* PROGRESSO GERAL */}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "1rem" }}>
        <h3 style={{ fontSize: "0.85rem", fontWeight: 600, color: C.text, display: "flex", alignItems: "center", gap: "8px", marginBottom: "1rem" }}>
          <Icons.Target size={16} color={C.gold} /> Progresso Geral
        </h3>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: C.textDim, marginBottom: "6px" }}>
          <span>{stats.concluidos} de {stats.total} tópicos concluídos</span>
          <span style={{ fontWeight: "bold", color: C.text }}>{stats.progressoPct}%</span>
        </div>
        <div style={{ width: "100%", height: "8px", background: C.border, borderRadius: "4px", overflow: "hidden" }}>
          <div style={{ width: `${stats.progressoPct}%`, height: "100%", background: C.gold, transition: "width 0.3s" }}></div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", color: C.textFaint, marginTop: "8px" }}>
          <span>Restante: {Math.floor(stats.tempoRestante / 60)}h {stats.tempoRestante % 60}m</span>
          <span>Estimado: {Math.floor(stats.tempoTotal / 60)}h {stats.tempoTotal % 60}m</span>
        </div>
      </div>

      {/* BLOCOS / MATÉRIAS */}
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {edital.blocos.map((bloco) => {
          const bTotal = bloco.topicos.length;
          const bConcluidos = bloco.topicos.filter(t => t.concluido).length;
          const bPct = bTotal > 0 ? Math.round((bConcluidos / bTotal) * 100) : 0;
          const bTempo = bloco.topicos.reduce((acc, t) => acc + (t.tempoEstimado || 0), 0);
          
          const isOpen = activeBloco === bloco.id;

          return (
            <div key={bloco.id} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", overflow: "hidden" }}>
              {/* BLOCO HEADER */}
              <div 
                onClick={() => toggleBloco(bloco.id)}
                style={{ padding: "1rem", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", background: isOpen ? `${C.border}33` : "transparent", transition: "background 0.2s" }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: "4px", flex: 1 }}>
                  <h4 style={{ fontSize: "0.9rem", fontWeight: 600, color: C.text, margin: 0 }}>{bloco.nome}</h4>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <div style={{ width: "80px", height: "4px", background: C.border, borderRadius: "2px", overflow: "hidden" }}>
                      <div style={{ width: `${bPct}%`, height: "100%", background: C.green }}></div>
                    </div>
                    <span style={{ fontSize: "0.65rem", color: C.textFaint }}>{bPct}% concluído</span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "2px" }}>
                    <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: C.text }}>{bTotal} tópicos</span>
                    <span style={{ fontSize: "0.65rem", color: C.textFaint }}>{Math.floor(bTempo / 60)}h {bTempo % 60}m</span>
                  </div>
                  {isOpen ? <Icons.ChevronUp size={18} color={C.textDim} /> : <Icons.ChevronDown size={18} color={C.textDim} />}
                </div>
              </div>

              {/* BLOCO BODY (TÓPICOS) */}
              {isOpen && (
                <div style={{ borderTop: `1px solid ${C.border}`, padding: "0" }}>
                  {bloco.topicos.map((t, idx) => {
                    const diffColors = getDifficultyColor(t.dificuldade);
                    return (
                      <div key={t.id} style={{ display: "flex", gap: "10px", padding: "12px 1rem", borderBottom: idx < bloco.topicos.length - 1 ? `1px solid ${C.border}` : "none", alignItems: "center", transition: "background 0.2s", ":hover": { background: `${C.border}22` } }}>
                        
                        {/* Checkbox circular */}
                        <div style={{ width: "18px", height: "18px", borderRadius: "50%", border: `2px solid ${t.concluido ? C.green : C.textFaint}`, background: t.concluido ? C.green : "transparent", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                          {t.concluido && <Icons.Check size={12} color={C.bg} />}
                        </div>

                        {/* Descrição */}
                        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
                          <span style={{ fontSize: "0.8rem", color: t.concluido ? C.textDim : C.text, textDecoration: t.concluido ? "line-through" : "none", lineHeight: 1.4 }}>
                            {t.descricao}
                          </span>
                        </div>

                        {/* Badges e Ações */}
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                          <span style={{ fontSize: "0.6rem", padding: "2px 6px", borderRadius: "12px", background: diffColors.bg, color: diffColors.color, fontWeight: "bold" }}>
                            {t.dificuldade}
                          </span>
                          <span style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "0.65rem", padding: "2px 6px", borderRadius: "12px", background: C.surface, border: `1px solid ${C.border}`, color: C.textDim }}>
                            <Icons.Clock size={10} /> {t.tempoEstimado}m
                          </span>
                          <button style={{ background: "transparent", border: "none", cursor: "pointer", padding: "4px", display: "flex", alignItems: "center", justifyContent: "center", color: C.textDim }} title="Iniciar Pomodoro">
                            <Icons.Play size={14} />
                          </button>
                        </div>

                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
}
