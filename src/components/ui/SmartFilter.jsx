// src/components/ui/SmartFilter.jsx
import { useState, useEffect, useCallback, useMemo, memo, useRef } from "react";
import { FILTER_OPTIONS } from "../../utils/appCore";
import Icons from "../Icons.jsx";

const SmartFilter = memo(({ materias, subcatMap, filterMateria, setFilterMateria, filterSub, setFilterSub, filterPerf, setFilterPerf, C, isMobile, dropdownAlign, compact }) => {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const hasFilter = filterMateria !== "Todas" || filterPerf !== "todas" || filterSub !== "Todas";
  const label = filterMateria !== "Todas" ? filterMateria : filterPerf !== "todas" ? FILTER_OPTIONS.find((f) => f.key === filterPerf)?.label : "Filtrar";
  const sortedMaterias = useMemo(() => [...materias].sort((a, b) => a.localeCompare(b, "pt")), [materias]);

  // Estilo de botão de menu — memoizado por C
  const menuBtnSt = useMemo(() => ({
    display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%",
    padding: "0.65rem 1rem", background: "transparent", border: "none", color: C.textDim,
    fontSize: "0.82rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderBottom: `1px solid ${C.divider}`,
    transition: "background 0.1s",
  }), [C]);

  const clearFilter = useCallback((e) => {
    e.stopPropagation();
    setFilterMateria("Todas"); setFilterPerf("todas"); setFilterSub("Todas"); setOpen(false);
  }, [setFilterMateria, setFilterPerf, setFilterSub]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      {compact ? (
        <button onClick={() => { setOpen((o) => !o); setMode(null); }} aria-haspopup="true" aria-expanded={open}
          style={{ display: "flex", alignItems: "center", gap: "0.3rem", background: "transparent", border: "none", color: hasFilter ? C.gold : C.textDim, padding: "0", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
          <Icons.Filter color={hasFilter ? C.gold : C.textFaint} size={11} />
          <span>Filtrar</span>
          <span style={{ fontSize: "0.6rem", opacity: 0.6 }}>{open ? "▲" : "▼"}</span>
          {hasFilter && (
            <span onClick={clearFilter} role="button" aria-label="Limpar filtro" style={{ marginLeft: "0.15rem", fontSize: "0.65rem", opacity: 0.6, cursor: "pointer" }}>✕</span>
          )}
        </button>
      ) : (
        <button onClick={() => { setOpen((o) => !o); setMode(null); }} aria-haspopup="true" aria-expanded={open}
          style={{ display: "flex", alignItems: "center", gap: "0.4rem", background: hasFilter ? C.gold : C.card, border: `1px solid ${hasFilter ? C.gold : C.border}`, color: hasFilter ? "#fff" : C.textDim, padding: "0.5rem 0.9rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, cursor: "pointer", borderRadius: "999px", whiteSpace: "nowrap", transition: "all 0.15s" }}>
          <Icons.Filter color={hasFilter ? "#fff" : C.textDim} size={12} />
          <span style={{ maxWidth: "120px", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
          {hasFilter && (
            <span onClick={clearFilter} role="button" aria-label="Limpar filtro" style={{ marginLeft: "0.2rem", opacity: 0.8, fontSize: "0.8rem", cursor: "pointer" }}>✕</span>
          )}
        </button>
      )}
      {open && (
        isMobile ? (
          <>
            <div
              className="bottom-sheet-backdrop"
              onClick={() => { setOpen(false); setMode(null); }}
              aria-hidden="true"
            />
            <div
              className="bottom-sheet-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Filtrar Flashcards"
              style={{ background: C.card, borderColor: C.border }}
            >
              <div style={{ width: "40px", height: "4px", borderRadius: "2px", background: C.border, margin: "0 auto 1.25rem", opacity: 0.8 }} />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", paddingBottom: "0.6rem", borderBottom: `1px solid ${C.divider}` }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <Icons.Filter color={C.goldMid} size={16} />
                  <span style={{ fontSize: "1rem", fontWeight: 600, color: C.text, fontFamily: "'Inter', sans-serif" }}>
                    {mode === "materia" ? "Escolher Disciplina" : mode === "subcat" ? `Categorias de ${filterMateria}` : mode === "desempenho" ? "Filtrar por Desempenho" : "Filtrar Flashcards"}
                  </span>
                </div>
                <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
                  {hasFilter && (
                    <button
                      onClick={clearFilter}
                      style={{ background: "none", border: "none", color: C.red, fontSize: "0.78rem", cursor: "pointer", fontWeight: 600, padding: "4px 8px" }}
                    >
                      Limpar
                    </button>
                  )}
                  <button
                    onClick={() => { setOpen(false); setMode(null); }}
                    style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: "50%", width: "32px", height: "32px", display: "flex", alignItems: "center", justifyContent: "center", color: C.textDim, fontSize: "0.85rem", cursor: "pointer" }}
                    aria-label="Fechar filtros"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {!mode ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  <button
                    onClick={() => setMode("materia")}
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "space-between",
                      minHeight: "48px", padding: "0.75rem 1rem", background: C.surface,
                      border: `1px solid ${C.border}`, borderRadius: "12px", color: C.text,
                      fontSize: "0.88rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, cursor: "pointer"
                    }}
                  >
                    <span>Disciplina</span>
                    <span style={{ color: filterMateria !== "Todas" ? C.goldMid : C.textDim, fontSize: "0.8rem", fontWeight: 600 }}>
                      {filterMateria !== "Todas" ? filterMateria : "Todas ›"}
                    </span>
                  </button>

                  <button
                    onClick={() => setMode("desempenho")}
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "space-between",
                      minHeight: "48px", padding: "0.75rem 1rem", background: C.surface,
                      border: `1px solid ${C.border}`, borderRadius: "12px", color: C.text,
                      fontSize: "0.88rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, cursor: "pointer"
                    }}
                  >
                    <span>Desempenho</span>
                    <span style={{ color: filterPerf !== "todas" ? C.goldMid : C.textDim, fontSize: "0.8rem", fontWeight: 600 }}>
                      {filterPerf !== "todas" ? (FILTER_OPTIONS.find(f => f.key === filterPerf)?.label || filterPerf) : "Todos ›"}
                    </span>
                  </button>

                  <button
                    onClick={() => { setOpen(false); setMode(null); }}
                    style={{
                      marginTop: "1rem", minHeight: "44px", background: C.goldMid, color: "#fff",
                      border: "none", borderRadius: "12px", fontWeight: 600, fontSize: "0.86rem",
                      fontFamily: "'Inter', sans-serif", cursor: "pointer"
                    }}
                  >
                    Aplicar Filtros
                  </button>
                </div>
              ) : mode === "materia" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                  <button
                    onClick={() => setMode(null)}
                    style={{ background: "none", border: "none", color: C.goldMid, textAlign: "left", padding: "0.4rem 0", fontSize: "0.8rem", fontWeight: 600, cursor: "pointer", marginBottom: "0.5rem" }}
                  >
                    ← Voltar às opções
                  </button>
                  {["Todas", ...sortedMaterias].map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        setFilterMateria(m);
                        setFilterSub("Todas");
                        const hasSub = (subcatMap[m] || []).length > 0;
                        setMode(hasSub && m !== "Todas" ? "subcat" : null);
                        if (m === "Todas") { setOpen(false); }
                      }}
                      style={{
                        minHeight: "44px", textAlign: "left", padding: "0.75rem 1rem",
                        background: filterMateria === m ? `${C.goldMid}18` : "transparent",
                        color: filterMateria === m ? C.goldMid : C.text,
                        border: filterMateria === m ? `1px solid ${C.goldMid}` : `1px solid ${C.border}`,
                        borderRadius: "10px", fontSize: "0.84rem", fontWeight: filterMateria === m ? 600 : 400,
                        fontFamily: "'Inter', sans-serif", cursor: "pointer"
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              ) : mode === "subcat" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                  <button
                    onClick={() => setMode("materia")}
                    style={{ background: "none", border: "none", color: C.goldMid, textAlign: "left", padding: "0.4rem 0", fontSize: "0.8rem", fontWeight: 600, cursor: "pointer", marginBottom: "0.5rem" }}
                  >
                    ← Voltar para Disciplinas
                  </button>
                  {["Todas", ...(subcatMap[filterMateria] || [])].map((s) => (
                    <button
                      key={s}
                      onClick={() => { setFilterSub(s); setOpen(false); setMode(null); }}
                      style={{
                        minHeight: "44px", textAlign: "left", padding: "0.75rem 1rem",
                        background: filterSub === s ? `${C.goldMid}18` : "transparent",
                        color: filterSub === s ? C.goldMid : C.text,
                        border: filterSub === s ? `1px solid ${C.goldMid}` : `1px solid ${C.border}`,
                        borderRadius: "10px", fontSize: "0.84rem", fontWeight: filterSub === s ? 600 : 400,
                        fontFamily: "'Inter', sans-serif", cursor: "pointer"
                      }}
                    >
                      {s === "Todas" ? "Todas as categorias" : s}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                  <button
                    onClick={() => setMode(null)}
                    style={{ background: "none", border: "none", color: C.goldMid, textAlign: "left", padding: "0.4rem 0", fontSize: "0.8rem", fontWeight: 600, cursor: "pointer", marginBottom: "0.5rem" }}
                  >
                    ← Voltar às opções
                  </button>
                  {[{ key: "todas", label: "Todos os status" }, ...FILTER_OPTIONS].map((opt) => (
                    <button
                      key={opt.key}
                      onClick={() => { setFilterPerf(opt.key); setOpen(false); setMode(null); }}
                      style={{
                        minHeight: "44px", textAlign: "left", padding: "0.75rem 1rem",
                        background: filterPerf === opt.key ? `${C.goldMid}18` : "transparent",
                        color: filterPerf === opt.key ? C.goldMid : C.text,
                        border: filterPerf === opt.key ? `1px solid ${C.goldMid}` : `1px solid ${C.border}`,
                        borderRadius: "10px", fontSize: "0.84rem", fontWeight: filterPerf === opt.key ? 600 : 400,
                        fontFamily: "'Inter', sans-serif", cursor: "pointer"
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div role="menu" style={{ position: "absolute", top: "calc(100% + 6px)", ...(dropdownAlign === "left" ? { left: 0 } : { right: 0 }), background: C.card, border: `1px solid ${C.border}`, borderRadius: "16px", boxShadow: "0 14px 44px rgba(0,0,0,0.16)", zIndex: 300, minWidth: "220px", maxWidth: "90vw", overflow: "hidden" }}>
            {!mode ? (
              <>
                <div style={{ padding: "0.5rem 0.9rem", fontSize: "0.62rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: 500, borderBottom: `1px solid ${C.divider}` }}>Filtrar por</div>
                {[{ key: "materia", label: "Disciplina" }, { key: "desempenho", label: "Desempenho" }].map((opt) => (
                  <button key={opt.key} role="menuitem" onClick={() => setMode(opt.key)} style={menuBtnSt}>{opt.label}<span style={{ color: C.textFaint }}>›</span></button>
                ))}
              </>
            ) : mode === "materia" ? (
              <>
                <button onClick={() => setMode(null)} style={{ ...menuBtnSt, justifyContent: "flex-start", gap: "0.3rem", fontSize: "0.65rem", color: C.textFaint }}>‹ Disciplina</button>
                {["Todas", ...sortedMaterias].map((m) => (
                  <button key={m} role="menuitemradio" aria-checked={filterMateria === m}
                    onClick={() => { setFilterMateria(m); setFilterSub("Todas"); const hasSub = (subcatMap[m] || []).length > 0; setMode(hasSub && m !== "Todas" ? "subcat" : null); if (m === "Todas") setOpen(false); }}
                    style={{ display: "block", width: "100%", textAlign: "left", padding: "0.52rem 0.9rem", background: filterMateria === m ? C.gold : "transparent", color: filterMateria === m ? "#fff" : C.textDim, border: "none", cursor: "pointer", fontSize: "0.75rem", fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}` }}>
                    {m}
                  </button>
                ))}
              </>
            ) : mode === "subcat" ? (
              <>
                <button onClick={() => setMode("materia")} style={{ ...menuBtnSt, justifyContent: "flex-start", gap: "0.3rem", fontSize: "0.65rem", color: C.textFaint }}>‹ Categoria de {filterMateria}</button>
                {["Todas", ...(subcatMap[filterMateria] || [])].map((s) => (
                  <button key={s} role="menuitemradio" aria-checked={filterSub === s}
                    onClick={() => { setFilterSub(s); setOpen(false); setMode(null); }}
                    style={{ display: "block", width: "100%", textAlign: "left", padding: "0.52rem 0.9rem", background: filterSub === s ? C.goldMid : "transparent", color: filterSub === s ? "#fff" : C.textDim, border: "none", cursor: "pointer", fontSize: "0.75rem", fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}` }}>
                    {s === "Todas" ? "Todas as categorias" : s}
                  </button>
                ))}
              </>
            ) : (
              <>
                <button onClick={() => setMode(null)} style={{ ...menuBtnSt, justifyContent: "flex-start", gap: "0.3rem", fontSize: "0.65rem", color: C.textFaint }}>‹ Desempenho</button>
                {[{ key: "todas", label: "Todos" }, ...FILTER_OPTIONS].map((opt) => (
                  <button key={opt.key} role="menuitemradio" aria-checked={filterPerf === opt.key}
                    onClick={() => { setFilterPerf(opt.key); setOpen(false); setMode(null); }}
                    style={{ display: "block", width: "100%", textAlign: "left", padding: "0.52rem 0.9rem", background: filterPerf === opt.key ? C.gold : "transparent", color: filterPerf === opt.key ? "#fff" : C.textDim, border: "none", cursor: "pointer", fontSize: "0.75rem", fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}` }}>
                    {opt.label}
                  </button>
                ))}
              </>
            )}
          </div>
        )
      )}
    </div>
  );
});

export default SmartFilter;