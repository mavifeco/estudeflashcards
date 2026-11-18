import { useState, useMemo, memo } from "react";
import { todayLocal, RATINGS } from "../../utils/appCore.js";
import useStatsHook from "../../hooks/useStats.js";
import StatsRetentionKpis from "./StatsRetentionKpis.jsx";
import StatsHeatmap from "./StatsHeatmap.jsx";
import StatsWeeklySchedule from "./StatsWeeklySchedule.jsx";

const ST = {
  secLblBase: {
    fontSize: "0.62rem",
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    fontFamily: "var(--font-ui)",
    fontWeight: 600,
    display: "block",
    marginBottom: "0.5rem",
  },
};

const StatsView = memo(({
  cards,
  dailyGoal,
  C,
  materias,
  subcatMap,
  isMobile,
  statsActivityByDay,
  canEditDailyGoal,
  onDailyGoalChange,
  onResetStats,
  revisoes,
  onRevisoesChange,
}) => {
  const [expandedMat, setExpandedMat] = useState(null);
  const [heatTip, setHeatTip] = useState(null);
  const [novaRevisao, setNovaRevisao] = useState({ texto: "", data: todayLocal() });
  const [revisaoSRSModal, setRevisaoSRSModal] = useState(null);
  const [srsQtd, setSrsQtd] = useState(10);

  const { dueAll, todayReviewed, newCards, learning, mastered, mature, leeches = 0, mStats, last7Detailed, retentionRate } = useStatsHook(cards, materias, subcatMap);
  const goalPct = Math.min(100, Math.round((todayReviewed / dailyGoal) * 100));
  const secLbl = useMemo(() => ({ ...ST.secLblBase, color: C.textFaint }), [C]);

  const buildDonut = (segs, cx, cy, r, ir) => {
    const total = segs.reduce((s, d) => s + d.val, 0);
    if (total === 0) return <svg width={cx * 2} height={cy * 2}><circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth={r - ir} /></svg>;
    let angle = -Math.PI / 2;
    const paths = segs.map((seg) => {
      if (seg.val === 0) return null;
      const a = (seg.val / total) * 2 * Math.PI;
      if (a < 0.001) return null;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const endA = angle + a;
      const x2 = cx + r * Math.cos(endA);
      const y2 = cy + r * Math.sin(endA);
      const ix1 = cx + ir * Math.cos(endA);
      const iy1 = cy + ir * Math.sin(endA);
      const ix2 = cx + ir * Math.cos(angle);
      const iy2 = cy + ir * Math.sin(angle);
      const la = a > Math.PI ? 1 : 0;
      const d = `M${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${la},1 ${x2.toFixed(1)},${y2.toFixed(1)} L${ix1.toFixed(1)},${iy1.toFixed(1)} A${ir},${ir} 0 ${la},0 ${ix2.toFixed(1)},${iy2.toFixed(1)} Z`;
      angle = endA;
      return <path key={seg.label} d={d} fill={seg.color} />;
    });
    return <svg width={cx * 2} height={cy * 2} viewBox={`0 0 ${cx * 2} ${cy * 2}`}>{paths}</svg>;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
      {/* 1. KPIs de Retenção e Meta Diária */}
      <StatsRetentionKpis
        cardsCount={cards.length}
        dueAll={dueAll}
        mastered={mastered}
        mature={mature}
        newCards={newCards}
        learning={learning}
        todayReviewed={todayReviewed}
        dailyGoal={dailyGoal}
        goalPct={goalPct}
        retentionRate={retentionRate}
        isMobile={isMobile}
        C={C}
        canEditDailyGoal={canEditDailyGoal}
        onDailyGoalChange={onDailyGoalChange}
      />

      {/* 2. Desempenho dos últimos 7 dias */}
      <div>
        {(() => {
          const maxDay = Math.max(1, ...last7Detailed.map((d) => d.total));
          return (
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.65rem 0.9rem", boxShadow: C.shadowCard }}>
              <label style={secLbl}>Últimos 7 dias</label>
              <div style={{ display: "flex", gap: "0.3rem", alignItems: "flex-end", height: "85px" }}>
                {last7Detailed.map((d, i) => (
                  <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "0.2rem", height: "100%", justifyContent: "flex-end" }}>
                    <span style={{ fontSize: "0.55rem", color: d.total > 0 ? C.text : C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: d.isToday ? "bold" : "normal", lineHeight: 1 }}>{d.total > 0 ? d.total : "·"}</span>
                    <div style={{ width: "100%", maxWidth: "26px", height: "55px", display: "flex", flexDirection: "column-reverse", borderRadius: "3px", overflow: "hidden", background: C.divider }}>
                      {RATINGS.map((r) => {
                        const cnt = (d.byKey?.[r.key] ?? d.counts?.[r.key]) || 0;
                        const pct = d.total > 0 ? (cnt / maxDay) * 100 : 0;
                        return cnt > 0 ? <div key={r.key} style={{ height: `${pct}%`, background: r.color, width: "100%" }} title={`${r.label}: ${cnt}`} /> : null;
                      })}
                    </div>
                    <span style={{ fontSize: "0.56rem", color: d.isToday ? C.goldMid : C.textDim, fontFamily: "'Inter', sans-serif", fontWeight: d.isToday ? "bold" : "normal", lineHeight: 1 }}>{d.label}</span>
                  </div>
                ))}
              </div>
              <div style={{ height: "1px", background: C.divider, margin: "0.45rem 0 0.4rem", opacity: 0.5 }} />
              <div style={{ display: "flex", gap: "0.65rem", justifyContent: "center", flexWrap: "wrap" }}>
                {RATINGS.map((r) => (
                  <div key={r.key} style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                    <div style={{ width: "8px", height: "8px", borderRadius: "2px", background: r.color, flexShrink: 0 }} />
                    <span style={{ fontSize: "0.62rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>{r.label}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </div>

      {/* 3. Tabela por matéria */}
      {mStats.length > 0 && (() => {
        const estudadosSegs = mStats
          .map((s, i) => {
            const estudados = cards.filter((c) => c.materia === s.materia && c.reviewHistory?.length > 0).length;
            const PALETA = ["#c9a850", "#5ab56a", "#0d49fb", "#ca0303", "#ba8404", "#259404", "#8a7455", "#d4b060"];
            return { label: s.materia, val: estudados, color: PALETA[i % PALETA.length] };
          })
          .filter((s) => s.val > 0);
        const pizzaStudied = buildDonut(estudadosSegs, 46, 46, 34, 17);

        return (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", overflow: "hidden", boxShadow: C.shadowCard }}>
            <div style={{ padding: "0.55rem 0.9rem", borderBottom: `1px solid ${C.divider}`, background: C.surface, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Por disciplina</label>
              {leeches > 0 && (
                <span className="badge badge-flag" title="Cards com 6 ou mais erros acumulados que merecem revisão ou divisão">
                  {leeches} sanguessuga{leeches > 1 ? "s" : ""}
                </span>
              )}
            </div>
            <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "70% 30%", gap: "0" }}>
              <div style={{ overflowX: "auto" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 52px 60px", minWidth: "200px" }}>
                  {["Disciplina", "Total", "Acerto*"].map((h, i) => (
                    <div key={i} style={{ padding: "0.3rem 0.6rem", fontSize: "0.46rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.08em", borderBottom: `1px solid ${C.divider}`, textAlign: i > 0 ? "center" : "left", background: C.surface }}>
                      {h}
                    </div>
                  ))}
                  {mStats.map((s) => {
                    const acerto = s.errRate !== null ? `${Math.round((1 - s.errRate) * 100)}%` : "—";
                    const acertoColor = s.errRate === null ? C.textFaint : (1 - s.errRate) >= 0.7 ? C.green : (1 - s.errRate) >= 0.5 ? C.goldMid : C.red;
                    return (
                      <div key={s.materia} style={{ display: "contents" }}>
                        <div
                          onClick={() => setExpandedMat((e) => (e === s.materia ? null : s.materia))}
                          style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", color: C.gold, fontFamily: "'Lora', Georgia, serif", fontWeight: "bold", borderBottom: `1px solid ${C.divider}`, cursor: s.subcatStats?.length > 0 ? "pointer" : "default", display: "flex", alignItems: "center", gap: "0.2rem" }}
                        >
                          {s.subcatStats?.length > 0 && <span style={{ fontSize: "0.48rem", color: C.textFaint }}>{expandedMat === s.materia ? "▼" : "▶"}</span>}
                          {s.materia}
                        </div>
                        <div style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", color: C.textDim, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{s.count}</div>
                        <div style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", fontWeight: "bold", color: acertoColor, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{acerto}</div>
                        {expandedMat === s.materia && s.subcatStats?.map((sub) => {
                          const subAcerto = sub.errRate !== null ? `${Math.round((1 - sub.errRate) * 100)}%` : "—";
                          const subColor = sub.errRate === null ? C.textFaint : (1 - sub.errRate) >= 0.7 ? C.green : (1 - sub.errRate) >= 0.5 ? C.goldMid : C.red;
                          return (
                            <div key={sub.sub} style={{ display: "contents" }}>
                              <div style={{ padding: "0.28rem 0.6rem 0.28rem 1.2rem", fontSize: "0.62rem", color: C.textDim, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, fontStyle: "italic" }}>{sub.sub}</div>
                              <div style={{ padding: "0.28rem 0.6rem", fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{sub.count}</div>
                              <div style={{ padding: "0.28rem 0.6rem", fontSize: "0.62rem", fontWeight: "bold", color: subColor, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{subAcerto}</div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
              {estudadosSegs.length > 0 && (
                <div style={{ padding: "0.7rem 0.9rem", borderLeft: isMobile ? "none" : `1px solid ${C.divider}`, borderTop: isMobile ? `1px solid ${C.divider}` : "none", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.4rem", minWidth: isMobile ? undefined : "130px" }}>
                  <span style={{ fontSize: "0.46rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em" }}>Estudados</span>
                  {pizzaStudied}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem", width: "100%" }}>
                    {estudadosSegs.map((s) => (
                      <div key={s.label} style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                        <div style={{ width: "6px", height: "6px", borderRadius: "1px", background: s.color, flexShrink: 0 }} />
                        <span style={{ fontSize: "0.52rem", color: C.textDim, fontFamily: "'Inter', sans-serif", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.label}</span>
                        <span style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>{s.val}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div style={{ padding: "0.45rem 0.9rem", borderTop: `1px solid ${C.divider}`, fontSize: "0.62rem", color: C.textFaint, fontFamily: "var(--font-ui, 'Inter', sans-serif)" }}>
              * Acerto: percentual de avaliações &quot;Média&quot; ou &quot;Fácil&quot; entre os cards já respondidos na disciplina.
            </div>
          </div>
        );
      })()}

      {/* 4. Heatmap de Atividade + Agenda Semanal SRS */}
      <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "1fr 1fr", gap: "0.65rem" }}>
        <StatsHeatmap
          statsActivityByDay={statsActivityByDay}
          todayStr={todayLocal()}
          C={C}
          secLbl={secLbl}
          heatTip={heatTip}
          setHeatTip={setHeatTip}
        />
        <StatsWeeklySchedule
          cards={cards}
          revisoes={revisoes}
          onRevisoesChange={onRevisoesChange}
          isMobile={isMobile}
          C={C}
          secLbl={secLbl}
          revisaoSRSModal={revisaoSRSModal}
          setRevisaoSRSModal={setRevisaoSRSModal}
          srsQtd={srsQtd}
          setSrsQtd={setSrsQtd}
          novaRevisao={novaRevisao}
          setNovaRevisao={setNovaRevisao}
        />
      </div>

      {/* 5. Ação de Reset de Estatísticas */}
      {typeof onResetStats === "function" && (
        <div style={{ display: "flex", justifyContent: isMobile ? "stretch" : "flex-end", marginTop: "0.35rem" }}>
          <button
            type="button"
            onClick={onResetStats}
            className="btn-press"
            style={{
              background: "transparent",
              border: `1px solid ${C.red}55`,
              color: C.red,
              borderRadius: "12px",
              padding: "0.55rem 1.1rem",
              minHeight: "44px",
              fontSize: "0.76rem",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Zerar estatísticas
          </button>
        </div>
      )}
    </div>
  );
});

export default StatsView;
