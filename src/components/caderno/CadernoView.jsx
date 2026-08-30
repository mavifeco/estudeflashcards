import { useState, useMemo, useCallback, useRef, useEffect, memo } from "react";
import { safeHtml, mkId } from "../../utils/appCore.js";
import Icons from "../Icons.jsx";
import ModalBase from "../ModalBase.jsx";
import EditalManager from "../edital/EditalManager.jsx";

const CadernoView = memo(({ caderno, setCaderno, persist, C, isMobile, safeHtml, onGenerateFlashcards, genLoading, genStatus, allMaterias = [], allSubcatMap = {} }) => {
  const [materialTab, setMaterialTab] = useState("editais");
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [viewArticle, setViewArticle] = useState(null); // bloco to view in modal
  const [activeExpIdx, setActiveExpIdx] = useState(0); // active explanation index in modal
  const [confirmDelete, setConfirmDelete] = useState(null); // bloco id to confirm delete
  const [editingMateria, setEditingMateria] = useState(null); // { pageId, value }
  const [editingBlocoMateria, setEditingBlocoMateria] = useState(null); // { pageId, blocoId, targetPageMateria, targetCategoria }
  const [editingExpId, setEditingExpId] = useState(null);
  const [editingExpText, setEditingExpText] = useState("");
  const [editingTitulo, setEditingTitulo] = useState(false);
  const [editingTituloText, setEditingTituloText] = useState("");
  const [editingLei, setEditingLei] = useState(false);
  const [editingLeiText, setEditingLeiText] = useState("");
  const [articleIdx, setArticleIdx] = useState(0);
  const pagesScrollRef = useRef(null);
  const swipeStartX = useRef(null);
  const pages = caderno || [];
  const activePage = pages[activePageIdx] || null;

  const handleRenameMateria = useCallback((pageId, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setCaderno(prev => {
      // Check if target matéria already exists — merge if so
      const updated = JSON.parse(JSON.stringify(prev));
      const srcIdx = updated.findIndex(p => p.id === pageId);
      if (srcIdx < 0) return prev;
      const existingIdx = updated.findIndex(p => p.materia === trimmed && p.id !== pageId);
      if (existingIdx >= 0) {
        // Merge blocos into existing page
        updated[existingIdx].blocos.push(...updated[srcIdx].blocos);
        updated.splice(srcIdx, 1);
      } else {
        updated[srcIdx].materia = trimmed;
      }
      persist({ caderno: updated });
      return updated;
    });
    setEditingMateria(null);
  }, [setCaderno, persist]);

  const handleMoveBlocoToMateria = useCallback((pageId, blocoId, targetMateria, targetCategoria = "") => {
    const trimmed = targetMateria.trim();
    if (!trimmed) return;
    setCaderno(prev => {
      const updated = JSON.parse(JSON.stringify(prev));
      const srcPage = updated.find(p => p.id === pageId);
      if (!srcPage) return prev;
      const blocoIdx = srcPage.blocos.findIndex(b => b.id === blocoId);
      if (blocoIdx < 0) return prev;
      const bloco = srcPage.blocos.splice(blocoIdx, 1)[0];
      bloco.categoria = targetCategoria.trim();
      // Find or create target page
      let targetPage = updated.find(p => p.materia === trimmed);
      if (!targetPage) {
        targetPage = { id: mkId(), materia: trimmed, blocos: [], createdAt: new Date().toISOString() };
        updated.push(targetPage);
      }
      targetPage.blocos.push(bloco);
      // Remove empty pages
      const cleaned = updated.filter(p => p.blocos.length > 0);
      persist({ caderno: cleaned });
      return cleaned;
    });
    setEditingBlocoMateria(null);
    setViewArticle(null);
  }, [setCaderno, persist]);

  const goToPage = useCallback((idx) => {
    if (idx < 0 || idx >= pages.length) return;
    setActivePageIdx(idx);
    if (pagesScrollRef.current) {
      pagesScrollRef.current.scrollTo({ left: idx * pagesScrollRef.current.offsetWidth, behavior: "smooth" });
    }
  }, [pages.length]);

  const groupPageBlocos = useCallback((blocos) => {
    const sorted = [...blocos].sort((a, b) => {
      const na = parseInt(a.artigo.replace(/\D/g, "")) || 0;
      const nb = parseInt(b.artigo.replace(/\D/g, "")) || 0;
      return na - nb || a.artigo.localeCompare(b.artigo, "pt-BR");
    });
    const groups = [];
    const lawIndex = new Map();
    const noLawGroup = { id: "__other__", label: "Outros artigos", blocos: [], isLawGroup: false };

    sorted.forEach((bloco) => {
      const law = (bloco.lei || "").trim();
      if (law) {
        if (!lawIndex.has(law)) {
          lawIndex.set(law, groups.length);
          groups.push({ id: `law-${law}`, label: law, blocos: [], isLawGroup: true });
        }
        groups[lawIndex.get(law)].blocos.push(bloco);
      } else {
        noLawGroup.blocos.push(bloco);
      }
    });

    if (noLawGroup.blocos.length) groups.push(noLawGroup);
    return groups;
  }, []);

  const handleDeleteBloco = useCallback((pageId, blocoId) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return { ...p, blocos: p.blocos.filter(b => b.id !== blocoId) };
      }).filter(p => p.blocos.length > 0);
      persist({ caderno: updated });
      return updated;
    });
    setViewArticle(null);
    setConfirmDelete(null);
  }, [setCaderno, persist]);

  const handleDeleteExplicacao = useCallback((pageId, blocoId, expId) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => {
            if (b.id !== blocoId) return b;
            return { ...b, explicacoes: b.explicacoes.filter(e => e.id !== expId) };
          }).filter(b => b.explicacoes.length > 0),
        };
      }).filter(p => p.blocos.length > 0);
      persist({ caderno: updated });
      // Sync viewArticle so modal reflects deletion immediately
      const updatedPage = updated.find(p => p.id === pageId);
      const updatedBloco = updatedPage?.blocos.find(b => b.id === blocoId);
      setViewArticle(updatedBloco || null);
      return updated;
    });
  }, [setCaderno, persist]);

  const handleSaveTitulo = useCallback((pageId, blocoId, titulo) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => b.id === blocoId ? { ...b, titulo } : b),
        };
      });
      persist({ caderno: updated });
      const updatedPage = updated.find(p => p.id === pageId);
      const updatedBloco = updatedPage?.blocos.find(b => b.id === blocoId);
      if (updatedBloco) setViewArticle(updatedBloco);
      return updated;
    });
    setEditingTitulo(false);
  }, [setCaderno, persist]);

  const handleSaveLei = useCallback((pageId, blocoId, lei) => {
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => b.id === blocoId ? { ...b, lei } : b),
        };
      });
      persist({ caderno: updated });
      const updatedPage = updated.find(p => p.id === pageId);
      const updatedBloco = updatedPage?.blocos.find(b => b.id === blocoId);
      if (updatedBloco) setViewArticle(updatedBloco);
      return updated;
    });
    setEditingLei(false);
  }, [setCaderno, persist]);

  const handleStartEditExplicacao = useCallback((expId, text) => {
    setEditingExpId(expId);
    setEditingExpText(text || "");
  }, []);

  const handleSaveExplicacao = useCallback((pageId, blocoId, expId) => {
    if (!editingExpId) return;
    const newText = editingExpText;
    setCaderno(prev => {
      const updated = prev.map(p => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          blocos: p.blocos.map(b => {
            if (b.id !== blocoId) return b;
            return {
              ...b,
              explicacoes: b.explicacoes.map(e => e.id === expId ? { ...e, explicacao: newText } : e),
            };
          }),
        };
      });
      persist({ caderno: updated });
      // Sync viewArticle so the modal reflects the saved text immediately
      const updatedPage = updated.find(p => p.id === pageId);
      if (updatedPage) {
        const updatedBloco = updatedPage.blocos.find(b => b.id === blocoId);
        if (updatedBloco) setViewArticle(updatedBloco);
      }
      return updated;
    });
    setEditingExpId(null);
    setEditingExpText("");
  }, [editingExpId, editingExpText, persist, setCaderno]);

  const handleCancelEditExplicacao = useCallback(() => {
    setEditingExpId(null);
    setEditingExpText("");
  }, []);

  const activeExp = viewArticle
    ? (viewArticle.explicacoes[activeExpIdx] ?? viewArticle.explicacoes[0])
    : null;

  const openTituloEditor = useCallback(() => {
    if (!viewArticle) return;
    setEditingTituloText(viewArticle.titulo || "");
    setEditingTitulo(true);
  }, [viewArticle]);

  const openLeiEditor = useCallback(() => {
    if (!viewArticle) return;
    setEditingLeiText(viewArticle.lei || "");
    setEditingLei(true);
  }, [viewArticle]);

  const closeArticleModal = useCallback(() => {
    setViewArticle(null);
    setEditingExpId(null);
    setEditingExpText("");
    setEditingTitulo(false);
    setEditingTituloText("");
    setEditingLei(false);
    setEditingLeiText("");
  }, []);

  const handleDeleteActiveExplicacao = useCallback(() => {
    if (!activePage || !viewArticle || !activeExp) return;
    if (viewArticle.explicacoes.length <= 1) {
      handleDeleteBloco(activePage.id, viewArticle.id);
      return;
    }
    setActiveExpIdx(i => Math.max(0, Math.min(i, viewArticle.explicacoes.length - 2)));
    handleDeleteExplicacao(activePage.id, viewArticle.id, activeExp.id);
  }, [activeExp, activePage, handleDeleteBloco, handleDeleteExplicacao, viewArticle]);

  const handleGenerateActiveExpFlashcards = useCallback(() => {
    if (!onGenerateFlashcards || !activeExp || !activePage) return;
    onGenerateFlashcards([activeExp], activePage.materia, viewArticle?.categoria || "");
  }, [onGenerateFlashcards, activeExp, activePage, viewArticle]);

  const goArticle = (dir) => {
    const blocos = activePage?.blocos || [];
    const next = articleIdx + dir;
    if (next < 0 || next >= blocos.length) return;
    const bloco = blocos[next];
    setArticleIdx(next);
    setViewArticle(bloco);
    setConfirmDelete(null);
    setEditingBlocoMateria(null);
  };

  if (pages.length === 0) {
    return (
      <div style={{ textAlign: "center", padding: "3rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>
        <div style={{ fontSize: "2rem", marginBottom: "0.6rem" }}>📓</div>
        <div style={{ fontSize: "0.88rem", marginBottom: "0.4rem", color: C.textDim }}>Nenhum caderno ainda</div>
        <div style={{ fontSize: "0.72rem", lineHeight: 1.6 }}>
          Use a aba <strong>Estudar</strong> → Lei Seca para explicar artigos,<br/>
          depois clique em "📓 Salvar no Caderno" para adicionar aqui.
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* ── Notebook-style category tabs ── */}
      <div style={{ overflowX: "auto", scrollbarWidth: "none", marginBottom: 0 }}>
        <div style={{ display: "flex", gap: 0, alignItems: "flex-end", minWidth: "max-content", borderBottom: `2px solid ${C.gold}` }}>
          {pages.map((page, idx) => (
            editingMateria?.pageId === page.id ? (
              <input
                key={page.id}
                autoFocus
                value={editingMateria.value}
                onChange={(e) => setEditingMateria(prev => ({ ...prev, value: e.target.value }))}
                onBlur={() => handleRenameMateria(page.id, editingMateria.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleRenameMateria(page.id, editingMateria.value); if (e.key === "Escape") setEditingMateria(null); }}
                style={{
                  background: C.inputBg, border: `1.5px solid ${C.goldMid}`,
                  color: C.text, padding: "0.5rem 0.85rem", borderRadius: "6px 6px 0 0",
                  fontFamily: "'Inter', sans-serif", fontSize: "0.76rem", outline: "none",
                  minWidth: "100px", maxWidth: "200px",
                }}
              />
            ) : (
              <button
                key={page.id}
                onClick={() => goToPage(idx)}
                onDoubleClick={() => setEditingMateria({ pageId: page.id, value: page.materia })}
                title="Duplo clique para renomear"
                style={{
                  background: idx === activePageIdx ? C.gold : C.surface,
                  border: `1px solid ${idx === activePageIdx ? C.gold : C.border}`,
                  borderBottom: idx === activePageIdx ? `2px solid ${C.gold}` : `1px solid ${C.border}`,
                  color: idx === activePageIdx ? "#fff" : C.textDim,
                  padding: idx === activePageIdx ? "0.65rem 1.1rem 0.75rem" : "0.5rem 1rem 0.6rem",
                  borderRadius: "6px 6px 0 0",
                  cursor: "pointer",
                  fontFamily: "'Inter', sans-serif", fontSize: "0.76rem",
                  fontWeight: idx === activePageIdx ? 700 : 400,
                  whiteSpace: "nowrap", transition: "all 0.18s",
                  position: "relative", bottom: idx === activePageIdx ? "-2px" : "0",
                  marginRight: "2px",
                }}
              >
                📓 {page.materia}
              </button>
            )
          ))}
        </div>
      </div>

      {/* ── Horizontal-scroll page container (all matérias side by side) ── */}
      <div
        ref={pagesScrollRef}
        style={{ display: "flex", overflowX: "hidden", scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch", marginTop: "1rem" }}
      >
        {pages.map((page) => (
          <div key={page.id} style={{ flex: "0 0 100%", scrollSnapAlign: "start", boxSizing: "border-box" }}>
            
            {(() => {
              const groups = groupPageBlocos(page.blocos);
              const hasLawGroups = groups.some(g => g.isLawGroup);
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "1rem", paddingBottom: "0.4rem" }}>
                  {groups.map((group) => (
                    <div
                      key={group.id}
                      style={{
                        padding: "0.9rem",
                        background: C.surface,
                        border: `1px solid ${C.border}`,
                        borderRadius: "18px",
                        boxShadow: C.shadowCard,
                        borderLeft: group.isLawGroup ? `4px solid ${C.gold}` : `1px solid ${C.border}`,
                      }}
                    >
                      {group.label && (hasLawGroups || group.isLawGroup) && (
                        <div style={{ fontSize: "0.62rem", letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 700, color: C.textDim, fontFamily: "var(--font-ui)", marginBottom: "0.55rem" }}>
                          {group.label}
                        </div>
                      )}
                      <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                        {group.blocos.map((bloco) => (
                          <button
                            key={bloco.id}
                            onClick={() => { setViewArticle(bloco); setArticleIdx(activePage.blocos.indexOf(bloco)); setActiveExpIdx(0); }}
                            style={{
                              background: C.card, border: `1px solid ${C.border}`,
                              borderRadius: "10px", padding: "0.65rem 0.75rem",
                              cursor: "pointer", textAlign: "left",
                              display: "flex", alignItems: "center", justifyContent: "center",
                              transition: "all 0.2s",
                              boxShadow: C.shadowCard,
                              minWidth: "80px", maxWidth: "105px",
                              flex: "0 0 auto",
                            }}
                          >
                            <div style={{ fontSize: "0.94rem", fontWeight: 700, color: C.text, fontFamily: "'Lora', Georgia, serif", textAlign: "center", lineHeight: 1.2 }}>
                              {bloco.artigo}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        ))}
      </div>

      {/* ── Article full-page view (horizontal-scroll explanations) ── */}
      {viewArticle && (
        <div
            onClick={closeArticleModal}
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 800, padding: isMobile ? "0" : "1.5rem", animation: "backdropIn 0.2s ease" }}
          >
            {!isMobile && activePage && articleIdx > 0 && (
              <button
                onClick={(e) => { e.stopPropagation(); goArticle(-1); }}
                style={{
                  position: 'absolute', left: '12px', top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'rgba(255,255,255,0.15)',
                  backdropFilter: 'blur(6px)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: '#fff', borderRadius: '50%',
                  width: '40px', height: '40px',
                  cursor: 'pointer', fontSize: '18px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  opacity: 0.6, transition: 'opacity 0.15s',
                  zIndex: 10,
                }}
                onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                onMouseLeave={e => e.currentTarget.style.opacity = '0.6'}
              >‹</button>
            )}
            {!isMobile && activePage && articleIdx < (activePage?.blocos?.length || 0) - 1 && (
              <button
                onClick={(e) => { e.stopPropagation(); goArticle(1); }}
                style={{
                  position: 'absolute', right: '12px', top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'rgba(255,255,255,0.15)',
                  backdropFilter: 'blur(6px)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: '#fff', borderRadius: '50%',
                  width: '40px', height: '40px',
                  cursor: 'pointer', fontSize: '18px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  opacity: 0.6, transition: 'opacity 0.15s',
                  zIndex: 10,
                }}
                onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                onMouseLeave={e => e.currentTarget.style.opacity = '0.6'}
              >›</button>
            )}
            <div
              onClick={(e) => e.stopPropagation()}
              role="dialog" aria-modal="true"
              onTouchStart={(e) => { swipeStartX.current = e.touches[0].clientX }}
              onTouchEnd={(e) => {
                const diff = swipeStartX.current - e.changedTouches[0].clientX
                if (Math.abs(diff) > 50) goArticle(diff > 0 ? 1 : -1)
              }}
              style={{ background: C.bg, border: isMobile ? "none" : `1px solid ${C.border}`, borderRadius: isMobile ? 0 : "22px", boxShadow: "0 26px 64px rgba(0,0,0,0.26)", width: "100%", maxWidth: isMobile ? "100%" : "1100px", height: isMobile ? "100%" : "auto", maxHeight: isMobile ? "100%" : "92vh", display: "flex", flexDirection: "column", overflow: "hidden", animation: "modalIn 0.25s ease" }}
            >
            {/* Header */}
            <div style={{ padding: isMobile ? "0.9rem 1rem" : "1.1rem 2rem", borderBottom: `1px solid ${C.divider}`, background: C.surface, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexShrink: 0, borderRadius: isMobile ? 0 : "22px 22px 0 0" }}>
              <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: isMobile ? "flex-start" : "baseline", gap: "0.35rem", flexWrap: "wrap" }}>
                <div style={{ fontSize: isMobile ? "1rem" : "1.2rem", color: C.text, fontFamily: "'Lora', Georgia, serif", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flexShrink: 0, lineHeight: 1.3 }}>
                  {viewArticle.artigo}
                </div>
                <span style={{ color: C.textFaint, fontSize: "0.95em", lineHeight: 1.3, flexShrink: 0 }}>-</span>
                {editingTitulo ? (
                  <input
                    autoFocus
                    value={editingTituloText}
                    onChange={(e) => setEditingTituloText(e.target.value)}
                    onBlur={() => handleSaveTitulo(activePage.id, viewArticle.id, editingTituloText.trim())}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveTitulo(activePage.id, viewArticle.id, editingTituloText.trim());
                      if (e.key === "Escape") { setEditingTitulo(false); setEditingTituloText(viewArticle.titulo || ""); }
                    }}
                    placeholder="Sem título"
                    style={{ minWidth: isMobile ? "180px" : "240px", maxWidth: "420px", background: C.inputBg, border: `1px solid ${C.goldMid}`, color: C.text, padding: "0.38rem 0.55rem", fontSize: "0.8rem", fontFamily: "'Inter', sans-serif", borderRadius: "10px", outline: "none", flex: "1 1 220px" }}
                  />
                ) : (
                  <button
                    onClick={openTituloEditor}
                    style={{ background: "none", border: "none", padding: 0, color: viewArticle.titulo?.trim() ? C.textDim : C.textFaint, fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", cursor: "text", textAlign: "left", opacity: viewArticle.titulo?.trim() ? 1 : 0.72, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, maxWidth: isMobile ? "100%" : "420px" }}
                    title="Editar título"
                  >
                    {viewArticle.titulo?.trim() || "Sem título"}
                  </button>
                )}
                {viewArticle.lei && <div style={{ width: "100%", marginTop: "0.05rem" }}>
                  {editingLei ? (
                    <input
                      autoFocus
                      value={editingLeiText}
                      onChange={(e) => setEditingLeiText(e.target.value)}
                      onBlur={() => handleSaveLei(activePage.id, viewArticle.id, editingLeiText.trim())}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveLei(activePage.id, viewArticle.id, editingLeiText.trim());
                        if (e.key === "Escape") { setEditingLei(false); setEditingLeiText(viewArticle.lei || ""); }
                      }}
                      placeholder="Nome da legislação"
                      style={{ width: "100%", maxWidth: isMobile ? "100%" : "500px", background: C.inputBg, border: `1px solid ${C.goldMid}`, color: C.text, padding: "0.25rem 0.5rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", fontWeight: 700, borderRadius: "8px", outline: "none" }}
                    />
                  ) : (
                    <button
                      onClick={openLeiEditor}
                      style={{ background: "none", border: "none", padding: 0, color: C.text, fontSize: "0.75rem", fontFamily: "'Inter', sans-serif", fontWeight: 700, cursor: "text", textAlign: "left" }}
                      title="Editar legislação"
                    >
                      {viewArticle.lei}
                    </button>
                  )}
                </div>}
              </div>
              <div style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexShrink: 0 }}>
                  <button onClick={() => setEditingBlocoMateria({ pageId: activePage.id, blocoId: viewArticle.id, targetPageMateria: activePage.materia, targetCategoria: viewArticle.categoria || "" })} title="Mover artigo" style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.4rem", cursor: "pointer", borderRadius: "8px", lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                    <Icons.Tag color={C.textDim} size={14} />
                  </button>
                  <button onClick={() => setConfirmDelete(viewArticle.id)} title="Excluir artigo" style={{ background: "none", border: `1px solid rgba(200,80,80,0.3)`, color: C.red, padding: "0.4rem", cursor: "pointer", borderRadius: "8px", lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                    <Icons.Trash color={C.red} size={14} />
                  </button>
                  <button onClick={closeArticleModal} style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.textFaint, padding: "0.4rem", cursor: "pointer", borderRadius: "8px", display: "inline-flex", alignItems: "center", justifyContent: "center" }} title="Fechar modal">
                    <span style={{ fontSize: "18px", lineHeight: 1 }}>✕</span>
                  </button>
              </div>
            </div>

            {/* Move bloco to different disciplina/categoria */}
            {editingBlocoMateria?.blocoId === viewArticle.id && (
              <div style={{ padding: "0.8rem 1.5rem", background: C.surface, borderBottom: `1px solid ${C.border}`, display: "grid", gridTemplateColumns: isMobile ? "1fr" : "auto minmax(180px,1fr) auto minmax(180px,1fr) auto auto", alignItems: "center", gap: "0.5rem" }}>
                <span style={{ fontSize: "0.68rem", color: C.textDim, fontFamily: "'Inter', sans-serif", whiteSpace: "nowrap" }}>Disciplina:</span>
                <select
                  className="custom-select"
                  autoFocus
                  value={editingBlocoMateria.targetPageMateria}
                  onChange={(e) => setEditingBlocoMateria(prev => ({ ...prev, targetPageMateria: e.target.value }))}
                  style={{ minWidth: "120px", height: "34px", padding: "0.3rem 2rem 0.3rem 0.5rem", fontSize: "0.72rem", background: C.inputBg, borderColor: C.goldMid, color: editingBlocoMateria.targetPageMateria ? C.text : C.textFaint }}
                >
                  <option value="">Selecione</option>
                  {allMaterias.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
                <span style={{ fontSize: "0.68rem", color: C.textDim, fontFamily: "'Inter', sans-serif", whiteSpace: "nowrap" }}>Categoria:</span>
                <input
                  value={editingBlocoMateria.targetCategoria}
                  onChange={(e) => setEditingBlocoMateria(prev => ({ ...prev, targetCategoria: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === "Enter") handleMoveBlocoToMateria(editingBlocoMateria.pageId, editingBlocoMateria.blocoId, editingBlocoMateria.targetPageMateria, editingBlocoMateria.targetCategoria); if (e.key === "Escape") setEditingBlocoMateria(null); }}
                  placeholder="Opcional"
                  list="caderno-move-sub-list"
                  style={{ minWidth: "120px", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.35rem 0.6rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "8px" }}
                />
                <datalist id="caderno-move-sub-list">
                  {(allSubcatMap[editingBlocoMateria.targetPageMateria] || []).map(s => <option key={s} value={s} />)}
                </datalist>
                <button onClick={() => handleMoveBlocoToMateria(editingBlocoMateria.pageId, editingBlocoMateria.blocoId, editingBlocoMateria.targetPageMateria, editingBlocoMateria.targetCategoria)} style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.35rem 0.75rem", fontSize: "0.68rem", cursor: "pointer", borderRadius: "8px", fontFamily: "'Inter', sans-serif", fontWeight: 600 }}>Confirmar</button>
                <button onClick={() => setEditingBlocoMateria(null)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.35rem 0.6rem", fontSize: "0.68rem", cursor: "pointer", borderRadius: "8px", fontFamily: "'Inter', sans-serif" }}>Cancelar</button>
              </div>
            )}

            {/* Confirm delete */}
            {confirmDelete === viewArticle.id && (
              <div style={{ padding: "0.8rem 1.5rem", background: C.red + "14", borderBottom: `1px solid ${C.red}30`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                <span style={{ fontSize: "0.72rem", color: C.red, fontFamily: "'Inter', sans-serif" }}>Excluir este artigo e todas as explicações?</span>
                <div style={{ display: "flex", gap: "0.3rem" }}>
                  <button onClick={() => handleDeleteBloco(activePage.id, viewArticle.id)} style={{ background: C.red, color: "#fff", border: "none", padding: "0.35rem 0.75rem", fontSize: "0.68rem", cursor: "pointer", borderRadius: "8px", fontFamily: "'Inter', sans-serif", fontWeight: 600 }}>Sim</button>
                  <button onClick={() => setConfirmDelete(null)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.35rem 0.75rem", fontSize: "0.68rem", cursor: "pointer", borderRadius: "8px", fontFamily: "'Inter', sans-serif" }}>Não</button>
                </div>
              </div>
            )}

            {/* Generate status toast */}
            {genStatus && (
              <div style={{ padding: "0.55rem 1.5rem", background: genStatus.type === "ok" ? C.green + "18" : C.red + "14", borderBottom: `1px solid ${genStatus.type === "ok" ? C.green : C.red}30`, fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", color: genStatus.type === "ok" ? C.green : C.red, fontWeight: 600 }}>
                {genStatus.type === "ok" ? `✅ ${genStatus.count} card${genStatus.count > 1 ? "s" : ""} adicionado${genStatus.count > 1 ? "s" : ""} com sucesso` : `❌ ${genStatus.msg}`}
              </div>
            )}

            {activeExp && (
              <div style={{ padding: isMobile ? "0.45rem 1rem" : "0.45rem 1.5rem", borderBottom: `1px solid ${C.divider}`, background: C.surface, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.6rem", flexShrink: 0 }}>
                <button
                  disabled={activeExpIdx === 0}
                  onClick={() => setActiveExpIdx(i => i - 1)}
                  style={{ background: "transparent", border: `1px solid ${C.border}`, padding: "0.24rem 0.45rem", borderRadius: "7px", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: C.textDim, cursor: activeExpIdx === 0 ? "not-allowed" : "pointer", opacity: activeExpIdx === 0 ? 0.35 : 1 }}
                >← Anterior</button>
                <div style={{ minWidth: "98px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem", textAlign: "center", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: C.textFaint, fontWeight: 600 }}>
                  <span>{activeExpIdx + 1} de {viewArticle.explicacoes.length}</span>
                  {editingExpId === activeExp.id ? (
                    <>
                      <button onClick={() => handleSaveExplicacao(activePage.id, viewArticle.id, activeExp.id)} style={{ background: "none", border: `1px solid ${C.goldMid}`, color: C.goldMid, padding: "0.2rem 0.45rem", borderRadius: "999px", fontSize: "0.66rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", fontWeight: 600 }}>Salvar</button>
                      <button onClick={handleCancelEditExplicacao} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.2rem 0.45rem", borderRadius: "999px", fontSize: "0.66rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", fontWeight: 600 }}>Cancelar</button>
                    </>
                  ) : (
                    <button onClick={() => handleStartEditExplicacao(activeExp.id, activeExp.explicacao)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.2rem 0.45rem", borderRadius: "999px", fontSize: "0.66rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.3rem" }} title="Editar esta explicação"><Icons.Edit color={C.textDim} size={13} />Editar</button>
                  )}
                </div>
                <button
                  disabled={activeExpIdx === viewArticle.explicacoes.length - 1}
                  onClick={() => setActiveExpIdx(i => i + 1)}
                  style={{ background: "transparent", border: `1px solid ${C.border}`, padding: "0.24rem 0.45rem", borderRadius: "7px", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: C.textDim, cursor: activeExpIdx === viewArticle.explicacoes.length - 1 ? "not-allowed" : "pointer", opacity: activeExpIdx === viewArticle.explicacoes.length - 1 ? 0.35 : 1 }}
                >Próxima →</button>
              </div>
            )}

            {/* Single explanation content */}
            {activeExp && (
              <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? "1rem" : "1.5rem 2rem", boxSizing: "border-box" }}>
                <div className="section-eyebrow" style={{ marginBottom: "0.65rem" }}>📖 Explicação</div>

                {/* Dispositivo */}
                <div style={{ padding: "0.8rem 1rem", background: C.surface, borderRadius: "10px", borderLeft: `3px solid ${C.goldMid}`, marginBottom: "1.4rem", fontSize: "0.88rem", lineHeight: 1.7, color: C.textMid, fontFamily: "var(--font-body)", fontStyle: "italic" }}
                  dangerouslySetInnerHTML={{ __html: safeHtml(activeExp.dispositivo) }}
                />

                {/* Explicação */}
                {activeExp.explicacao && (
                  <div style={{ marginBottom: "1.2rem" }}>
                    {editingExpId === activeExp.id ? (
                      <textarea
                        value={editingExpText}
                        onChange={(e) => setEditingExpText(e.target.value)}
                        style={{ width: "100%", minHeight: "220px", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "1rem", fontSize: "0.9rem", fontFamily: "'Lora', Georgia, serif", lineHeight: 1.75, resize: "none", outline: "none", boxSizing: "border-box", borderRadius: "12px" }}
                      />
                    ) : (
                      <div style={{ fontSize: "0.88rem", lineHeight: 1.85, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(activeExp.explicacao) }} />
                    )}
                  </div>
                )}

                {/* Exemplos */}
                {activeExp.exemplos && (Array.isArray(activeExp.exemplos) ? activeExp.exemplos.length > 0 : activeExp.exemplos) && (
                  <div style={{ marginBottom: "1.2rem" }}>
                    <div className="section-eyebrow" style={{ marginBottom: "0.4rem" }}>🎭 Exemplos</div>
                    {Array.isArray(activeExp.exemplos) ? activeExp.exemplos.map((ex, j) => (
                      <div key={j} className="exemplo-block">
                        <span className="exemplo-label">Exemplo {j + 1}</span>
                        <div style={{ fontSize: "0.88rem", lineHeight: 1.85, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(ex) }} />
                      </div>
                    )) : (
                      <div style={{ fontSize: "0.88rem", lineHeight: 1.85, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(String(activeExp.exemplos)) }} />
                    )}
                  </div>
                )}

                {/* Jurisprudências */}
                {activeExp.jurisprudencia && (
                  <div style={{ marginBottom: "1.2rem" }}>
                    <div className="section-eyebrow" style={{ marginBottom: "0.4rem" }}>⚖️ Jurisprudências</div>
                    <div style={{ fontSize: "0.88rem", lineHeight: 1.85, color: C.text }} dangerouslySetInnerHTML={{ __html: safeHtml(activeExp.jurisprudencia) }} />
                  </div>
                )}

                {/* Fundamentação */}
                {activeExp.fundamentacao && (
                  <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "var(--font-ui)", marginTop: "0.7rem", paddingTop: "0.5rem", borderTop: `1px solid ${C.divider}` }}
                    dangerouslySetInnerHTML={{ __html: safeHtml(activeExp.fundamentacao) }}
                  />
                )}

                {/* Saved at moved to tooltip/metadata */}

                <div
                  style={{ marginTop: "1.4rem", paddingTop: "1rem", borderTop: `1px solid ${C.divider}`, display: "flex", justifyContent: "center", gap: "0.4rem", flexWrap: "wrap" }}
                  title={activeExp && activeExp.savedAt ? `Salvo em ${new Date(activeExp.savedAt).toLocaleDateString("pt-BR")} às ${new Date(activeExp.savedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : undefined}
                  data-saved-at={activeExp && activeExp.savedAt ? activeExp.savedAt : undefined}
                >
                  <button
                    onClick={handleGenerateActiveExpFlashcards}
                    disabled={genLoading || !activeExp}
                    style={{ background: "none", border: `1px solid ${(genLoading || !activeExp) ? C.border : C.gold}80`, color: (genLoading || !activeExp) ? C.textFaint : C.gold, padding: "0.34rem 0.62rem", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem", cursor: (genLoading || !activeExp) ? "not-allowed" : "pointer", borderRadius: "8px", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", fontWeight: 600, opacity: (genLoading || !activeExp) ? 0.5 : 1 }}>
                    <span style={{ fontSize: "12px" }}>{genLoading ? "⏳" : "⚡"}</span>
                    Gerar Flashcards
                  </button>
                  <button
                    onClick={handleDeleteActiveExplicacao}
                    style={{ background: "none", border: `1px solid rgba(200,80,80,0.25)`, color: C.red, padding: "0.34rem 0.62rem", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem", cursor: "pointer", borderRadius: "8px", fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", fontWeight: 600 }}
                  >
                    <Icons.Trash color={C.red} size={14} /> Excluir essa explicação
                  </button>
                </div>
              </div>
            )}

            
          </div>
        </div>
      )}
    </div>
  );
});

export default CadernoView;
