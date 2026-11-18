import { memo } from "react";

const StatsRetentionKpis = memo(({
  cardsCount,
  dueAll,
  mastered,
  mature,
  newCards,
  learning,
  todayReviewed,
  dailyGoal,
  goalPct,
  retentionRate,
  isMobile,
  C,
  canEditDailyGoal,
  onDailyGoalChange,
}) => {
  const buildDonut = (segs, cx, cy, r, ir) => {
    const total = segs.reduce((s, d) => s + d.val, 0);
    if (total === 0) {
      return (
        <svg width={cx * 2} height={cy * 2}>
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth={r - ir} />
        </svg>
      );
    }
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

  const donutSegs = [
    { val: newCards, color: "#ca0303", label: "Novos" },
    { val: learning, color: "#0d49fb", label: "Aprendendo" },
    { val: mastered, color: "#007926", label: "Dominados" },
  ];
  const donutTotal = donutSegs.reduce((s, d) => s + d.val, 0);
  const donutSvg = buildDonut(donutSegs, 45, 45, 32, 18);

  return (
    <>
      {/* KPIs — 4 colunas: Total | A Revisar | Dominados | Maduros */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2,1fr)" : "repeat(4,1fr)", gap: "0.5rem" }}>
        {[
          { v: cardsCount, l: "Total", c: C.goldMid },
          { v: dueAll, l: "A Revisar", c: dueAll > 0 ? C.goldMid : C.green, tip: "Cards vencidos para revisão hoje" },
          { v: mastered, l: "Dominados", c: C.green, tip: "≥ 3× Fácil" },
          { v: mature, l: "Maduros", c: mature > 0 ? C.green : C.textFaint, tip: "Intervalo ≥ 21 dias" },
        ].map((k, i) => (
          <div key={i} title={k.tip || ""} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "12px", padding: "0.6rem 0.75rem", boxShadow: C.shadowCard, cursor: k.tip ? "help" : "default" }}>
            <div style={{ fontSize: "1.9rem", fontWeight: "bold", color: k.c, lineHeight: 1, fontFamily: "'Inter', sans-serif" }}>{k.v}</div>
            <div style={{ fontSize: "0.54rem", color: C.textDim, fontFamily: "'Inter', sans-serif", marginTop: "0.22rem" }}>{k.l}</div>
          </div>
        ))}
      </div>

      {/* Meta diária + Distribuição — lado a lado 50/50 */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: "0.5rem" }}>
        {/* Meta diária */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.85rem 1rem", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
              <span style={{ fontSize: "0.62rem", textTransform: "uppercase", letterSpacing: "0.06em", color: C.textFaint, fontFamily: "'Inter', sans-serif", fontWeight: 600 }}>Meta de hoje</span>
              {canEditDailyGoal && onDailyGoalChange && (
                <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                  <button
                    type="button"
                    onClick={() => onDailyGoalChange(Math.max(5, dailyGoal - 5))}
                    aria-label="Diminuir meta diária"
                    style={{
                      background: "transparent",
                      border: `1px solid ${C.border}`,
                      borderRadius: "8px",
                      minWidth: isMobile ? "44px" : "36px",
                      minHeight: isMobile ? "44px" : "36px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      color: C.textDim,
                      fontSize: "0.9rem",
                      fontWeight: 700,
                      padding: 0,
                    }}
                    title="Diminuir meta"
                  >−</button>
                  <span style={{ fontSize: "0.82rem", color: C.goldMid, fontWeight: 700, fontFamily: "var(--font-ui, 'Inter', sans-serif)", fontVariantNumeric: "tabular-nums", minWidth: "24px", textAlign: "center" }}>{dailyGoal}</span>
                  <button
                    type="button"
                    onClick={() => onDailyGoalChange(dailyGoal + 5)}
                    aria-label="Aumentar meta diária"
                    style={{
                      background: "transparent",
                      border: `1px solid ${C.border}`,
                      borderRadius: "8px",
                      minWidth: isMobile ? "44px" : "36px",
                      minHeight: isMobile ? "44px" : "36px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      color: C.textDim,
                      fontSize: "0.9rem",
                      fontWeight: 700,
                      padding: 0,
                    }}
                    title="Aumentar meta"
                  >+</button>
                </div>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: "0.4rem" }}>
              <span style={{ fontSize: "1.8rem", fontWeight: 700, color: goalPct >= 100 ? C.green : C.goldMid, fontFamily: "'Inter', sans-serif" }}>{todayReviewed}</span>
              <span style={{ fontSize: "0.72rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>/ {dailyGoal} revisões</span>
            </div>
            {/* Barra de progresso */}
            <div style={{ height: "6px", borderRadius: "3px", background: C.divider, overflow: "hidden", marginTop: "0.6rem" }}>
              <div style={{ height: "100%", width: `${goalPct}%`, background: goalPct >= 100 ? C.green : C.goldMid, borderRadius: "3px", transition: "width 0.3s" }} />
            </div>
            <div style={{ fontSize: "0.55rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginTop: "0.3rem" }}>
              {goalPct >= 100 ? "🎉 Meta atingida hoje!" : `${dailyGoal - todayReviewed} restantes para a meta`}
            </div>
          </div>
          {retentionRate !== null && (
            <div style={{ borderTop: `1px solid ${C.divider}`, paddingTop: "0.5rem", marginTop: "0.5rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.62rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>Taxa de Retenção (30d)</span>
              <span style={{ fontSize: "0.86rem", fontWeight: 700, fontVariantNumeric: "tabular-nums", color: retentionRate >= 80 ? C.green : retentionRate >= 60 ? C.goldMid : C.red, fontFamily: "'Inter', sans-serif" }}>
                {Math.round(retentionRate)}%
              </span>
            </div>
          )}
        </div>

        {/* Distribuição (Donut) */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.85rem 1rem", boxShadow: C.shadowCard, display: "flex", alignItems: "center", gap: "1rem" }}>
          <div style={{ position: "relative", width: "90px", height: "90px", flexShrink: 0 }}>
            {donutSvg}
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <span style={{ fontSize: "0.95rem", fontWeight: 700, color: C.text, fontFamily: "'Inter', sans-serif", lineHeight: 1 }}>{donutTotal}</span>
              <span style={{ fontSize: "0.45rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase" }}>cards</span>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", flex: 1 }}>
            {donutSegs.map((s) => (
              <div key={s.label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                  <div style={{ width: "8px", height: "8px", borderRadius: "2px", background: s.color }} />
                  <span style={{ fontSize: "0.68rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>{s.label}</span>
                </div>
                <span style={{ fontSize: "0.68rem", fontWeight: 600, color: C.text, fontFamily: "'Inter', sans-serif" }}>{s.val}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
});

export default StatsRetentionKpis;
