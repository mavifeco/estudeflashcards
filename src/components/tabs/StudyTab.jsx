import { memo, useState } from "react";
import SmartFilter from "../ui/SmartFilter.jsx";
import { todayLocal, FILTER_OPTIONS, buildQueue } from "../../utils/appCore.js";

const StudyTab = memo(({ cards, studyPool, studyDue, statsActivityByDay, studyFilter, setStudyFilter, studyMateria, setStudyMateria, derivedMaterias, studySub, setStudySub, derivedSubcatMap, C, isMobile, setFocusQueue, setStreak, flaggedCnt }) => {
  
  const [studyPerf, setStudyPerf] = useState("todas");
  const [studyCount, setStudyCount] = useState(20);
  return (
  <>
            {/* ── Seção Estudar Flashcards ── */}
            <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard }}>
              {/* Section label */}
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontFamily: "'Inter', sans-serif", fontSize: "0.62rem", letterSpacing: "0.12em", color: C.gold, textTransform: "uppercase", fontWeight: 700, marginBottom: "0.75rem" }}>
                <span style={{ display: "inline-block", width: "6px", height: "6px", borderTop: `1.5px solid ${C.gold}`, borderRight: `1.5px solid ${C.gold}`, transform: "rotate(45deg)", flexShrink: 0 }} />
                Estudar Flashcards
              </div>

              {(() => {
                const QTDS = [
                  { label: "10",   value: 10 },
                  { label: "20",   value: 20 },
                  { label: "50",   value: 50 },
                  { label: "Todos", value: "all" },
                ];
                const MODES = [
                  { key: "due",     label: "Inéditos",    count: studyDue,          badge: "New",          badgeBg: "#1A6FD4",          badgeColor: "#fff" },
                  { key: "flagged", label: "Sinalizados", count: flaggedCnt,         badge: "Para revisar", badgeBg: `${C.gold}22`,      badgeColor: C.gold },
                  { key: "all",     label: "Todos",       count: studyPool.length,   badge: "Completo",     badgeBg: C.surface,          badgeColor: C.textDim },
                ];
                const isEmpty =
                  (studyFilter === "due"     && studyDue === 0)    ||
                  (studyFilter === "flagged" && flaggedCnt === 0)   ||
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

                const [studyPerf, setStudyPerf] = useState("todas");
  const [studyCount, setStudyCount] = useState(20);
  return (
                  <>
                    <div style={{
                      display: "flex",
                      alignItems: "stretch",
                      background: C.card,
                      border: `1px solid ${C.border}`,
                      borderRadius: "12px",
                      overflow: "visible",
                      width: "100%",
                      flexWrap: "nowrap",
                      flexDirection: isMobile ? "column" : "row",
                    }}>
                      {/* Filter column */}
                      <div style={{
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        gap: "5px",
                        padding: isMobile ? "10px 14px" : "11px 16px",
                        borderRight: isMobile ? "none" : `1px solid ${C.border}`,
                        borderBottom: isMobile ? `1px solid ${C.border}` : "none",
                        flex: isMobile ? "1 0 100%" : "0 0 auto",
                        minWidth: isMobile ? "100%" : "150px",
                        boxSizing: "border-box",
                        position: "relative",
                      }}>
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
                        {filterText && (
                          <div style={{
                            fontSize: "0.7rem",
                            color: C.gold,
                            fontFamily: "'Inter', sans-serif",
                            fontWeight: 500,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            maxWidth: "100%",
                          }}>{filterText}</div>
                        )}
                      </div>

                      {/* Mode tabs */}
                      {MODES.map((m) => {
                        const active = studyFilter === m.key;
                        const [studyPerf, setStudyPerf] = useState("todas");
  const [studyCount, setStudyCount] = useState(20);
  return (
                          <div
                            key={m.key}
                            onClick={() => setStudyFilter(m.key)}
                            role="button"
                            aria-pressed={active}
                            style={{
                              flex: isMobile ? "1 0 100%" : 1,
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                              padding: isMobile ? "12px 10px" : "16px 20px",
                              cursor: "pointer",
                              position: "relative",
                              borderRight: isMobile ? "none" : `1px solid ${C.border}`,
                              borderBottom: isMobile ? `1px solid ${C.border}` : "none",
                              background: active ? `${C.gold}12` : "transparent",
                              transition: "background 0.15s",
                              userSelect: "none",
                              boxSizing: "border-box",
                              borderRadius: "0",
                            }}>
                            {active && <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: "3px", background: C.gold }} />}
                            <div style={{
                              fontFamily: "'Lora', 'Georgia', serif",
                              fontSize: isMobile ? "1.5rem" : "1.9rem",
                              fontWeight: 400,
                              color: active ? C.gold : C.text,
                              lineHeight: 1,
                              minWidth: isMobile ? "28px" : "38px",
                              transition: "color 0.15s",
                            }}>{m.count}</div>
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                              <span style={{
                                fontSize: "0.58rem",
                                letterSpacing: "0.1em",
                                textTransform: "uppercase",
                                color: active ? C.goldMid : C.textDim,
                                fontFamily: "'Inter', sans-serif",
                                fontWeight: 600,
                                transition: "color 0.15s",
                              }}>{m.label}</span>
                              <span style={{
                                display: "inline-flex",
                                alignItems: "center",
                                fontSize: "0.58rem",
                                letterSpacing: "0.04em",
                                textTransform: "uppercase",
                                padding: "2px 7px",
                                borderRadius: "20px",
                                fontFamily: "'Inter', sans-serif",
                                fontWeight: 600,
                                background: m.badgeBg,
                                color: m.badgeColor,
                                width: "fit-content",
                                whiteSpace: "nowrap",
                              }}>{m.badge}</span>
                            </div>
                          </div>
                        );
                      })}

                      {/* Session controls */}
                      <div style={{
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        gap: "9px",
                        padding: isMobile ? "14px" : "13px 18px",
                        flex: isMobile ? "1 0 100%" : "0 0 auto",
                        minWidth: isMobile ? "100%" : "210px",
                        boxSizing: "border-box",
                        borderBottom: "none",
                        borderRadius: "0 12px 12px 0",
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "5px", flexWrap: "nowrap" }}>
                          <span style={{ fontSize: "0.52rem", letterSpacing: "0.1em", textTransform: "uppercase", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginRight: "2px", whiteSpace: "nowrap" }}>Sessão</span>
                          {QTDS.map((q) => {
                            const active = studyCount === q.value;
                            const [studyPerf, setStudyPerf] = useState("todas");
  const [studyCount, setStudyCount] = useState(20);
  return (
                              <button key={String(q.value)} onClick={() => setStudyCount(q.value)}
                                style={{
                                  fontFamily: "'Georgia', serif",
                                  fontSize: "0.72rem",
                                  color: active ? "#fff" : C.textDim,
                                  background: active ? C.gold : C.surface,
                                  border: `1px solid ${active ? C.gold : C.border}`,
                                  borderRadius: "20px",
                                  padding: "3px 9px",
                                  cursor: "pointer",
                                  transition: "all 0.15s",
                                  whiteSpace: "nowrap",
                                }}>{q.label}</button>
                            );
                          })}
                        </div>
                        <button onClick={iniciar} disabled={isEmpty}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "8px",
                            background: isEmpty ? C.surface : C.gold,
                            color: isEmpty ? C.textFaint : "#fff",
                            border: isEmpty ? `1px solid ${C.border}` : "none",
                            borderRadius: "8px",
                            padding: "9px 0",
                            fontFamily: "'Georgia', serif",
                            fontSize: "0.72rem",
                            letterSpacing: "0.12em",
                            textTransform: "uppercase",
                            cursor: isEmpty ? "not-allowed" : "pointer",
                            width: "100%",
                            transition: "background 0.15s",
                            boxShadow: isEmpty ? "none" : "0 2px 8px rgba(0,0,0,0.18)",
                          }}>
                          <svg width="10" height="10" viewBox="0 0 11 11" fill="none" style={{ flexShrink: 0 }}>
                            <polygon points="2,1 10,5.5 2,10" fill={isEmpty ? C.textFaint : "#fff"} />
                          </svg>
                          Iniciar sessão
                        </button>
                      </div>
                    </div>

                    {studyFilter === "due" && studyDue === 0 && (
                      <div style={{ marginTop: "0.75rem", padding: "0.75rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "10px", textAlign: "center", fontFamily: "'Inter', sans-serif", fontSize: "0.78rem", color: C.green }}>✓ Nenhum card inédito!</div>
                    )}
                    {studyFilter === "flagged" && flaggedCnt === 0 && (
                      <div style={{ marginTop: "0.75rem", padding: "0.75rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "10px", textAlign: "center", fontFamily: "'Inter', sans-serif", fontSize: "0.78rem", color: C.textFaint }}>Nenhum card sinalizado neste filtro.</div>
                    )}
                  </>
                );
              })()}
            </div>
  </>
  );
});

export default StudyTab;
