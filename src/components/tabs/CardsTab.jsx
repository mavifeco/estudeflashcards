import { memo, useState, useMemo, useRef } from "react";
import { todayLocal } from "../../utils/appCore.js";
import Icons from "../Icons.jsx";
import FlashCard from "../FlashCard.jsx";
import SmartFilter from "../ui/SmartFilter.jsx";
import CardFormModal from "../CardFormModal.jsx";
import { CARD_FIXED_H } from "../../utils/appCore.js";

const ramoOptions = [
  "Língua Portuguesa",
  "Direito Constitucional",
  "Direito Administrativo",
  "Direito Civil",
  "Direito Penal",
  "Direito Empresarial",
  "Direito Tributário",
  "Direito Financeiro",
  "Matemática",
  "Matemática Financeira",
  "Estatística",
  "Raciocínio Lógico",
  "Contabilidade Geral",
  "Contabilidade de Custos",
  "Contabilidade Pública",
  "Contabilidade Societária",
  "Auditoria",
  "Economia",
  "Finanças Públicas",
  "Tecnologia da Informação",
  "Legislação Tributária",
  "Legislação Tributária Municipal",
  "Administração Pública",
  "Gestão Pública Contemporânea",
  "Processo Administrativo Tributário",
  "Inglês"
];

const CardsTab = memo(({ archiveCard, genUsedToday, keyType, generateEstimate, input, setInput, loading, handleGenerate, status, cards, genMateria, setGenMateria, derivedMaterias, genSubmateria, setGenSubmateria, derivedSubcatMap, handleInputFocus, handleInputBlur, isMobile, C, secLbl, textInpSt, handleSaveCard, setEditingCard, editingCard, setShowManualCreate, showManualCreate, changeMateria, handleFlag, archived, setArchived, persist, setCards, handleSaveToCaderno }) => {
  const [filterMateria, setFilterMateria] = useState("Todas");
    const [filterSub, setFilterSub] = useState("Todas");
    const [filterPerf, setFilterPerf] = useState("todas");
    const [cardPage, setCardPage] = useState(0); // paginação da aba cards (40 por página)
    const CARDS_PER_PAGE = 40;
  
  const filteredCards = useMemo(
      () => cards.filter((c) => {
        const mM = filterMateria === "Todas" || c.materia === filterMateria;
        const mS = filterSub === "Todas" || (c.submateria || "") === (filterSub === "Todas" ? "" : filterSub);
  
        const lastKey = c.reviewHistory?.length
          ? c.reviewHistory[c.reviewHistory.length - 1].key
          : null;
  
        const mR = filterPerf === "todas" ? true
          : filterPerf === "novo"     ? !c.reviewHistory?.length
          : filterPerf === "pendente" ? !c.nextReview || c.nextReview <= todayLocal()
          : lastKey === filterPerf;
  
        return mM && mS && mR;
      }),
      [cards, filterMateria, filterSub, filterPerf]
    );
  
    // Reset to page 0 when filters change
    const prevFilterRef = useRef({ filterMateria, filterSub, filterPerf });
  
    if (prevFilterRef.current.filterMateria !== filterMateria ||
        prevFilterRef.current.filterSub !== filterSub ||
        prevFilterRef.current.filterPerf !== filterPerf) {
      prevFilterRef.current = { filterMateria, filterSub, filterPerf };
      if (cardPage !== 0) setCardPage(0);
    }
  
    const pagedCards = useMemo(
      () => filteredCards.slice(0, (cardPage + 1) * CARDS_PER_PAGE),
      [filteredCards, cardPage]
    );
  
  return (
  <>
            {/* ── SEÇÃO SUPERIOR: Geração de Cards ── */}
            <div style={{ marginBottom: "0" }}>
              <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard }}>
                <div style={{ display: "flex", gap: "1rem", flexDirection: isMobile ? "column" : "row", alignItems: "stretch" }}>
                {/* ── Coluna esquerda (70%): textarea ── */}
                <div style={{ flex: isMobile ? "1 1 auto" : "1 1 0", minWidth: 0, display: "flex", flexDirection: "column" }}>
                    <div className="section-eyebrow" style={{ marginBottom: "0.6rem" }}>📝 Conteúdo</div>
                      <label htmlFor="gen-input" style={secLbl}>Cole o conteúdo para gerar flashcards</label>
                    <textarea id="gen-input" value={input} onChange={(e) => setInput(e.target.value)}
                      placeholder={"Cole aqui:\n• Uma questão comentada\n• Um artigo de lei\n• Um texto doutrinário"}
                      style={{ width: "100%", minHeight: isMobile ? "90px" : "120px", maxHeight: "200px", overflowY: "auto", flex: 1, background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.85rem", fontSize: "0.82rem", fontFamily: "'Lora', Georgia, serif", lineHeight: 1.75, resize: "none", outline: "none", boxSizing: "border-box", borderRadius: "12px", transition: "border-color 0.2s" }}
                      onFocus={handleInputFocus} onBlur={handleInputBlur} />
                </div>

                {/* ── Separador vertical / horizontal ── */}
                <div style={{ width: isMobile ? "100%" : "1px", height: isMobile ? "1px" : "auto", background: C.border, flexShrink: 0 }} />

                {/* ── Coluna direita (30%): campos + botões ── */}
                <div style={{ flex: isMobile ? "1 1 auto" : "0 0 30%", maxWidth: "320px", minWidth: 0, display: "flex", flexDirection: "column" }}>
                    <div className="section-eyebrow" style={{ marginBottom: "0.6rem" }}>⚡ Gerar Flashcards</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", flex: 1 }}>
                      <div>
                        <label style={secLbl}>Disciplina</label>
                        <select
                          className="custom-select"
                          value={genMateria}
                          onChange={(e) => setGenMateria(e.target.value)}
                          style={{ background: C.inputBg, borderColor: C.border, color: genMateria ? C.text : C.textFaint }}
                          onFocus={handleInputFocus} onBlur={handleInputBlur}
                        >
                          <option value="">Selecione uma disciplina</option>
                          {ramoOptions.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </div>
                      <div>
                        <label style={secLbl}>Categoria</label>
                        <input value={genSubmateria} onChange={(e) => setGenSubmateria(e.target.value)} placeholder="Ex: Contratos..."
                          style={{ ...textInpSt, width: "100%" }}
                          onFocus={handleInputFocus} onBlur={handleInputBlur} />
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", marginTop: "auto" }}>
                        <button
                          onClick={handleGenerate}
                          disabled={loading || !input.trim()}
                          type="button"
                          className="btn-action"
                          style={{
                            height: "38px",
                            background: loading || !input.trim() ? "#c8c0a8" : "transparent",
                            color: loading || !input.trim() ? "#888" : C.gold,
                            border: loading || !input.trim() ? "none" : `1.5px solid ${C.gold}`,
                            cursor: loading || !input.trim() ? "not-allowed" : "pointer",
                            fontFamily: "'Inter', sans-serif", fontWeight: "bold", borderRadius: "10px",
                            display: "flex", alignItems: "center", justifyContent: "center",
                            gap: "0.45rem", fontSize: "0.78rem", letterSpacing: "0.08em",
                            textTransform: "uppercase", whiteSpace: "nowrap", width: "100%",
                            transition: "background 0.2s, color 0.2s, border-color 0.2s",
                          }}
                        >
                          ⚡ Gerar Flashcards
                        </button>
                        {generateEstimate && (
                          <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center" }}>
                            tempo estimado: {generateEstimate}
                          </div>
                        )}
                        <button
                          onClick={() => setShowManualCreate(true)}
                          style={{
                            background: "transparent", color: C.textDim, border: `1px solid ${C.border}`,
                            padding: "0 0.9rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif",
                            cursor: "pointer", borderRadius: "10px", display: "flex", alignItems: "center",
                            gap: "0.35rem", whiteSpace: "nowrap", height: "34px", width: "100%", justifyContent: "center",
                          }}
                        >
                          <Icons.Plus color={C.textDim} size={12} /> Adicionar Manualmente
                        </button>
                        {keyType !== "dev" && (() => {
                          const lim = keyType === "paid" ? 30 : keyType === "test" ? 50 : 3;
                          const remaining = Math.max(0, lim - (genUsedToday ?? 0));
                          if (remaining === 0) return (
                            <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center", lineHeight: 1.5 }}>
                              Limite atingido · <span style={{ color: C.gold }}>crie manualmente à vontade ✏️</span>
                            </div>
                          );
                          return (
                            <div style={{ fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center" }}>
                              {remaining} {remaining === 1 ? "geração disponível" : "gerações disponíveis"} hoje
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              {/* Status messages */}
              {loading && (
                <div style={{ marginTop: "0.85rem", padding: "0.9rem 1.1rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "12px", display: "flex", alignItems: "center", gap: "0.85rem" }}>
                  <div style={{ width: "18px", height: "18px", border: `2px solid ${C.border}`, borderTop: `2px solid ${C.goldMid}`, borderRadius: "50%", animation: "spin 0.8s linear infinite", flexShrink: 0 }} />
                  <span style={{ fontSize: "0.84rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.5 }}>
                    Seus flashcards estão sendo gerados, por favor aguarde...
                  </span>
                </div>
              )}

              {!loading && status?.type === "ok" && (
                <div style={{ marginTop: "0.85rem", padding: "0.9rem 1.1rem", background: C.green + "18", border: `1.5px solid ${C.green}`, borderRadius: "12px", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <span style={{ fontSize: "1.25rem", lineHeight: 1, flexShrink: 0 }}>✅</span>
                  <div>
                    <div style={{ fontSize: "0.88rem", color: C.green, fontFamily: "'Inter', sans-serif", fontWeight: "bold" }}>
                      {status.count} card{status.count > 1 ? "s" : ""} adicionado{status.count > 1 ? "s" : ""} à sua coleção
                    </div>
                    {(status.mat || status.sub) && (
                      <div style={{ fontSize: "0.7rem", color: C.textDim, fontFamily: "'Inter', sans-serif", marginTop: "0.18rem" }}>
                        {status.mat}{status.sub ? ` · ${status.sub}` : ""}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!loading && status?.type === "err" && (
                <div style={{ marginTop: "0.75rem", padding: "0.7rem 1rem", background: C.red + "14", border: `1px solid ${C.red}`, borderRadius: "10px", fontSize: "0.8rem", fontFamily: "'Inter', sans-serif", color: C.red }}>
                  {status.msg}
                </div>
              )}
            </div>

            {/* ── Divisor assimétrico ── */}
            <div style={{ position: "relative", margin: "1.5rem 0", height: "1px" }}>
              <div style={{ position: "absolute", left: 0, right: "60%", height: "1px", background: `linear-gradient(90deg, transparent, ${C.goldMid})` }} />
              <div style={{ position: "absolute", left: "40%", right: 0, height: "1px", background: `linear-gradient(90deg, ${C.goldMid}, transparent)` }} />
              <div style={{ position: "absolute", left: "50%", top: "-3px", transform: "translateX(-50%)", width: "7px", height: "7px", borderRadius: "50%", background: C.goldMid }} />
            </div>

            {/* ── SEÇÃO INFERIOR: Lista de Cards ── */}
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", gap: "0.6rem", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.58rem", letterSpacing: "0.12em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>{filteredCards.length} card{filteredCards.length !== 1 ? "s" : ""}</span>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <SmartFilter materias={derivedMaterias} subcatMap={derivedSubcatMap} filterMateria={filterMateria} setFilterMateria={setFilterMateria} filterSub={filterSub} setFilterSub={setFilterSub} filterPerf={filterPerf} setFilterPerf={setFilterPerf} C={C} isMobile={isMobile} />
                </div>
              </div>
              {filterMateria !== "Todas" && (derivedSubcatMap[filterMateria] || []).length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "0.9rem", paddingBottom: "0.7rem", borderBottom: `1px solid ${C.divider}` }}>
                  <span style={{ fontSize: "0.52rem", letterSpacing: "0.12em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", alignSelf: "center", marginRight: "0.2rem" }}>Sub:</span>
                  {["Todas", ...(derivedSubcatMap[filterMateria] || [])].map((s) => (
                    <button key={s} onClick={() => setFilterSub(s)} aria-pressed={filterSub === s}
                      style={{ background: filterSub === s ? C.goldMid : C.surface, border: `1px solid ${filterSub === s ? C.goldMid : C.border}`, color: filterSub === s ? "#fff" : C.textDim, padding: "0.22rem 0.55rem", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "20px" }}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {filteredCards.length === 0 ? (
                <div style={{ textAlign: "center", padding: "3rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>
                  {cards.length === 0 ? (
                    <div style={{ marginBottom: "0.5rem" }}>Nenhum card criado ainda. Use a área acima para gerar.</div>
                  ) : "Nenhum card encontrado."}
                </div>
              ) : (
                <>
                  <div className="card-grid" style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(1, 1fr)" : "repeat(4, 1fr)", gap: "1rem", alignItems: "start" }}>
                    {pagedCards.map((card) => (
                      <FlashCard key={card.id} card={card} onArchive={archiveCard} onChangeMateria={changeMateria} onEdit={setEditingCard} onFlag={handleFlag} C={C} allMaterias={derivedMaterias} allSubcatMap={derivedSubcatMap} />
                    ))}
                  </div>
                  {filteredCards.length > pagedCards.length && (
                    <div style={{ textAlign: "center", marginTop: "1.2rem" }}>
                      <button
                        onClick={() => setCardPage(p => p + 1)}
                        style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.55rem 1.4rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "10px" }}
                      >
                        Carregar mais ({filteredCards.length - pagedCards.length} restantes)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
  </>
  );
});

export default CardsTab;
