import { useState, useMemo } from "react";
import Icons from "../Icons.jsx";
import { mkId } from "../../utils/appCore.js"; // Helper para gerar ids únicos

export default function EditalView({ edital, onBack, onUpdate, C }) {
  // active elements for accordion
  const [activeCategoria, setActiveCategoria] = useState(null);
  const [activeDisciplina, setActiveDisciplina] = useState(null);

  // states for active Pomodoro timer
  const [activeTimerTopicoId, setActiveTimerTopicoId] = useState(null);
  const [timerLeft, setTimerLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerInterval, setTimerInterval] = useState(null);

  const stats = useMemo(() => {
    let concluidos = 0; let total = 0; let tempoTotal = 0; let tempoRestante = 0;
    edital.categorias?.forEach(c => {
      c.disciplinas?.forEach(d => {
        d.topicos?.forEach(t => {
          total++;
          tempoTotal += t.tempoEstimado || 0;
          if (t.concluido) concluidos++;
          else tempoRestante += t.tempoEstimado || 0;
        });
      });
    });
    const progressoPct = total > 0 ? Math.round((concluidos / total) * 100) : 0;
    return { concluidos, total, progressoPct, tempoTotal, tempoRestante };
  }, [edital]);

  const toggleCategoria = (id) => setActiveCategoria(prev => prev === id ? null : id);
  const toggleDisciplina = (id) => setActiveDisciplina(prev => prev === id ? null : id);

  const deepClone = () => JSON.parse(JSON.stringify(edital));

  const handleEditName = (level, catId, discId, topId, currentName) => {
    const novoNome = prompt("Renomear:", currentName);
    if (!novoNome || novoNome.trim() === "") return;
    const newE = deepClone();
    
    if (level === 'categoria') {
      const c = newE.categorias.find(x => x.id === catId);
      if(c) c.nome = novoNome;
    } else if (level === 'disciplina') {
      const d = newE.categorias.find(x => x.id === catId)?.disciplinas.find(x => x.id === discId);
      if(d) d.nome = novoNome;
    } else if (level === 'topico') {
      const t = newE.categorias.find(x => x.id === catId)?.disciplinas.find(x => x.id === discId)?.topicos.find(x => x.id === topId);
      if(t) t.nome = novoNome;
    }
    onUpdate(newE);
  };

  const toggleTopico = (catId, discId, topId) => {
    const newE = deepClone();
    const t = newE.categorias.find(x => x.id === catId)?.disciplinas.find(x => x.id === discId)?.topicos.find(x => x.id === topId);
    if(t) {
      t.concluido = !t.concluido;
      onUpdate(newE);
    }
  };

  const handleMove = (listArray, index, direction) => {
    if (direction === -1 && index > 0) {
      const temp = listArray[index];
      listArray[index] = listArray[index - 1];
      listArray[index - 1] = temp;
    } else if (direction === 1 && index < listArray.length - 1) {
      const temp = listArray[index];
      listArray[index] = listArray[index + 1];
      listArray[index + 1] = temp;
    }
  };

  const moveNode = (level, direction, catIdx, discIdx, topIdx) => {
    const newE = deepClone();
    if (level === 'categoria') {
      handleMove(newE.categorias, catIdx, direction);
    } else if (level === 'disciplina') {
      handleMove(newE.categorias[catIdx].disciplinas, discIdx, direction);
    } else if (level === 'topico') {
      handleMove(newE.categorias[catIdx].disciplinas[discIdx].topicos, topIdx, direction);
    }
    onUpdate(newE);
  };

  const handleCreate = (level, catId, discId) => {
    const nome = prompt(`Nova ${level}:`, "");
    if (!nome) return;
    const newE = deepClone();
    
    if (level === 'categoria') {
      if(!newE.categorias) newE.categorias = [];
      newE.categorias.push({ id: mkId(), nome, disciplinas: [] });
    } else if (level === 'disciplina') {
      const c = newE.categorias.find(x => x.id === catId);
      if(!c.disciplinas) c.disciplinas = [];
      c.disciplinas.push({ id: mkId(), nome, topicos: [] });
    } else if (level === 'topico') {
      const d = newE.categorias.find(x => x.id === catId)?.disciplinas.find(x => x.id === discId);
      if(!d.topicos) d.topicos = [];
      d.topicos.push({ id: mkId(), nome, dificuldade: "Média", tempoEstimado: 30, concluido: false, tempoGasto: 0 });
    }
    onUpdate(newE);
  };

  // Funções Pomodoro Simples
  const startTimer = (catId, discId, topico) => {
    if (timerInterval) clearInterval(timerInterval);
    setActiveTimerTopicoId({ catId, discId, topId: topico.id, nome: topico.nome });
    setTimerLeft(25 * 60);
    setTimerRunning(true);
    
    const iv = setInterval(() => {
      setTimerLeft(prev => {
        if (prev <= 1) {
          clearInterval(iv);
          handleTimerEnd(catId, discId, topico.id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    setTimerInterval(iv);
  };

  const handleTimerEnd = (catId, discId, topId) => {
    const newE = deepClone();
    const t = newE.categorias.find(x => x.id === catId)?.disciplinas.find(x => x.id === discId)?.topicos.find(x => x.id === topId);
    if (t) {
      t.tempoGasto = (t.tempoGasto || 0) + 25; // add 25 mins
      alert(`Pomodoro concluído para: ${t.nome}`);
    }
    onUpdate(newE);
    setTimerRunning(false);
    setActiveTimerTopicoId(null);
  };

  const stopTimer = () => {
    if (timerInterval) clearInterval(timerInterval);
    setTimerRunning(false);
    setActiveTimerTopicoId(null);
  };

  const getDifficultyColor = (diff) => {
    if (diff === "Fácil") return { bg: `${C.green}22`, color: C.green };
    if (diff === "Difícil") return { bg: `${C.red}22`, color: C.red };
    return { bg: `${C.gold}22`, color: C.gold }; 
  };

  const ActionButtons = ({ onEdit, onUp, onDown, onAdd }) => (
    <div style={{ display: "flex", gap: "2px", opacity: 0.6 }}>
      {onUp && <button onClick={onUp} style={{ background:"none", border:"none", color: C.textDim, cursor:"pointer" }}><Icons.ChevronUp size={14}/></button>}
      {onDown && <button onClick={onDown} style={{ background:"none", border:"none", color: C.textDim, cursor:"pointer" }}><Icons.ChevronDown size={14}/></button>}
      {onEdit && <button onClick={onEdit} style={{ background:"none", border:"none", color: C.textDim, cursor:"pointer" }}><Icons.Edit size={12}/></button>}
      {onAdd && <button onClick={onAdd} style={{ background:"none", border:"none", color: C.gold, cursor:"pointer", marginLeft: "4px" }}><Icons.Plus size={14}/></button>}
    </div>
  );

  return (
    <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      
      {/* Floating Pomodoro Bar if active */}
      {activeTimerTopicoId && (
        <div style={{ position: "sticky", top: 0, zIndex: 10, background: C.card, border: `1px solid ${C.gold}`, borderRadius: "8px", padding: "12px", display: "flex", justifyContent: "space-between", alignItems: "center", boxShadow: C.shadowCard }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <span style={{ fontSize: "0.7rem", color: C.gold, fontWeight: "bold", textTransform: "uppercase" }}>Pomodoro Ativo</span>
            <span style={{ fontSize: "0.85rem", color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "200px" }}>{activeTimerTopicoId.nome}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <span style={{ fontSize: "1.4rem", fontWeight: "bold", color: C.text, fontFamily: "monospace" }}>
              {Math.floor(timerLeft / 60).toString().padStart(2, '0')}:{(timerLeft % 60).toString().padStart(2, '0')}
            </span>
            <button onClick={stopTimer} style={{ background: `${C.red}22`, color: C.red, border: "none", padding: "6px 12px", borderRadius: "6px", cursor: "pointer", fontWeight: "bold" }}>Parar</button>
          </div>
        </div>
      )}

      {/* HEADER */}
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        <button onClick={onBack} style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: "6px", background: "transparent", border: "none", color: C.textDim, fontSize: "0.75rem", cursor: "pointer", padding: "4px 0" }}>
          <Icons.ChevronLeft size={14} /> Voltar
        </button>
        <h2 style={{ fontSize: "1.3rem", fontWeight: 700, color: C.text }}>{edital.cargo || edital.nome}</h2>
        <p style={{ color: C.textFaint, fontSize: "0.8rem", margin: 0 }}>{edital.instituicao}</p>
      </div>

      {/* PROGRESSO GERAL */}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: C.textDim, marginBottom: "6px" }}>
          <span>{stats.concluidos} de {stats.total} tópicos</span>
          <span style={{ fontWeight: "bold", color: C.text }}>{stats.progressoPct}%</span>
        </div>
        <div style={{ width: "100%", height: "8px", background: C.border, borderRadius: "4px", overflow: "hidden" }}>
          <div style={{ width: `${stats.progressoPct}%`, height: "100%", background: C.gold, transition: "width 0.3s" }}></div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button onClick={() => handleCreate('categoria')} style={{ display:"flex", alignItems:"center", gap:"4px", background:"transparent", border:`1px dashed ${C.gold}`, color: C.gold, padding:"6px 12px", borderRadius:"6px", cursor:"pointer", fontSize:"0.75rem" }}>
          <Icons.Plus size={12}/> Nova Categoria
        </button>
      </div>

      {/* NÍVEL 1: CATEGORIAS */}
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {edital.categorias?.map((cat, catIdx) => {
          const isCatOpen = activeCategoria === cat.id;
          
          return (
            <div key={cat.id} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", overflow: "hidden" }}>
              <div style={{ padding: "1rem", background: isCatOpen ? `${C.border}33` : "transparent", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, cursor: "pointer" }} onClick={() => toggleCategoria(cat.id)}>
                  {isCatOpen ? <Icons.ChevronUp size={16} color={C.textDim} /> : <Icons.ChevronDown size={16} color={C.textDim} />}
                  <h4 style={{ fontSize: "1rem", fontWeight: 600, color: C.text, margin: 0 }}>{cat.nome}</h4>
                </div>

                <ActionButtons 
                  onUp={(e) => { moveNode('categoria', -1, catIdx); }}
                  onDown={(e) => { moveNode('categoria', 1, catIdx); }}
                  onEdit={() => handleEditName('categoria', cat.id, null, null, cat.nome)}
                  onAdd={() => handleCreate('disciplina', cat.id)}
                />
              </div>

              {/* NÍVEL 2: DISCIPLINAS */}
              {isCatOpen && (
                <div style={{ borderTop: `1px solid ${C.border}`, display: "flex", flexDirection: "column", gap: "4px", padding: "10px" }}>
                  {(!cat.disciplinas || cat.disciplinas.length === 0) && <p style={{color:C.textDim, fontSize:"0.8rem", padding:"0 10px"}}>Nenhuma disciplina.</p>}
                  
                  {cat.disciplinas?.map((disc, discIdx) => {
                    const isDiscOpen = activeDisciplina === disc.id;
                    const dTotal = disc.topicos?.length || 0;
                    const dConcluidos = disc.topicos?.filter(t => t.concluido).length || 0;
                    const dPct = dTotal > 0 ? Math.round((dConcluidos / dTotal) * 100) : 0;

                    return (
                      <div key={disc.id} style={{ border: `1px solid ${C.border}`, borderRadius: "8px", overflow: "hidden", background: C.surface }}>
                        <div style={{ padding: "12px", background: isDiscOpen ? `${C.border}33` : "transparent", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: 1, cursor: "pointer" }} onClick={() => toggleDisciplina(disc.id)}>
                            {isDiscOpen ? <Icons.ChevronUp size={14} color={C.textDim} /> : <Icons.ChevronDown size={14} color={C.textDim} />}
                            <h5 style={{ fontSize: "0.9rem", fontWeight: 600, color: C.text, margin: 0 }}>{disc.nome}</h5>
                            <span style={{ fontSize:"0.7rem", color:C.textFaint, marginLeft:"6px" }}>{dPct}%</span>
                          </div>
                          
                          <ActionButtons 
                            onUp={(e) => { moveNode('disciplina', -1, catIdx, discIdx); }}
                            onDown={(e) => { moveNode('disciplina', 1, catIdx, discIdx); }}
                            onEdit={() => handleEditName('disciplina', cat.id, disc.id, null, disc.nome)}
                            onAdd={() => handleCreate('topico', cat.id, disc.id)}
                          />
                        </div>

                        {/* NÍVEL 3: TÓPICOS / SUBCATEGORIAS */}
                        {isDiscOpen && (
                          <div style={{ borderTop: `1px solid ${C.border}`, padding: "0" }}>
                            {(!disc.topicos || disc.topicos.length === 0) && <p style={{color:C.textDim, fontSize:"0.75rem", padding:"10px 30px"}}>Nenhum tópico.</p>}
                            
                            {disc.topicos?.map((t, topIdx) => {
                              const diffColors = getDifficultyColor(t.dificuldade);
                              return (
                                <div key={t.id} style={{ display: "flex", gap: "10px", padding: "10px 1rem 10px 30px", borderBottom: topIdx < disc.topicos.length - 1 ? `1px solid ${C.border}` : "none", alignItems: "center" }}>
                                  
                                  <div onClick={() => toggleTopico(cat.id, disc.id, t.id)} style={{ width: "16px", height: "16px", borderRadius: "50%", border: `2px solid ${t.concluido ? C.green : C.textFaint}`, background: t.concluido ? C.green : "transparent", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                                    {t.concluido && <Icons.Check size={10} color={C.bg} />}
                                  </div>

                                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
                                    <span style={{ fontSize: "0.8rem", color: t.concluido ? C.textDim : C.text, textDecoration: t.concluido ? "line-through" : "none", lineHeight: 1.3 }}>
                                      {t.nome || t.descricao}
                                    </span>
                                  </div>

                                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                                    {t.tempoGasto > 0 && <span style={{ fontSize:"0.6rem", color:C.green, fontWeight:"bold" }}>{t.tempoGasto}m estudados</span>}
                                    <span style={{ fontSize: "0.6rem", padding: "2px 6px", borderRadius: "12px", background: diffColors.bg, color: diffColors.color, fontWeight: "bold" }}>
                                      {t.dificuldade || "Média"}
                                    </span>
                                    <button onClick={() => startTimer(cat.id, disc.id, t)} style={{ background: "transparent", border: `1px solid ${C.gold}`, borderRadius: "12px", cursor: "pointer", padding: "2px 8px", display: "flex", alignItems: "center", gap: "4px", color: C.gold, fontSize: "0.65rem" }} title="Iniciar Pomodoro">
                                      <Icons.Play size={10} /> Pomodoro
                                    </button>

                                    <ActionButtons 
                                      onUp={(e) => { moveNode('topico', -1, catIdx, discIdx, topIdx); }}
                                      onDown={(e) => { moveNode('topico', 1, catIdx, discIdx, topIdx); }}
                                      onEdit={() => handleEditName('topico', cat.id, disc.id, t.id, t.nome || t.descricao)}
                                    />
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
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
