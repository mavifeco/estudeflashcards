import { memo, useState } from "react";
import SmartFilter from "../ui/SmartFilter.jsx";
import Icons from "../Icons.jsx";
import { todayLocal, FILTER_OPTIONS, buildQueue } from "../../utils/appCore.js";

const StudyTab = memo(({
  studyPool,
  studyDue,
  studyFilter,
  setStudyFilter,
  studyMateria,
  setStudyMateria,
  derivedMaterias,
  studySub,
  setStudySub,
  derivedSubcatMap,
  C,
  isMobile,
  setFocusQueue,
  flaggedCnt,
  totalCardsCount,
  onLoadStarterDeck,
  onGoToCards,
}) => {
  const [studyPerf, setStudyPerf] = useState("todas");
  const [studyCount, setStudyCount] = useState(20);

  const QTDS = [
    { label: "10",    value: 10 },
    { label: "20",    value: 20 },
    { label: "50",    value: 50 },
    { label: "Todos", value: "all" },
  ];

  const MODES = [
    { key: "due",     label: "A Revisar",   count: studyDue,        badge: "Pendentes",    badgeBg: "rgba(26, 111, 212, 0.12)", badgeColor: "#1A6FD4", badgeBorder: "rgba(26, 111, 212, 0.28)" },
    { key: "flagged", label: "Sinalizados", count: flaggedCnt,      badge: "Para revisar", badgeBg: `${C.gold}18`,               badgeColor: C.gold,    badgeBorder: `${C.gold}35` },
    { key: "all",     label: "Todos",       count: studyPool.length, badge: "Completo",    badgeBg: C.bg,                        badgeColor: C.textDim, badgeBorder: C.border },
  ];

  const isAccountEmpty = typeof totalCardsCount === "number"
    ? totalCardsCount === 0
    : (studyPool.length === 0 && studyMateria === "Todas" && studyPerf === "todas");

  const isEmpty =
    isAccountEmpty ||
    (studyFilter === "due"     && studyDue === 0) ||
    (studyFilter === "flagged" && flaggedCnt === 0) ||
    (studyFilter === "all"     && studyPool.length === 0);

  const filterText = [
    studyMateria !== "Todas" ? (studySub !== "Todas" ? studySub : studyMateria) : null,
    studyPerf !== "todas" ? FILTER_OPTIONS.find(f => f.key === studyPerf)?.label : null,
  ].filter(Boolean).join(" · ");

  const iniciar = () => {
    let pool = [...studyPool];
    if (studyFilter === "due")     pool = pool.filter(c => !c.nextReview || c.nextReview <= todayLocal());
    if (studyFilter === "flagged") pool = pool.filter(c => c.flagged);
    if (pool.length === 0) return;
    const q = buildQueue(pool);
    const toStart = studyCount === "all" ? q : q.slice(0, studyCount);
    setFocusQueue(toStart);
  };

  if (isAccountEmpty) {
    return (
      <div
        className="ss-card"
        style={{
          padding: isMobile ? "2rem 1.25rem" : "3rem 2rem",
          background: C.surface,
          border: `1px solid ${C.border}`,
          borderRadius: "18px",
          boxShadow: C.shadowCard,
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "1rem",
        }}
      >
        <div style={{
          width: "60px",
          height: "60px",
          borderRadius: "50%",
          background: `${C.goldMid}14`,
          border: `1px solid ${C.goldMid}35`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}>
          <Icons.BookOpen size={28} color={C.goldMid} />
        </div>
        <div>
          <h2 style={{ margin: "0 0 0.45rem", fontSize: "1.18rem", fontWeight: 600, color: C.text, fontFamily: "'Lora', Georgia, serif" }}>
            Sua fila de estudos ainda está vazia
          </h2>
          <p style={{ margin: "0 auto", maxWidth: "460px", fontSize: "0.86rem", color: C.textDim, lineHeight: 1.6, fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)" }}>
            Carregue o baralho inicial gratuito (10 cards curados de Constitucional, Administrativo, Penal, Português e RLM) ou gere seus próprios cards com IA.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center", marginTop: "0.25rem" }}>
          {typeof onLoadStarterDeck === "function" && (
            <button
              type="button"
              onClick={onLoadStarterDeck}
              className="btn-press"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                minHeight: "44px",
                padding: "0.7rem 1.35rem",
                background: `linear-gradient(180deg, ${C.goldLight} 0%, ${C.gold} 100%)`,
                color: "#fff",
                border: `1px solid ${C.goldMid}`,
                borderRadius: "12px",
                fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: "pointer",
                boxShadow: `inset 0 1px 0 rgba(255,255,255,0.28), 0 3px 12px ${C.gold}30`,
              }}
            >
              <Icons.Sparkles size={16} color="#fff" />
              <span>Carregar Baralho Inicial (10 cards)</span>
            </button>
          )}
          {typeof onGoToCards === "function" && (
            <button
              type="button"
              onClick={onGoToCards}
              className="btn-press"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                minHeight: "44px",
                padding: "0.7rem 1.25rem",
                background: "transparent",
                color: C.text,
                border: `1px solid ${C.border}`,
                borderRadius: "12px",
                fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <Icons.Plus size={15} color={C.textDim} />
              <span>Criar ou gerar cards</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      {/* ── Painel Principal de Estudo (StageShow Bento Craft) ── */}
      <div
        className="ss-card"
        style={{
          padding: isMobile ? "1rem" : "1.5rem",
          background: C.surface,
          border: `1px solid ${C.border}`,
          borderRadius: "18px",
          boxShadow: C.shadowCard,
        }}
      >
        {/* Header com Eyebrow e Filtro Ativo */}
        <div style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.5rem",
          marginBottom: "1rem",
          paddingBottom: "0.75rem",
          borderBottom: `1px solid ${C.divider}`,
        }}>
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
            fontSize: "0.68rem",
            letterSpacing: "0.12em",
            color: C.gold,
            textTransform: "uppercase",
            fontWeight: 700,
          }}>
            <span style={{
              display: "inline-block",
              width: "7px",
              height: "7px",
              borderRadius: "50%",
              background: C.gold,
              boxShadow: `0 0 0 3px ${C.gold}25`,
              flexShrink: 0,
            }} />
            Sessão de Estudos
          </div>

          {filterText && (
            <div style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              padding: "2px 8px",
              borderRadius: "999px",
              background: `${C.gold}14`,
              border: `1px solid ${C.gold}30`,
              fontSize: "0.65rem",
              color: C.gold,
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              fontWeight: 600,
              maxWidth: "100%",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}>
              <span>🎯</span>
              <span>{filterText}</span>
            </div>
          )}
        </div>

        {/* Barra de Filtro Inteligente com Ground Silencioso */}
        <div style={{
          marginBottom: "1.25rem",
          padding: isMobile ? "0.65rem 0.75rem" : "0.75rem 1rem",
          background: C.bg,
          border: `1px solid ${C.border}`,
          borderRadius: "14px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.5rem",
        }}>
          <div style={{ flex: 1, minWidth: isMobile ? "100%" : "260px" }}>
            <SmartFilter
              materias={derivedMaterias}
              subcatMap={derivedSubcatMap}
              filterMateria={studyMateria}
              setFilterMateria={setStudyMateria}
              filterSub={studySub}
              setFilterSub={setStudySub}
              filterPerf={studyPerf}
              setFilterPerf={setStudyPerf}
              C={C}
              isMobile={isMobile}
              dropdownAlign="left"
              compact
            />
          </div>
          <div style={{
            fontSize: "0.68rem",
            color: C.textDim,
            fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
            fontWeight: 500,
          }}>
            Fila: <strong style={{ color: C.text, fontWeight: 600 }}>{studyPool.length}</strong> cards disponíveis
          </div>
        </div>

        {/* Bento Grid dos Modos de Estudo */}
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: isMobile ? "0.5rem" : "0.85rem",
          marginBottom: "1.25rem",
        }}>
          {MODES.map((m) => {
            const active = studyFilter === m.key;
            return (
              <div
                key={m.key}
                onClick={() => setStudyFilter(m.key)}
                role="button"
                tabIndex={0}
                aria-pressed={active}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setStudyFilter(m.key); } }}
                className="btn-press"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  padding: isMobile ? "0.75rem 0.55rem" : "1.1rem 1.15rem",
                  background: active ? `${C.gold}12` : C.card,
                  border: `1px solid ${active ? C.gold : C.border}`,
                  borderRadius: "14px",
                  boxShadow: active
                    ? `0 0 0 2px ${C.gold}40, ${C.shadowSm}`
                    : C.shadowSm,
                  cursor: "pointer",
                  position: "relative",
                  transition: "all 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
                  userSelect: "none",
                  textAlign: isMobile ? "center" : "left",
                  minHeight: isMobile ? "92px" : "110px",
                }}
              >
                {/* Rótulo e Badge */}
                <div style={{
                  display: "flex",
                  flexDirection: isMobile ? "column" : "row",
                  alignItems: isMobile ? "center" : "flex-start",
                  justifyContent: "space-between",
                  gap: "4px",
                }}>
                  <span style={{
                    fontSize: isMobile ? "0.58rem" : "0.68rem",
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    color: active ? C.gold : C.textDim,
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    fontWeight: 700,
                  }}>
                    {m.label}
                  </span>
                  {!isMobile && (
                    <span style={{
                      display: "inline-flex",
                      alignItems: "center",
                      fontSize: "0.55rem",
                      letterSpacing: "0.04em",
                      textTransform: "uppercase",
                      padding: "2px 7px",
                      borderRadius: "999px",
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      fontWeight: 600,
                      background: m.badgeBg,
                      color: m.badgeColor,
                      border: `1px solid ${m.badgeBorder}`,
                      whiteSpace: "nowrap",
                    }}>
                      {m.badge}
                    </span>
                  )}
                </div>

                {/* Numeral em Destaque */}
                <div style={{
                  fontFamily: "'Lora', 'Georgia', serif",
                  fontSize: isMobile ? "1.65rem" : "2.2rem",
                  fontWeight: 500,
                  color: active ? C.gold : C.text,
                  lineHeight: 1,
                  marginTop: "0.35rem",
                  marginBottom: "0.15rem",
                  letterSpacing: "-0.02em",
                }}>
                  {m.count}
                </div>

                {isMobile && (
                  <span style={{
                    display: "inline-flex",
                    alignSelf: "center",
                    fontSize: "0.52rem",
                    letterSpacing: "0.02em",
                    textTransform: "uppercase",
                    padding: "1px 5px",
                    borderRadius: "999px",
                    fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                    fontWeight: 600,
                    background: m.badgeBg,
                    color: m.badgeColor,
                    border: `1px solid ${m.badgeBorder}`,
                    whiteSpace: "nowrap",
                  }}>
                    {m.badge}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Rodapé da Sessão com Segmented Pill Control e CTA Primário */}
        <div style={{
          display: "flex",
          flexDirection: isMobile ? "column" : "row",
          alignItems: isMobile ? "stretch" : "center",
          justifyContent: "space-between",
          gap: "1rem",
          paddingTop: "0.85rem",
          borderTop: `1px solid ${C.divider}`,
        }}>
          {/* Seletor Segmentado de Quantidade */}
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            justifyContent: isMobile ? "space-between" : "flex-start",
          }}>
            <span style={{
              fontSize: "0.64rem",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: C.textDim,
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              fontWeight: 600,
            }}>
              Cards na Sessão:
            </span>

            <div
              className="ss-segmented"
              role="radiogroup"
              aria-label="Quantidade de cards por sessão"
              style={{
                background: C.bg,
                border: `1px solid ${C.border}`,
                padding: "3px",
                borderRadius: "999px",
                display: "inline-flex",
                gap: "2px",
              }}
            >
              {QTDS.map((q) => {
                const active = studyCount === q.value;
                return (
                  <button
                    key={String(q.value)}
                    type="button"
                    onClick={() => setStudyCount(q.value)}
                    role="radio"
                    aria-checked={active}
                    className={`btn-press ${active ? "active" : ""}`}
                    style={{
                      fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                      fontSize: "0.74rem",
                      fontWeight: active ? 700 : 500,
                      color: active ? "#ffffff" : C.textDim,
                      background: active ? `linear-gradient(180deg, ${C.goldLight} 0%, ${C.gold} 100%)` : "transparent",
                      border: "none",
                      borderRadius: "999px",
                      padding: "6px 12px",
                      minHeight: "36px",
                      cursor: "pointer",
                      boxShadow: active ? `0 1px 3px ${C.gold}40, inset 0 1px 0 rgba(255,255,255,0.25)` : "none",
                      transition: "all 0.16s cubic-bezier(0.16, 1, 0.3, 1)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {q.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Botão de Iniciar Sessão */}
          <button
            type="button"
            onClick={iniciar}
            disabled={isEmpty}
            className="btn-press"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              background: isEmpty
                ? C.bg
                : `linear-gradient(180deg, ${C.goldLight} 0%, ${C.gold} 100%)`,
              color: isEmpty ? C.textFaint : "#ffffff",
              border: isEmpty ? `1px solid ${C.border}` : `1px solid ${C.goldMid}`,
              borderRadius: "12px",
              padding: isMobile ? "12px 20px" : "11px 24px",
              minHeight: "44px",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              fontSize: "0.78rem",
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              cursor: isEmpty ? "not-allowed" : "pointer",
              boxShadow: isEmpty
                ? "none"
                : `inset 0 1px 0 rgba(255, 255, 255, 0.32), 0 3px 12px ${C.gold}35`,
              transition: "all 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
            }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ flexShrink: 0 }}>
              <polygon points="3,1 11,6 3,11" fill={isEmpty ? C.textFaint : "#ffffff"} />
            </svg>
            Iniciar Sessão
          </button>
        </div>

        {/* Feedback de Estado Vazio quando já há cards */}
        {studyFilter === "due" && studyDue === 0 && (
          <div style={{
            marginTop: "1rem",
            padding: "0.85rem",
            background: `${C.green}12`,
            border: `1px solid ${C.green}30`,
            borderRadius: "12px",
            textAlign: "center",
            fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
            fontSize: "0.80rem",
            color: C.green,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
          }}>
            <span>✓</span>
            <span>Todos os cards estão em dia! Nenhum card inédito ou vencido neste filtro.</span>
          </div>
        )}
        {studyFilter === "flagged" && flaggedCnt === 0 && (
          <div style={{
            marginTop: "1rem",
            padding: "0.85rem",
            background: C.bg,
            border: `1px solid ${C.border}`,
            borderRadius: "12px",
            textAlign: "center",
            fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
            fontSize: "0.80rem",
            color: C.textDim,
          }}>
            Nenhum card sinalizado com ⚑ neste filtro.
          </div>
        )}
      </div>
    </div>
  );
});

export default StudyTab;
