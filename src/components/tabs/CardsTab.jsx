import { memo, useState, useMemo } from "react";
import { todayLocal, safeHtml, hasCloze } from "../../utils/appCore.js";
import Icons from "../Icons.jsx";
import FlashCard from "../FlashCard.jsx";
import SmartFilter from "../ui/SmartFilter.jsx";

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

const AI_MODES = [
  { key: "padrao", label: "Padrão", placeholder: "Cole aqui:\n• Um artigo de lei ou súmula\n• Uma questão comentada\n• Um resumo de aula ou doutrina" },
  { key: "lei_seca", label: "Lei Seca / Cloze", placeholder: "Cole o texto literal da lei (artigos, incisos, prazos ou quóruns) para gerar cards de lacuna e pegadinhas..." },
  { key: "jurisprudencia", label: "Jurisprudência STF/STJ", placeholder: "Cole a tese de Repercussão Geral, Súmula ou Informativo do STF/STJ..." },
  { key: "caderno_erros", label: "Caderno de Erros", placeholder: "Cole o enunciado da questão que você errou + gabarito ou comentário para fixar a pegadinha..." },
  { key: "cebraspe", label: "Cebraspe C/E", placeholder: "Cole o conteúdo para gerar assertivas no estilo Certo/Errado do Cebraspe..." },
];

const MAX_GENERATE_CHARS = 12000;

const CardsTab = memo(({
  archiveCard,
  archiveCards,
  deleteCards,
  changeMateriaBatch,
  genUsedToday,
  keyType,
  genLimit,
  planLimits,
  generateEstimate,
  input,
  setInput,
  loading,
  streamingCards,
  handleGenerate,
  cancelGeneration,
  studyMode = "padrao",
  setStudyMode,
  status,
  cards,
  genMateria,
  setGenMateria,
  derivedMaterias,
  genSubmateria,
  setGenSubmateria,
  derivedSubcatMap,
  handleInputFocus,
  handleInputBlur,
  isMobile,
  C,
  textInpSt,
  setEditingCard,
  setShowManualCreate,
  changeMateria,
  handleFlag,
  onLoadStarterDeck,
}) => {
  const [filterMateria, setFilterMateria] = useState("Todas");
  const [filterSub, setFilterSub] = useState("Todas");
  const [filterPerf, setFilterPerf] = useState("todas");
  const [filterTag, setFilterTag] = useState("Todas");
  const [searchQuery, setSearchQuery] = useState("");
  const [cardPage, setCardPage] = useState(0); // paginação da aba cards (40 por página)
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [targetMateria, setTargetMateria] = useState("");
  const [targetSubmateria, setTargetSubmateria] = useState("");
  const CARDS_PER_PAGE = 40;

  const allMateriaOptions = useMemo(() => {
    const merged = new Set([...ramoOptions, ...(derivedMaterias || [])]);
    return [...merged].sort((a, b) => a.localeCompare(b, "pt"));
  }, [derivedMaterias]);

  const allTags = useMemo(() => {
    const s = new Set();
    cards.forEach((c) => {
      (c.tags || []).forEach((t) => s.add(t));
    });
    return Array.from(s).sort();
  }, [cards]);

  const filteredCards = useMemo(
    () => {
      const q = searchQuery.trim().toLowerCase();
      return cards.filter((c) => {
        const mM = filterMateria === "Todas" || c.materia === filterMateria;
        const mS = filterSub === "Todas" || (c.submateria || "") === (filterSub === "Todas" ? "" : filterSub);
        const mT = filterTag === "Todas" || (c.tags && c.tags.includes(filterTag));

        const lastKey = c.reviewHistory?.length
          ? c.reviewHistory[c.reviewHistory.length - 1].key
          : null;

        const mR = filterPerf === "todas" ? true
          : filterPerf === "novo"     ? !c.reviewHistory?.length
          : filterPerf === "pendente" ? !c.nextReview || c.nextReview <= todayLocal()
          : lastKey === filterPerf;

        const mQ = !q || (
          (c.front || "").toLowerCase().includes(q) ||
          (c.back || "").toLowerCase().includes(q) ||
          (c.citation || "").toLowerCase().includes(q) ||
          (c.materia || "").toLowerCase().includes(q) ||
          (c.submateria || "").toLowerCase().includes(q) ||
          (c.tags || []).some((t) => t.toLowerCase().includes(q))
        );

        return mM && mS && mR && mT && mQ;
      });
    },
    [cards, filterMateria, filterSub, filterPerf, filterTag, searchQuery]
  );

  // Reset to page 0 when filters or search change
  const [prevFilters, setPrevFilters] = useState({ filterMateria, filterSub, filterPerf, filterTag, searchQuery });
  if (prevFilters.filterMateria !== filterMateria ||
      prevFilters.filterSub !== filterSub ||
      prevFilters.filterPerf !== filterPerf ||
      prevFilters.filterTag !== filterTag ||
      prevFilters.searchQuery !== searchQuery) {
    setPrevFilters({ filterMateria, filterSub, filterPerf, filterTag, searchQuery });
    if (cardPage !== 0) setCardPage(0);
  }

  const pagedCards = useMemo(
    () => filteredCards.slice(0, (cardPage + 1) * CARDS_PER_PAGE),
    [filteredCards, cardPage]
  );

  const toggleSelectCard = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchArchive = () => {
    if (selectedIds.size === 0) return;
    if (window.confirm(`Arquivar ${selectedIds.size} flashcard(s) selecionado(s)?`)) {
      if (archiveCards) archiveCards(Array.from(selectedIds));
      setSelectedIds(new Set());
      setSelectionMode(false);
    }
  };

  const handleBatchDelete = () => {
    if (selectedIds.size === 0) return;
    if (window.confirm(`⚠️ Deseja excluir permanentemente ${selectedIds.size} flashcard(s) selecionado(s)? Esta ação é irreversível.`)) {
      if (deleteCards) deleteCards(Array.from(selectedIds));
      setSelectedIds(new Set());
      setSelectionMode(false);
    }
  };

  const handleBatchMove = () => {
    if (selectedIds.size === 0 || !targetMateria.trim()) return;
    if (changeMateriaBatch) changeMateriaBatch(Array.from(selectedIds), targetMateria.trim(), targetSubmateria.trim());
    setShowMoveModal(false);
    setSelectedIds(new Set());
    setSelectionMode(false);
  };

  const activeModeObj = AI_MODES.find((m) => m.key === studyMode) || AI_MODES[0];
  const isOverLimit = input.length > MAX_GENERATE_CHARS;

  return (
    <>
      {/* ── SEÇÃO SUPERIOR: Geração de Cards ── */}
      <div style={{ marginBottom: "0" }}>
        <div style={{
          padding: isMobile ? "1.1rem" : "1.5rem",
          background: C.surface,
          border: `1px solid ${C.border}`,
          borderRadius: "20px",
          boxShadow: C.shadowCard,
        }}>
          {/* Seletor de Modo IA para Concursos */}
          {typeof setStudyMode === "function" && (
            <div style={{ marginBottom: "1rem" }}>
              <div className="section-eyebrow" style={{ marginBottom: "0.45rem" }}>
                <Icons.Zap size={13} color={C.goldMid} /> Modo de Geração
              </div>
              <div
                role="radiogroup"
                aria-label="Modo de Geração com IA"
                style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}
              >
                {AI_MODES.map((m) => {
                  const active = studyMode === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setStudyMode(m.key)}
                      className="btn-press"
                      style={{
                        minHeight: "36px",
                        padding: "0.38rem 0.78rem",
                        borderRadius: "999px",
                        border: `1px solid ${active ? C.goldMid : C.border}`,
                        background: active ? `${C.goldMid}1c` : C.bg,
                        color: active ? C.goldMid : C.textDim,
                        fontSize: "0.74rem",
                        fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                        fontWeight: active ? 700 : 500,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "1fr 1px 320px",
            gap: isMobile ? "1.25rem" : "1.5rem",
            alignItems: "stretch",
          }}>
            {/* ── Coluna esquerda: textarea com contador ── */}
            <div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
              <div className="section-eyebrow" style={{ marginBottom: "0.45rem" }}>
                <Icons.FileText size={13} color={C.goldMid} /> Conteúdo
              </div>
              <label htmlFor="gen-input" style={{
                fontSize: "0.82rem",
                fontWeight: 600,
                color: C.text,
                fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                marginBottom: "0.4rem",
                display: "block",
                letterSpacing: "normal",
                textTransform: "none",
              }}>
                Cole o conteúdo para gerar flashcards
              </label>

              <div style={{ position: "relative", flex: 1, display: "flex", flexDirection: "column" }}>
                <textarea
                  id="gen-input"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={activeModeObj.placeholder}
                  style={{
                    width: "100%",
                    minHeight: isMobile ? "105px" : "132px",
                    maxHeight: "260px",
                    overflowY: "auto",
                    flex: 1,
                    background: C.inputBg,
                    border: `1px solid ${isOverLimit ? C.red : C.border}`,
                    color: C.text,
                    padding: "0.8rem 0.8rem 1.85rem",
                    fontSize: "0.86rem",
                    fontFamily: "'Lora', Georgia, serif",
                    lineHeight: 1.65,
                    resize: "vertical",
                    outline: "none",
                    boxSizing: "border-box",
                    borderRadius: "12px",
                    transition: "border-color 0.18s, box-shadow 0.18s",
                  }}
                  onFocus={handleInputFocus}
                  onBlur={handleInputBlur}
                />
                <div style={{
                  position: "absolute",
                  bottom: "7px",
                  right: "10px",
                  fontSize: "0.66rem",
                  fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                  fontVariantNumeric: "tabular-nums",
                  fontWeight: isOverLimit ? 700 : 500,
                  color: isOverLimit ? C.red : C.textDim,
                  pointerEvents: "none",
                  userSelect: "none",
                  background: C.inputBg,
                  padding: "1px 6px",
                  borderRadius: "4px",
                }}>
                  {input.length.toLocaleString("pt-BR")} / 12.000 caracteres
                </div>
              </div>
              {isOverLimit && (
                <div role="alert" style={{ marginTop: "0.35rem", fontSize: "0.74rem", color: C.red, fontWeight: 600 }}>
                  Texto excede o limite de 12.000 caracteres por geração. Divida em trechos menores.
                </div>
              )}
            </div>

            {/* ── Linha divisória vertical no desktop ── */}
            {!isMobile ? (
              <div style={{ width: "1px", background: C.border, height: "100%", alignSelf: "stretch" }} />
            ) : null}

            {/* ── Coluna direita: campos + botões ── */}
            <div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
              <div className="section-eyebrow" style={{ marginBottom: "0.45rem" }}>
                <Icons.Sparkles size={13} color={C.goldMid} /> Configurações
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", flex: 1 }}>
                <div>
                  <label htmlFor="gen-materia" style={{
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: C.text,
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    marginBottom: "0.35rem",
                    display: "block",
                    letterSpacing: "normal",
                    textTransform: "none",
                  }}>
                    Disciplina <span style={{ color: C.goldMid }}>*</span>
                  </label>
                  <select
                    id="gen-materia"
                    className="custom-select"
                    value={genMateria}
                    onChange={(e) => setGenMateria(e.target.value)}
                    style={{
                      background: C.inputBg,
                      borderColor: C.border,
                      color: genMateria ? C.text : C.textDim,
                      borderRadius: "12px",
                    }}
                    onFocus={handleInputFocus}
                    onBlur={handleInputBlur}
                  >
                    <option value="">Selecione uma disciplina...</option>
                    {allMateriaOptions.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="gen-submateria" style={{
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: C.text,
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    marginBottom: "0.35rem",
                    display: "block",
                    letterSpacing: "normal",
                    textTransform: "none",
                  }}>
                    Categoria (opcional)
                  </label>
                  <input
                    id="gen-submateria"
                    value={genSubmateria}
                    onChange={(e) => setGenSubmateria(e.target.value)}
                    placeholder="Ex: Licitações, Crase, Contratos..."
                    style={{
                      ...textInpSt,
                      width: "100%",
                      borderRadius: "12px",
                      height: "42px",
                      fontSize: "0.84rem",
                    }}
                    onFocus={handleInputFocus}
                    onBlur={handleInputBlur}
                  />
                </div>

                {(() => {
                  const hasInput = Boolean(input.trim());
                  const hasMateria = Boolean(genMateria);
                  const canGenerate = !loading && hasInput && hasMateria && !isOverLimit;

                  let helperText = "";
                  if (isOverLimit) {
                    helperText = "Reduza o texto para até 12.000 caracteres";
                  } else if (!hasInput && !hasMateria) {
                    helperText = "Cole o conteúdo e selecione a disciplina para gerar";
                  } else if (!hasInput) {
                    helperText = "Cole ou digite o conteúdo para gerar";
                  } else if (!hasMateria) {
                    helperText = "Selecione a disciplina acima para habilitar";
                  }

                  return (
                    <div style={{ display: "flex", flexDirection: "column", marginTop: "auto", paddingTop: "0.5rem" }}>
                      <button
                        onClick={handleGenerate}
                        disabled={!canGenerate}
                        type="button"
                        style={{
                          height: "44px",
                          minHeight: "44px",
                          background: canGenerate
                            ? "linear-gradient(135deg, #b8860b, #9a7008)"
                            : "rgba(184, 134, 11, 0.35)",
                          color: canGenerate ? "#ffffff" : "rgba(255, 255, 255, 0.8)",
                          border: "none",
                          cursor: canGenerate ? "pointer" : "not-allowed",
                          fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                          fontWeight: 600,
                          borderRadius: "12px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "0.5rem",
                          fontSize: "0.82rem",
                          letterSpacing: "0.02em",
                          width: "100%",
                          boxShadow: canGenerate ? "0 2px 10px rgba(184, 134, 11, 0.3)" : "none",
                          transition: "all 0.18s cubic-bezier(0.4, 0, 0.2, 1)",
                        }}
                        title={!canGenerate ? helperText : "Clique para gerar flashcards com IA"}
                      >
                        {loading ? (
                          <>
                            <div style={{
                              width: "16px",
                              height: "16px",
                              border: "2px solid rgba(255,255,255,0.4)",
                              borderTop: "2px solid #fff",
                              borderRadius: "50%",
                              animation: "spin 0.8s linear infinite",
                            }} />
                            <span>Gerando flashcards...</span>
                          </>
                        ) : (
                          <>
                            <Icons.Sparkles color={canGenerate ? "#fff" : "rgba(255,255,255,0.75)"} size={16} />
                            <span>Gerar Flashcards</span>
                          </>
                        )}
                      </button>

                      {!canGenerate && !loading && helperText && (
                        <div style={{
                          fontSize: "0.7rem",
                          color: isOverLimit ? C.red : C.textDim,
                          fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                          textAlign: "center",
                          marginTop: "6px",
                          lineHeight: 1.3,
                        }}>
                          {helperText}
                        </div>
                      )}

                      {generateEstimate && (
                        <div style={{ fontSize: "0.66rem", color: C.textDim, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", textAlign: "center", marginTop: "4px" }}>
                          tempo estimado: {generateEstimate}
                        </div>
                      )}

                      <div style={{ height: "10px" }} />

                      <button
                        type="button"
                        onClick={() => setShowManualCreate(true)}
                        style={{
                          background: "transparent",
                          color: C.text,
                          border: `1px solid ${C.border}`,
                          padding: "0 0.9rem",
                          fontSize: "0.78rem",
                          fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                          fontWeight: 500,
                          cursor: "pointer",
                          borderRadius: "12px",
                          display: "flex",
                          alignItems: "center",
                          gap: "0.4rem",
                          whiteSpace: "nowrap",
                          height: "42px",
                          minHeight: "42px",
                          width: "100%",
                          justifyContent: "center",
                          transition: "all 0.18s",
                        }}
                      >
                        <Icons.Plus color={C.textDim} size={14} /> Adicionar Manualmente
                      </button>

                      {keyType !== "dev" && (() => {
                        const lim = genLimit ?? planLimits?.[keyType] ?? (keyType === "paid" ? 30 : keyType === "test" ? 50 : 3);
                        const remaining = Math.max(0, lim - (genUsedToday ?? 0));
                        if (remaining === 0) return (
                          <div style={{ fontSize: "0.66rem", color: C.textDim, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", textAlign: "center", lineHeight: 1.5, marginTop: "6px" }}>
                            Limite atingido · <span style={{ color: C.goldMid }}>crie manualmente à vontade</span>
                          </div>
                        );
                        return (
                          <div style={{ fontSize: "0.66rem", color: C.textDim, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", textAlign: "center", marginTop: "6px" }}>
                            {remaining} {remaining === 1 ? "geração disponível" : "gerações disponíveis"} hoje
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>

        {/* Status messages & Skeleton Loading */}
        {loading && (
          <div style={{ marginTop: "1rem" }}>
            <div style={{
              padding: "0.85rem 1.1rem",
              background: C.surface,
              border: `1px solid ${C.border}`,
              borderRadius: "14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.85rem",
              flexWrap: "wrap",
              boxShadow: C.shadowCard,
              marginBottom: "1rem",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flex: 1, minWidth: "200px" }}>
                <div style={{
                  width: "20px",
                  height: "20px",
                  border: `2px solid ${C.border}`,
                  borderTop: `2px solid ${C.goldMid}`,
                  borderRadius: "50%",
                  animation: "spin 0.8s linear infinite",
                  flexShrink: 0,
                }} />
                <span style={{ fontSize: "0.85rem", color: C.text, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", lineHeight: 1.5 }}>
                  {streamingCards && streamingCards.length > 0
                    ? `Sintetizando cards em tempo real (${streamingCards.length} gerados)...`
                    : "Seus flashcards estão sendo sintetizados pela IA, por favor aguarde..."}
                </span>
              </div>
              {typeof cancelGeneration === "function" && (
                <button
                  type="button"
                  onClick={cancelGeneration}
                  style={{
                    minHeight: "38px",
                    padding: "0.4rem 0.9rem",
                    borderRadius: "10px",
                    border: `1px solid ${C.red}66`,
                    background: "transparent",
                    color: C.red,
                    fontSize: "0.76rem",
                    fontWeight: 600,
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    cursor: "pointer",
                  }}
                >
                  Cancelar
                </button>
              )}
            </div>

            {/* Cards concluídos via SSE em tempo real */}
            {streamingCards && streamingCards.length > 0 && (
              <div style={{ marginBottom: "1.2rem" }}>
                <div className="card-grid">
                  {streamingCards.map((sc, i) => {
                    const isCloze = sc.cardType === "cloze" || hasCloze(sc.front);
                    return (
                      <div
                        key={sc.id || i}
                        style={{
                          background: C.card,
                          border: `1.5px solid ${C.goldMid}55`,
                          borderRadius: "20px",
                          padding: "1.2rem",
                          display: "flex",
                          flexDirection: "column",
                          gap: "0.65rem",
                          boxShadow: C.shadowCard,
                          animation: "fadeIn 0.3s ease",
                        }}
                      >
                        <div style={{ fontSize: "0.64rem", textTransform: "uppercase", letterSpacing: "0.08em", color: C.goldMid, fontWeight: 700, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)" }}>
                          Novo Card #{i + 1}
                        </div>
                        <div
                          style={{ fontSize: "0.88rem", color: C.text, fontFamily: "'Lora', Georgia, serif", lineHeight: 1.5 }}
                          dangerouslySetInnerHTML={{ __html: safeHtml(sc.front, { applyBold: false, clozeMode: isCloze ? "front" : null }) }}
                        />
                        <div
                          style={{ fontSize: "0.82rem", color: C.textDim, fontFamily: "'Lora', Georgia, serif", lineHeight: 1.5, borderTop: `1px solid ${C.divider}`, paddingTop: "0.5rem" }}
                          dangerouslySetInnerHTML={{ __html: safeHtml(sc.back, true) }}
                        />
                        {sc.citation && (
                          <div style={{ fontSize: "0.72rem", color: C.goldMid, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 600 }}>
                            {sc.citation}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Skeletons representativos para cards em andamento */}
            <div className="card-grid">
              {[1, 2].map((k) => (
                <div key={k} style={{
                  background: C.card,
                  border: `1px solid ${C.border}`,
                  borderRadius: "20px",
                  padding: "1.2rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                  minHeight: "180px",
                }}>
                  <div className="skeleton-box" style={{ width: "40%", height: "16px" }} />
                  <div className="skeleton-box" style={{ width: "90%", height: "20px" }} />
                  <div className="skeleton-box" style={{ width: "70%", height: "20px" }} />
                  <div className="skeleton-box" style={{ width: "30%", height: "14px", marginTop: "auto" }} />
                </div>
              ))}
            </div>
          </div>
        )}

        {!loading && status?.type === "ok" && (
          <div style={{
            marginTop: "0.85rem",
            padding: "0.9rem 1.2rem",
            background: C.green + "14",
            border: `1px solid ${C.green}`,
            borderRadius: "14px",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
          }}>
            <Icons.CheckCircle color={C.green} size={22} />
            <div>
              <div style={{ fontSize: "0.88rem", color: C.green, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 600 }}>
                {status.msg || `${status.count} card${status.count > 1 ? "s" : ""} adicionado${status.count > 1 ? "s" : ""} à sua coleção`}
              </div>
              {(status.mat || status.sub) && (
                <div style={{ fontSize: "0.72rem", color: C.textDim, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", marginTop: "0.2rem" }}>
                  {status.mat}{status.sub ? ` · ${status.sub}` : ""}
                </div>
              )}
            </div>
          </div>
        )}

        {!loading && status?.type === "err" && (
          <div role="alert" style={{
            marginTop: "0.85rem",
            padding: "0.85rem 1.2rem",
            background: C.red + "12",
            border: `1px solid ${C.red}`,
            borderRadius: "14px",
            fontSize: "0.82rem",
            fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
            color: C.red,
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
          }}>
            <Icons.AlertCircle color={C.red} size={18} />
            <span>{status.msg}</span>
          </div>
        )}
      </div>

      {/* ── Divisor assimétrico (escondido no mobile) ── */}
      {!isMobile && (
        <div style={{ position: "relative", margin: "2rem 0", height: "1px" }}>
          <div style={{ position: "absolute", left: 0, right: "60%", height: "1px", background: `linear-gradient(90deg, transparent, ${C.goldMid})` }} />
          <div style={{ position: "absolute", left: "40%", right: 0, height: "1px", background: `linear-gradient(90deg, ${C.goldMid}, transparent)` }} />
          <div style={{ position: "absolute", left: "50%", top: "-3px", transform: "translateX(-50%)", width: "7px", height: "7px", borderRadius: "50%", background: C.goldMid }} />
        </div>
      )}

      {/* ── SEÇÃO INFERIOR: Lista de Cards ── */}
      <div style={{ marginTop: isMobile ? "1.5rem" : "0" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.85rem", gap: "0.6rem", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.68rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textDim, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 600 }}>
              {filteredCards.length} {filteredCards.length === 1 ? "flashcard" : "flashcards"}
            </span>
            {cards.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const next = !selectionMode;
                  setSelectionMode(next);
                  if (!next) setSelectedIds(new Set());
                }}
                style={{
                  background: selectionMode ? `${C.goldMid}20` : "transparent",
                  border: `1px solid ${selectionMode ? C.goldMid : C.border}`,
                  color: selectionMode ? C.goldMid : C.textDim,
                  padding: "0.3rem 0.65rem",
                  minHeight: "34px",
                  borderRadius: "8px",
                  fontSize: "0.7rem",
                  fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                  fontWeight: 600,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  transition: "all 0.15s",
                }}
              >
                <Icons.Layers size={13} color={selectionMode ? C.goldMid : C.textDim} />
                <span>{selectionMode ? "Concluir seleção" : "Ações em massa"}</span>
              </button>
            )}
            {selectionMode && pagedCards.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (selectedIds.size === pagedCards.length) {
                    setSelectedIds(new Set());
                  } else {
                    setSelectedIds(new Set(pagedCards.map((c) => c.id)));
                  }
                }}
                style={{
                  background: "transparent",
                  border: `1px solid ${C.border}`,
                  color: C.textDim,
                  padding: "0.3rem 0.65rem",
                  minHeight: "34px",
                  borderRadius: "8px",
                  fontSize: "0.7rem",
                  fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                  cursor: "pointer",
                }}
              >
                {selectedIds.size === pagedCards.length ? "Desmarcar todos" : `Marcar exibidos (${pagedCards.length})`}
              </button>
            )}
          </div>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flex: isMobile ? "1 1 100%" : "0 1 auto", justifyContent: isMobile ? "space-between" : "flex-end", flexWrap: "wrap" }}>
            {cards.length > 0 && (
              <div style={{ position: "relative", flex: isMobile ? "1 1 180px" : "0 1 240px", minWidth: "160px" }}>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar palavra, artigo, tag..."
                  aria-label="Buscar flashcards na coleção"
                  style={{
                    ...textInpSt,
                    width: "100%",
                    height: "38px",
                    paddingRight: searchQuery ? "2rem" : "0.75rem",
                    borderRadius: "999px",
                    fontSize: "0.78rem",
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Limpar busca"
                    style={{
                      position: "absolute",
                      right: "4px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "transparent",
                      border: "none",
                      color: C.textDim,
                      width: "28px",
                      height: "28px",
                      cursor: "pointer",
                      fontSize: "0.75rem",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
            )}
            <SmartFilter
              materias={derivedMaterias}
              subcatMap={derivedSubcatMap}
              filterMateria={filterMateria}
              setFilterMateria={setFilterMateria}
              filterSub={filterSub}
              setFilterSub={setFilterSub}
              filterPerf={filterPerf}
              setFilterPerf={setFilterPerf}
              C={C}
              isMobile={isMobile}
            />
          </div>
        </div>

        {filterMateria !== "Todas" && (derivedSubcatMap[filterMateria] || []).length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "1rem", paddingBottom: "0.75rem", borderBottom: `1px solid ${C.divider}` }}>
            <span style={{ fontSize: "0.62rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textDim, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", alignSelf: "center", marginRight: "0.2rem", fontWeight: 600 }}>Sub:</span>
            {["Todas", ...(derivedSubcatMap[filterMateria] || [])].map((s) => (
              <button key={s} type="button" onClick={() => setFilterSub(s)} aria-pressed={filterSub === s}
                style={{ background: filterSub === s ? C.goldMid : C.surface, border: `1px solid ${filterSub === s ? C.goldMid : C.border}`, color: filterSub === s ? "#fff" : C.textDim, padding: "0.3rem 0.7rem", minHeight: "32px", fontSize: "0.72rem", fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: filterSub === s ? 600 : 400, cursor: "pointer", borderRadius: "20px" }}>
                {s}
              </button>
            ))}
          </div>
        )}

        {allTags.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem", marginBottom: "0.85rem", alignItems: "center" }}>
            <span style={{ fontSize: "0.62rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textDim, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)", fontWeight: 600, marginRight: "0.2rem" }}>Tags:</span>
            {["Todas", ...allTags].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterTag(t)}
                aria-pressed={filterTag === t}
                style={{
                  background: filterTag === t ? `${C.gold}22` : C.surface,
                  border: `1px solid ${filterTag === t ? C.gold : C.border}`,
                  color: filterTag === t ? C.gold : C.textDim,
                  padding: "0.24rem 0.6rem",
                  minHeight: "30px",
                  fontSize: "0.7rem",
                  fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                  fontWeight: filterTag === t ? 600 : 400,
                  cursor: "pointer",
                  borderRadius: "14px",
                  transition: "all 0.12s ease",
                }}
              >
                {t === "Todas" ? "Todas" : `#${t}`}
              </button>
            ))}
          </div>
        )}

        {filteredCards.length === 0 ? (
          <div style={{
            textAlign: "center",
            padding: isMobile ? "2.25rem 1.25rem" : "3.25rem 2rem",
            background: C.surface,
            border: `1px solid ${C.border}`,
            borderRadius: "20px",
            boxShadow: C.shadowCard,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            marginTop: "0.5rem",
          }}>
            {cards.length === 0 ? (
              <>
                <div style={{
                  width: "64px",
                  height: "64px",
                  borderRadius: "50%",
                  background: `${C.goldMid}14`,
                  border: `1px solid ${C.goldMid}33`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: "1rem",
                }}>
                  <Icons.Layers size={32} color={C.goldMid} />
                </div>
                <h3 style={{
                  margin: "0 0 0.5rem",
                  fontSize: "1.15rem",
                  fontWeight: 600,
                  color: C.text,
                  fontFamily: "'Lora', Georgia, serif",
                }}>
                  Nenhum flashcard ainda
                </h3>
                <p style={{
                  margin: "0 0 1.4rem",
                  fontSize: "0.86rem",
                  color: C.textDim,
                  maxWidth: "440px",
                  lineHeight: 1.6,
                  fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                }}>
                  Carregue o baralho inicial gratuito (sem gastar cota de IA) para testar o estudo imediatamente, ou cole seu material acima.
                </p>
                <div style={{ display: "flex", gap: "0.7rem", flexWrap: "wrap", justifyContent: "center" }}>
                  {typeof onLoadStarterDeck === "function" && (
                    <button
                      type="button"
                      onClick={onLoadStarterDeck}
                      className="btn-press"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.45rem",
                        background: `linear-gradient(180deg, ${C.goldLight} 0%, ${C.gold} 100%)`,
                        color: "#ffffff",
                        border: `1px solid ${C.goldMid}`,
                        borderRadius: "12px",
                        padding: "0.7rem 1.3rem",
                        minHeight: "44px",
                        fontSize: "0.82rem",
                        fontWeight: 600,
                        fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                        cursor: "pointer",
                        boxShadow: "0 2px 8px rgba(184, 134, 11, 0.25)",
                      }}
                    >
                      <Icons.Sparkles size={16} color="#fff" />
                      <span>Carregar Baralho Inicial (10 cards)</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const el = document.getElementById("gen-input");
                      if (el) {
                        el.scrollIntoView({ behavior: "smooth", block: "center" });
                        el.focus();
                      }
                    }}
                    type="button"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.45rem",
                      background: "transparent",
                      color: C.text,
                      border: `1px solid ${C.border}`,
                      borderRadius: "12px",
                      padding: "0.7rem 1.15rem",
                      minHeight: "44px",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      cursor: "pointer",
                    }}
                  >
                    <Icons.Clipboard size={16} color={C.textDim} />
                    <span>Colar conteúdo</span>
                  </button>
                  <button
                    onClick={() => {
                      setInput("Art. 5º Todos são iguais perante a lei, sem distinção de qualquer natureza, garantindo-se aos brasileiros e aos estrangeiros residentes no País a inviolabilidade do direito à vida, à liberdade, à igualdade, à segurança e à propriedade, nos termos seguintes:\n\nI - homens e mulheres são iguais em direitos e obrigações, nos termos desta Constituição;\nII - ninguém será obrigado a fazer ou deixar de fazer alguma coisa senão em virtude de lei;\nIII - ninguém será submetido a tortura nem a tratamento desumano ou degradante.");
                      setGenMateria("Direito Constitucional");
                      setGenSubmateria("Direitos Fundamentais");
                      const el = document.getElementById("gen-input");
                      if (el) {
                        el.scrollIntoView({ behavior: "smooth", block: "center" });
                        el.focus();
                      }
                    }}
                    type="button"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.45rem",
                      background: "transparent",
                      color: C.textDim,
                      border: `1px solid ${C.border}`,
                      borderRadius: "12px",
                      padding: "0.7rem 1.1rem",
                      minHeight: "44px",
                      fontSize: "0.82rem",
                      fontWeight: 500,
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      cursor: "pointer",
                    }}
                  >
                    <Icons.FileText size={15} color={C.goldMid} />
                    <span>Preencher exemplo para IA</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "50%",
                  background: `${C.border}33`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: "0.85rem",
                }}>
                  <Icons.Inbox size={26} color={C.textDim} />
                </div>
                <h3 style={{
                  margin: "0 0 0.4rem",
                  fontSize: "1.05rem",
                  fontWeight: 600,
                  color: C.text,
                  fontFamily: "'Lora', Georgia, serif",
                }}>
                  Nenhum card encontrado
                </h3>
                <p style={{
                  margin: "0 0 1.25rem",
                  fontSize: "0.82rem",
                  color: C.textDim,
                  fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                }}>
                  Nenhum flashcard corresponde aos filtros ou busca selecionados.
                </p>
                <button
                  onClick={() => {
                    setFilterMateria("Todas");
                    setFilterSub("Todas");
                    setFilterPerf("todas");
                    setFilterTag("Todas");
                    setSearchQuery("");
                  }}
                  type="button"
                  style={{
                    background: "transparent",
                    color: C.goldMid,
                    border: `1px solid ${C.goldMid}`,
                    borderRadius: "10px",
                    padding: "0.55rem 1.15rem",
                    minHeight: "40px",
                    fontSize: "0.8rem",
                    fontWeight: 600,
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    cursor: "pointer",
                  }}
                >
                  Limpar filtros
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="card-grid">
              {pagedCards.map((card) => (
                <FlashCard
                  key={card.id}
                  card={card}
                  onArchive={archiveCard}
                  onChangeMateria={changeMateria}
                  onEdit={setEditingCard}
                  onFlag={handleFlag}
                  C={C}
                  allMaterias={derivedMaterias}
                  allSubcatMap={derivedSubcatMap}
                  isSelected={selectedIds.has(card.id)}
                  onToggleSelect={selectionMode ? toggleSelectCard : undefined}
                />
              ))}
            </div>
            {filteredCards.length > pagedCards.length && (
              <div style={{ textAlign: "center", marginTop: "1.5rem" }}>
                <button
                  type="button"
                  onClick={() => setCardPage(p => p + 1)}
                  style={{
                    background: "transparent",
                    border: `1px solid ${C.border}`,
                    color: C.text,
                    padding: "0.65rem 1.6rem",
                    minHeight: "42px",
                    fontSize: "0.8rem",
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    fontWeight: 500,
                    cursor: "pointer",
                    borderRadius: "12px",
                    transition: "border-color 0.15s",
                  }}
                >
                  Carregar mais ({filteredCards.length - pagedCards.length} restantes)
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── BARRA FLUTUANTE DE AÇÕES EM MASSA ── */}
      {selectionMode && selectedIds.size > 0 && (
        <div
          style={{
            position: "fixed",
            bottom: isMobile ? "calc(72px + env(safe-area-inset-bottom, 12px))" : "1.2rem",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 999,
            background: C.surface,
            border: `1.5px solid ${C.goldMid}`,
            boxShadow: "0 12px 36px rgba(0,0,0,0.35)",
            borderRadius: "16px",
            padding: "0.6rem 0.9rem",
            display: "flex",
            alignItems: "center",
            gap: isMobile ? "0.4rem" : "0.7rem",
            maxWidth: "94vw",
            flexWrap: isMobile ? "wrap" : "nowrap",
            justifyContent: "center",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
          }}
        >
          <span
            style={{
              fontSize: "0.78rem",
              fontWeight: 700,
              color: C.goldMid,
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              marginRight: "0.2rem",
            }}
          >
            {selectedIds.size} selecionado{selectedIds.size !== 1 ? "s" : ""}
          </span>

          <button
            type="button"
            onClick={() => {
              setTargetMateria(derivedMaterias[0] || "Geral");
              setTargetSubmateria("");
              setShowMoveModal(true);
            }}
            style={{
              background: "transparent",
              border: `1px solid ${C.border}`,
              color: C.text,
              borderRadius: "10px",
              padding: "0.45rem 0.75rem",
              minHeight: "38px",
              fontSize: "0.74rem",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              whiteSpace: "nowrap",
            }}
          >
            <Icons.Tag size={13} color={C.textDim} />
            <span>Mover Matéria</span>
          </button>

          <button
            type="button"
            onClick={handleBatchArchive}
            style={{
              background: "transparent",
              border: `1px solid ${C.border}`,
              color: C.text,
              borderRadius: "10px",
              padding: "0.45rem 0.75rem",
              minHeight: "38px",
              fontSize: "0.74rem",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              whiteSpace: "nowrap",
            }}
          >
            <Icons.Archive size={13} color={C.textDim} />
            <span>Arquivar</span>
          </button>

          <button
            type="button"
            onClick={handleBatchDelete}
            style={{
              background: "transparent",
              border: `1px solid ${C.red}66`,
              color: C.red,
              borderRadius: "10px",
              padding: "0.45rem 0.75rem",
              minHeight: "38px",
              fontSize: "0.74rem",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              whiteSpace: "nowrap",
            }}
          >
            <Icons.Trash size={13} color={C.red} />
            <span>Excluir</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            style={{
              background: "none",
              border: "none",
              color: C.textDim,
              cursor: "pointer",
              fontSize: "0.74rem",
              minHeight: "38px",
              padding: "0.3rem 0.6rem",
            }}
          >
            Desmarcar
          </button>
        </div>
      )}

      {/* ── MODAL MOVER MATÉRIA EM LOTE ── */}
      {showMoveModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.7)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "1rem",
          }}
        >
          <div
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: "20px",
              padding: "1.5rem",
              maxWidth: "400px",
              width: "100%",
              boxShadow: C.shadowCard,
            }}
          >
            <h3 style={{ margin: "0 0 1rem", fontSize: "1rem", color: C.text, fontFamily: "'Lora', Georgia, serif" }}>
              Mover {selectedIds.size} flashcard{selectedIds.size !== 1 ? "s" : ""}
            </h3>
            <div style={{ marginBottom: "0.85rem" }}>
              <label htmlFor="bulk-mat" style={{ display: "block", fontSize: "0.72rem", color: C.textDim, marginBottom: "0.3rem" }}>
                Nova Matéria
              </label>
              <input
                id="bulk-mat"
                type="text"
                list="bulk-materias-list"
                value={targetMateria}
                onChange={(e) => setTargetMateria(e.target.value)}
                placeholder="Nome da matéria"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "0.55rem 0.75rem",
                  minHeight: "40px",
                  borderRadius: "10px",
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: C.text,
                  fontSize: "0.82rem",
                }}
              />
              <datalist id="bulk-materias-list">
                {allMateriaOptions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
            <div style={{ marginBottom: "1.2rem" }}>
              <label htmlFor="bulk-sub" style={{ display: "block", fontSize: "0.72rem", color: C.textDim, marginBottom: "0.3rem" }}>
                Nova Submatéria (opcional)
              </label>
              <input
                id="bulk-sub"
                type="text"
                value={targetSubmateria}
                onChange={(e) => setTargetSubmateria(e.target.value)}
                placeholder="Ex: Teoria Geral, Recursos..."
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "0.55rem 0.75rem",
                  minHeight: "40px",
                  borderRadius: "10px",
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: C.text,
                  fontSize: "0.82rem",
                }}
              />
            </div>
            <div style={{ display: "flex", gap: "0.6rem", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => setShowMoveModal(false)}
                style={{
                  background: "transparent",
                  border: `1px solid ${C.border}`,
                  color: C.textDim,
                  padding: "0.5rem 1rem",
                  minHeight: "40px",
                  borderRadius: "10px",
                  cursor: "pointer",
                  fontSize: "0.78rem",
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleBatchMove}
                disabled={!targetMateria.trim()}
                style={{
                  background: C.goldMid,
                  border: "none",
                  color: "#fff",
                  padding: "0.5rem 1.2rem",
                  minHeight: "40px",
                  borderRadius: "10px",
                  cursor: targetMateria.trim() ? "pointer" : "not-allowed",
                  fontWeight: 600,
                  fontSize: "0.78rem",
                  opacity: targetMateria.trim() ? 1 : 0.6,
                }}
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});

export default CardsTab;
