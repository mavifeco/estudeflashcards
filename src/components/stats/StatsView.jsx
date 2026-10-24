import { useState, useMemo, memo } from "react";
import { todayLocal, RATINGS, mkId } from "../../utils/appCore.js";
import useStatsHook from "../../hooks/useStats.js";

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

const StatsView = memo(({ cards, streak, dailyGoal, C, materias, subcatMap, isMobile, statsActivityByDay, canEditDailyGoal, onDailyGoalChange, onResetStats, revisoes, onRevisoesChange }) => {
  const [expandedMat, setExpandedMat] = useState(null);
  const [heatTip, setHeatTip] = useState(null);
  const [novaRevisao, setNovaRevisao] = useState({ texto: "", data: todayLocal() });
  const [revisaoSRSModal, setRevisaoSRSModal] = useState(null);
  const [srsQtd, setSrsQtd] = useState(10);

  const { dueAll, todayReviewed, newCards, learning, mastered, mature, mStats, last7Detailed, retentionRate } = useStatsHook(cards, materias, subcatMap);
  const goalPct = Math.min(100, Math.round((todayReviewed / dailyGoal) * 100));

  const secLbl = useMemo(() => ({ ...ST.secLblBase, color: C.textFaint }), [C]);

  const buildDonut = (segs, cx, cy, r, ir) => {
    const total = segs.reduce((s, d) => s + d.val, 0);
    if (total === 0) return <svg width={cx*2} height={cy*2}><circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth={r - ir} /></svg>;
    let angle = -Math.PI / 2;
    const paths = segs.map(seg => {
      if (seg.val === 0) return null;
      const a = (seg.val / total) * 2 * Math.PI;
      if (a < 0.001) return null;
      const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
      const endA = angle + a;
      const x2 = cx + r * Math.cos(endA), y2 = cy + r * Math.sin(endA);
      const ix1 = cx + ir * Math.cos(endA), iy1 = cy + ir * Math.sin(endA);
      const ix2 = cx + ir * Math.cos(angle), iy2 = cy + ir * Math.sin(angle);
      const la = a > Math.PI ? 1 : 0;
      const d = `M${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${la},1 ${x2.toFixed(1)},${y2.toFixed(1)} L${ix1.toFixed(1)},${iy1.toFixed(1)} A${ir},${ir} 0 ${la},0 ${ix2.toFixed(1)},${iy2.toFixed(1)} Z`;
      angle = endA;
      return <path key={seg.label} d={d} fill={seg.color} />;
    });
    return <svg width={cx*2} height={cy*2} viewBox={`0 0 ${cx*2} ${cy*2}`}>{paths}</svg>;
  };

  const donutSegs = [
    { val: newCards, color: "#ca0303", label: "Novos" },
    { val: learning, color: "#0d49fb", label: "Aprendendo" },
    { val: mastered, color: "#007926", label: "Dominados" },
  ];
  const donutTotal = donutSegs.reduce((s, d) => s + d.val, 0);
  const donutSvg = buildDonut(donutSegs, 45, 45, 32, 18);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>

      {/* KPIs — 4 colunas: Total | A Revisar | Dominados | Maduros */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2,1fr)" : "repeat(4,1fr)", gap: "0.5rem" }}>
        {[
          { v: cards.length, l: "Total", c: C.goldMid },
          { v: dueAll, l: "A Revisar", c: dueAll > 0 ? C.goldMid : C.green, tip: "Cards vencidos para revisão hoje" },
          { v: mastered, l: "Dominados", c: C.green, tip: "≥ 3× Fácil" },
          { v: mature, l: "Maduros", c: mature > 0 ? C.green : C.textFaint, tip: "Intervalo ≥ 21 dias" },
        ].map((k, i) => (
          <div key={i} title={k.tip || ""} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "12px", padding: "0.6rem 0.75rem", boxShadow: C.shadowCard, cursor: k.tip ? "help" : "default" }}>
            <div style={{ fontSize: "1.9rem", fontWeight: "bold", color: k.c, lineHeight: 1, fontFamily: "'Inter', sans-serif" }}>{k.v}</div>
            <div style={{ fontSize: "0.54rem", color: C.textFaint, textTransform: "uppercase", letterSpacing: "0.09em", fontFamily: "'Inter', sans-serif", marginTop: "0.2rem" }}>{k.l}</div>
          </div>
        ))}
      </div>

      {/* Linha desktop: 25% Meta | 25% Distribuição | 50% Últimos 7 dias — coluna no mobile */}
      <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "1fr 1fr 2fr", gap: "0.65rem" }}>

        {/* Meta + Streak */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.9rem", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "0.5rem" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.35rem", flexWrap: "wrap" }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Meta diária</label>
              <input type="number" value={dailyGoal} min="1" max="300"
                disabled={!canEditDailyGoal}
                onChange={(e) => onDailyGoalChange(e.target.value)}
                style={{ width: "46px", background: C.surface, border: `1px solid ${C.border}`, color: C.text, padding: "0.18rem 0.4rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "8px", textAlign: "center", opacity: canEditDailyGoal ? 1 : 0.55, cursor: canEditDailyGoal ? "text" : "not-allowed" }} />
              <span style={{ fontSize: "0.64rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>/ dia</span>
              <button onClick={onResetStats} title="Zerar heatmap e liberar meta diária" type="button"
                style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textFaint, padding: "0.15rem 0.35rem", fontSize: "0.62rem", cursor: "pointer", borderRadius: "8px", lineHeight: 1 }}>⟲</button>
            </div>
            <div style={{ height: "7px", background: C.divider, borderRadius: "6px", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${goalPct}%`, background: goalPct >= 100 ? C.green : `linear-gradient(90deg,${C.gold},${C.goldLight})`, borderRadius: "6px", transition: "width 0.4s" }} />
            </div>
            <div style={{ fontSize: "0.64rem", color: C.textDim, fontFamily: "'Inter', sans-serif", marginTop: "0.22rem" }}>
              <span style={{ fontWeight: "bold", color: goalPct >= 100 ? C.green : C.goldMid }}>{todayReviewed}</span> de {dailyGoal} hoje · {goalPct}%
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", padding: "0.4rem 0", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "10px" }}>
            <span style={{ fontSize: "1.3rem" }}>🔥</span>
            <span style={{ fontSize: "1.6rem", fontWeight: "bold", color: C.goldMid, fontFamily: "'Inter', sans-serif", lineHeight: 1 }}>{streak.count}</span>
            <span style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.08em" }}>dias</span>
          </div>
        </div>

        {/* Distribuição (donut) */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.9rem", boxShadow: C.shadowCard }}>
          <label style={secLbl}>Distribuição</label>
          <div style={{ display: "flex", alignItems: "center", gap: "0.9rem", flexWrap: "wrap" }}>
            <div style={{ flexShrink: 0 }}>{donutSvg}</div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.3rem", minWidth: "100px" }}>
              {donutSegs.map((s) => (
                <div key={s.label} style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <div style={{ width: "8px", height: "8px", borderRadius: "2px", background: s.color, flexShrink: 0 }} />
                  <span style={{ fontSize: "0.66rem", color: C.textDim, fontFamily: "'Inter', sans-serif", flex: 1 }}>{s.label}</span>
                  <span style={{ fontSize: "0.7rem", fontWeight: "bold", color: C.text, fontFamily: "'Inter', sans-serif" }}>{s.val}</span>
                  {donutTotal > 0 && <span style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", minWidth: "26px" }}>{Math.round((s.val / donutTotal) * 100)}%</span>}
                </div>
              ))}
              {retentionRate !== null && (
                <div style={{ marginTop: "0.3rem", paddingTop: "0.3rem", borderTop: `1px solid ${C.divider}`, display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <span style={{ fontSize: "0.58rem", color: C.textDim, fontFamily: "'Inter', sans-serif", flex: 1 }}>Acerto 30d</span>
                  <span style={{ fontSize: "0.7rem", fontWeight: "bold", fontFamily: "'Inter', sans-serif", color: retentionRate >= 70 ? C.green : retentionRate >= 50 ? C.goldMid : C.red }}>{retentionRate}%</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Gráfico 7 dias — barras agrupadas lado a lado, fonte e contraste melhorados */}
        {(() => {
          const maxBarH = Math.max(...last7Detailed.map(d => d.total), 1);
          const BAR_CHART_H = 88;
          const RATING_KEYS = ["fail", "hard", "good", "easy"];
          return (
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.7rem 0.9rem", boxShadow: C.shadowCard }}>
              <label style={secLbl}>Últimos 7 dias</label>
              <div style={{ display: "flex", alignItems: "flex-end", gap: "0.3rem", height: `${BAR_CHART_H}px` }}>
                {last7Detailed.map((d) => (
                  <div key={d.ds} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end", gap: "3px" }}>
                    {d.total > 0 && <span style={{ fontSize: "0.58rem", color: d.isToday ? C.goldMid : C.textDim, fontFamily: "'Inter', sans-serif", fontWeight: "bold", lineHeight: 1 }}>{d.total}</span>}
                    {/* 4 barras finas lado a lado */}
                    <div style={{ display: "flex", alignItems: "flex-end", gap: "1px", width: "100%" }}>
                      {RATING_KEYS.map(k => {
                        const h = maxBarH > 0 ? Math.max(d.counts[k] > 0 ? 3 : 0, Math.round((d.counts[k] / maxBarH) * (BAR_CHART_H - 20))) : 0;
                        const col = RATINGS.find(r => r.key === k)?.color || C.goldMid;
                        return (
                          <div key={k} style={{ flex: 1, height: `${h}px`, background: h > 0 ? col : "transparent", borderRadius: "1px 1px 0 0", minWidth: "2px" }} />
                        );
                      })}
                    </div>
                    <span style={{ fontSize: "0.56rem", color: d.isToday ? C.goldMid : C.textDim, fontFamily: "'Inter', sans-serif", fontWeight: d.isToday ? "bold" : "normal", lineHeight: 1 }}>{d.label}</span>
                  </div>
                ))}
              </div>
              {/* Separador ultra-minimalista */}
              <div style={{ height: "1px", background: C.divider, margin: "0.45rem 0 0.4rem", opacity: 0.5 }} />
              {/* Legenda centralizada — mesma fonte da distribuição */}
              <div style={{ display: "flex", gap: "0.65rem", justifyContent: "center", flexWrap: "wrap" }}>
                {RATINGS.map(r => (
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

      {/* Tabela por matéria — simplificada: Total + % Acerto + pizza de cards estudados */}
      {mStats.length > 0 && (() => {
        // Pizza de cards estudados por matéria (quantos têm pelo menos 1 revisão)
        const estudadosSegs = mStats
          .map((s, i) => {
            const estudados = cards.filter(c => c.materia === s.materia && c.reviewHistory?.length > 0).length;
            const PALETA = ["#c9a850","#5ab56a","#0d49fb","#ca0303","#ba8404","#259404","#8a7455","#d4b060"];
            return { label: s.materia, val: estudados, color: PALETA[i % PALETA.length] };
          })
          .filter(s => s.val > 0);
        const pizzaStudied = buildDonut(estudadosSegs, 46, 46, 34, 17);

        return (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", overflow: "hidden", boxShadow: C.shadowCard }}>
            <div style={{ padding: "0.55rem 0.9rem", borderBottom: `1px solid ${C.divider}`, background: C.surface }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Por disciplina</label>
            </div>
            <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "70% 30%", gap: "0" }}>
              {/* Tabela: Total + % Acerto */}
              <div style={{ overflowX: "auto" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 52px 60px", minWidth: "200px" }}>
                  {["Disciplina","Total","Acerto*"].map((h, i) => (
                    <div key={i} style={{ padding: "0.3rem 0.6rem", fontSize: "0.46rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.08em", borderBottom: `1px solid ${C.divider}`, textAlign: i > 0 ? "center" : "left", background: C.surface }}>
                      {h}
                    </div>
                  ))}
                  {mStats.map((s) => {
                    const acerto = s.errRate !== null ? `${Math.round((1 - s.errRate) * 100)}%` : "—";
                    const acertoColor = s.errRate === null ? C.textFaint : (1 - s.errRate) >= 0.7 ? C.green : (1 - s.errRate) >= 0.5 ? C.goldMid : C.red;
                    return (
                      <>
                        <div key={s.materia + "-n"} onClick={() => setExpandedMat(e => e === s.materia ? null : s.materia)}
                          style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", color: C.gold, fontFamily: "'Lora', Georgia, serif", fontWeight: "bold", borderBottom: `1px solid ${C.divider}`, cursor: s.subcatStats?.length > 0 ? "pointer" : "default", display: "flex", alignItems: "center", gap: "0.2rem" }}>
                          {s.subcatStats?.length > 0 && <span style={{ fontSize: "0.48rem", color: C.textFaint }}>{expandedMat === s.materia ? "▼" : "▶"}</span>}
                          {s.materia}
                        </div>
                        <div key={s.materia + "-c"} style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", color: C.textDim, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{s.count}</div>
                        <div key={s.materia + "-a"} style={{ padding: "0.38rem 0.6rem", fontSize: "0.7rem", fontWeight: "bold", color: acertoColor, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{acerto}</div>
                        {expandedMat === s.materia && s.subcatStats?.map(sub => {
                          const subAcerto = sub.errRate !== null ? `${Math.round((1 - sub.errRate) * 100)}%` : "—";
                          const subColor = sub.errRate === null ? C.textFaint : (1 - sub.errRate) >= 0.7 ? C.green : (1 - sub.errRate) >= 0.5 ? C.goldMid : C.red;
                          return (
                            <>
                              <div key={sub.sub+"-n"} style={{ padding: "0.28rem 0.6rem 0.28rem 1.2rem", fontSize: "0.62rem", color: C.textDim, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, fontStyle: "italic" }}>{sub.sub}</div>
                              <div key={sub.sub+"-c"} style={{ padding: "0.28rem 0.6rem", fontSize: "0.62rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{sub.count}</div>
                              <div key={sub.sub+"-a"} style={{ padding: "0.28rem 0.6rem", fontSize: "0.62rem", fontWeight: "bold", color: subColor, fontFamily: "'Inter', sans-serif", borderBottom: `1px solid ${C.divider}`, textAlign: "center" }}>{subAcerto}</div>
                            </>
                          );
                        })}
                      </>
                    );
                  })}
                </div>
              </div>
              {/* Pizza de cards estudados por matéria */}
              {estudadosSegs.length > 0 && (
                <div style={{ padding: "0.7rem 0.9rem", borderLeft: isMobile ? "none" : `1px solid ${C.divider}`, borderTop: isMobile ? `1px solid ${C.divider}` : "none", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.4rem", minWidth: isMobile ? undefined : "130px" }}>
                  <span style={{ fontSize: "0.46rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em" }}>Estudados</span>
                  {pizzaStudied}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem", width: "100%" }}>
                    {estudadosSegs.map(s => (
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
          </div>
        );
      })()}

      {/* Heatmap + Agenda — 50/50 no desktop, coluna no mobile */}
      {(() => {
        const todayStr = todayLocal();
        const countMap = statsActivityByDay || {};

        // ── HEATMAP ──────────────────────────────────────────────────────────
        // Célula 14×14px, gap 2px — igual ao estado anterior que estava bom.
        // Número de semanas: suficiente para 1 ano completo → preenche o card.
        const CELL     = 28;
        const GAP      = 3;
        const NUM_WEEKS = 20;

        const endDay   = new Date(todayStr + "T12:00:00");
        const startDay = new Date(endDay);
        startDay.setDate(startDay.getDate() - (NUM_WEEKS * 7 - 1));
        startDay.setDate(startDay.getDate() - startDay.getDay()); // alinha ao domingo

        const weeks = [];
        const cursor = new Date(startDay);
        while (cursor <= endDay) {
          const week = [];
          for (let d = 0; d < 7; d++) {
            const ds = `${cursor.getFullYear()}-${String(cursor.getMonth()+1).padStart(2,'0')}-${String(cursor.getDate()).padStart(2,'0')}`;
            week.push({ ds, count: countMap[ds] || 0, isToday: ds === todayStr, isFuture: ds > todayStr });
            cursor.setDate(cursor.getDate() + 1);
          }
          weeks.push(week);
        }

        const cutoff30 = (() => {
          const d = new Date(); d.setDate(d.getDate() - 29);
          return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        })();
        let total30 = 0, bestDay = 0;
        Object.entries(countMap).forEach(([dt, cnt]) => {
          if (dt >= cutoff30) { total30 += cnt; if (cnt > bestDay) bestDay = cnt; }
        });
        const avg30 = Math.round(total30 / 30);

        const getColor = (count, isFuture) => {
          if (isFuture) return "transparent";
          if (count === 0) return C.heatmapEmpty;
          if (count <= 3)  return C.gold + "66";
          if (count <= 8)  return C.goldMid + "aa";
          if (count <= 15) return C.goldMid;
          return C.green;
        };

        const DAY_NAMES   = ["D","S","T","Q","Q","S","S"];
        const MONTH_NAMES = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

        const monthLabels = weeks.map((wk, wi) => {
          const first = wk.find(d => !d.isFuture);
          if (!first) return "";
          const mo = first.ds.slice(0, 7);
          const prev = wi > 0 ? weeks[wi-1].find(d => !d.isFuture) : null;
          return (!prev || prev.ds.slice(0,7) !== mo) ? MONTH_NAMES[new Date(first.ds+"T12:00:00").getMonth()] : "";
        });

        // Dimensões SVG baseadas em CELL/GAP — viewBox escala para 100% da largura
        // mantendo as células perfeitamente quadradas
        const svgW = 20 + weeks.length * (CELL + GAP);
        const svgH = 16 + 7 * (CELL + GAP);

        const heatmapBlock = (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, overflow: "hidden" }}>
            {/* Cabeçalho */}
            <div style={{ padding: "0.5rem 1rem", borderBottom: `1px solid ${C.divider}`, background: C.surface }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Atividade (90 dias)</label>
            </div>
            {/* 3 stats */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", borderBottom: `1px solid ${C.divider}` }}>
              {[
                { v: total30, l: "revisões (30d)" },
                { v: bestDay || "—", l: "melhor dia" },
                { v: avg30 > 0 ? `${avg30}/dia` : "—", l: "média diária" },
              ].map((k, i) => (
                <div key={i} style={{ textAlign: "center", padding: "0.5rem 0.4rem", borderRight: i < 2 ? `1px solid ${C.divider}` : "none" }}>
                  <div style={{ fontSize: "1.1rem", fontWeight: "bold", color: C.goldMid, fontFamily: "'Inter', sans-serif", lineHeight: 1 }}>{k.v}</div>
                  <div style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.07em", marginTop: "0.15rem" }}>{k.l}</div>
                </div>
              ))}
            </div>
            {/* Grid SVG — viewBox escala para 100% da largura mantendo células quadradas */}
            <div style={{ padding: "0.7rem 0.9rem" }}>
              <svg viewBox={`0 0 ${svgW} ${svgH}`} width="100%" height="auto" style={{ display: "block" }}>
                {/* Rótulos dos meses */}
                {weeks.map((_, wi) => monthLabels[wi] ? (
                  <text key={`m${wi}`} x={20 + wi * (CELL + GAP) + CELL / 2} y={12}
                    textAnchor="middle" fontSize="11" fill={C.textFaint} fontFamily="'Inter', sans-serif">
                    {monthLabels[wi]}
                  </text>
                ) : null)}
                {/* Rótulos dos dias */}
                {DAY_NAMES.map((dn, di) => di % 2 === 0 ? (
                  <text key={`d${di}`} x={16} y={16 + di * (CELL + GAP) + CELL / 2 + 4}
                    textAnchor="end" fontSize="11" fill={C.textFaint} fontFamily="'Inter', sans-serif">
                    {dn}
                  </text>
                ) : null)}
                {/* Células */}
                {weeks.map((wk, wi) =>
                  wk.map((day, di) => {
                    const x = 20 + wi * (CELL + GAP);
                    const y = 16 + di * (CELL + GAP);
                    const bg = getColor(day.count, day.isFuture);
                    const cellKey = `${wi}-${di}`;
                    const isHovered = heatTip?.key === cellKey;
                    return (
                      <g key={cellKey}
                        onMouseEnter={() => { if (!day.isFuture) setHeatTip({ key: cellKey, ds: day.ds, count: day.count }); }}
                        onMouseLeave={() => setHeatTip(null)}
                        style={{ cursor: day.isFuture ? "default" : "pointer" }}>
                        <rect x={x} y={y} width={CELL} height={CELL} rx={2}
                          fill={bg}
                          stroke={isHovered ? C.text : day.isToday ? C.goldMid : day.isFuture ? C.divider : "none"}
                          strokeWidth={isHovered ? 2 : day.isToday ? 1.5 : 0.5}
                        />
                        {!day.isFuture && day.count > 0 && (
                          <text x={x + CELL / 2} y={y + CELL / 2 + 4}
                            textAnchor="middle" fontSize="11" fontWeight="700"
                            fill={day.count > 8 ? "#fff" : C.textDim} fontFamily="'Inter', sans-serif"
                            style={{ pointerEvents: "none" }}>
                            {day.count}
                          </text>
                        )}
                      </g>
                    );
                  })
                )}
              </svg>
              {/* Tooltip hover */}
              {heatTip && (
                <div style={{ marginTop: "0.3rem", fontSize: "0.62rem", color: C.textDim, fontFamily: "'Inter', sans-serif", textAlign: "right", minHeight: "1rem" }}>
                  {heatTip.ds.split("-").reverse().join("/")} · {heatTip.count === 1 ? "1 revisão" : `${heatTip.count} revisões`}
                </div>
              )}
              {!heatTip && <div style={{ minHeight: "1rem", marginTop: "0.3rem" }} />}
              {/* Legenda */}
              <div style={{ display: "flex", alignItems: "center", gap: "4px", marginTop: "0.1rem", justifyContent: "flex-end" }}>
                <span style={{ fontSize: "0.6rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginRight: "2px" }}>Menos</span>
                {[C.heatmapEmpty, C.gold+"66", C.goldMid+"aa", C.goldMid, C.green].map((bg, i) => (
                  <div key={i} style={{ width: "12px", height: "12px", borderRadius: "2px", background: bg }} />
                ))}
                <span style={{ fontSize: "0.6rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginLeft: "2px" }}>Mais</span>
              </div>
            </div>
          </div>
        );

        // ── AGENDA: hoje + 6 próximos dias ───────────────────────────────────
        const listaRevisoes = revisoes || [];
        const revisoesMap = {};
        listaRevisoes.forEach(r => {
          if (!revisoesMap[r.data]) revisoesMap[r.data] = [];
          revisoesMap[r.data].push(r);
        });

        // 7 dias: hoje (offset=0) até +6
        const dias = Array.from({ length: 7 }, (_, i) => {
          const d = new Date(); d.setDate(d.getDate() + i);
          const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
          return {
            ds, isToday: i === 0,
            weekDay: ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"][d.getDay()],
            dayNum: d.getDate(),
          };
        });

        const srsMap = {};
        cards.forEach(c => {
          if (!c.nextReview) return;
          if (!srsMap[c.nextReview]) srsMap[c.nextReview] = { fail: 0, hard: 0, good: 0, easy: 0, total: 0 };
          const lastKey = c.reviewHistory?.length ? c.reviewHistory[c.reviewHistory.length - 1].key : "fail";
          if (srsMap[c.nextReview][lastKey] !== undefined) srsMap[c.nextReview][lastKey]++;
          srsMap[c.nextReview].total++;
        });

        const RATING_COLORS = { fail: "#ff0008", hard: "#ba8404", good: "#259404", easy: "#0011ff" };
        const RATING_LABELS = { fail: "Errei", hard: "Difícil", good: "Média", easy: "Fácil" };

        const handleAddRevisao = () => {
          if (!novaRevisao.texto.trim() || !novaRevisao.data) return;
          const nova = { id: mkId(), texto: novaRevisao.texto.trim(), data: novaRevisao.data, concluida: false, tipo: "manual" };
          onRevisoesChange([...listaRevisoes, nova]);
          setNovaRevisao({ texto: "", data: todayLocal() });
        };
        const handleToggleRevisao = (id) => onRevisoesChange(listaRevisoes.map(r => r.id === id ? { ...r, concluida: !r.concluida } : r));
        const handleDeleteRevisao  = (id) => onRevisoesChange(listaRevisoes.filter(r => r.id !== id));
        const handleIniciarSRS = (ds, srs) => {
          const cardsDodia = cards.filter(c => c.nextReview === ds);
          setRevisaoSRSModal({ ds, cards: cardsDodia, total: srs.total });
          setSrsQtd(Math.min(srs.total, 10));
        };

        const agendaBlock = (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, overflow: "hidden", display: "flex", flexDirection: "column" }}>
            {/* Cabeçalho */}
            <div style={{ padding: "0.5rem 1rem", borderBottom: `1px solid ${C.divider}`, background: C.surface }}>
              <label style={{ ...secLbl, marginBottom: 0 }}>Agenda da semana</label>
            </div>
            {/* Formulário lembrete */}
            <div style={{ padding: "0.6rem 1rem", borderBottom: `1px solid ${C.divider}`, display: "flex", gap: "0.5rem", alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 180px" }}>
                <div style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "0.2rem" }}>Lembrete</div>
                <input value={novaRevisao.texto}
                  onChange={e => setNovaRevisao(p => ({ ...p, texto: e.target.value }))}
                  onKeyDown={e => { if (e.key === "Enter") handleAddRevisao(); }}
                  placeholder="Ex: Rever Direito Civil"
                  style={{ width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.4rem 0.65rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "10px", boxSizing: "border-box" }} />
              </div>
              <div style={{ flex: "0 0 auto" }}>
                <div style={{ fontSize: "0.52rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "0.2rem" }}>Data</div>
                <input type="date" value={novaRevisao.data}
                  onChange={e => setNovaRevisao(p => ({ ...p, data: e.target.value }))}
                  style={{ background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.4rem 0.65rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "10px", colorScheme: "auto" }} />
              </div>
              <button onClick={handleAddRevisao} disabled={!novaRevisao.texto.trim()}
                style={{ height: "34px", padding: "0 1rem", background: novaRevisao.texto.trim() ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.divider, color: novaRevisao.texto.trim() ? "#fff" : C.textFaint, border: "none", borderRadius: "10px", fontSize: "0.74rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: novaRevisao.texto.trim() ? "pointer" : "not-allowed", whiteSpace: "nowrap" }}>
                + Add
              </button>
            </div>
            {/* 7 dias — desktop: linha horizontal, mobile: coluna */}
            <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "repeat(7, 1fr)", flex: 1 }}>
              {dias.map((dia, di) => {
                const srs     = srsMap[dia.ds];
                const manuais = revisoesMap[dia.ds] || [];
                const hasContent = (srs && srs.total > 0) || manuais.length > 0;
                return (
                  <div key={dia.ds} style={{
                    borderRight:  !isMobile && di < 6 ? `1px solid ${C.divider}` : "none",
                    borderBottom: isMobile  && di < 6 ? `1px solid ${C.divider}` : "none",
                    padding: "0.65rem 0.6rem 0",
                    background: dia.isToday ? C.surface : "transparent",
                    display: "flex", flexDirection: "column", minHeight: isMobile ? undefined : "160px",
                  }}>
                    {/* Cabeçalho do dia */}
                    <div style={{ marginBottom: "0.45rem", display: "flex", alignItems: "baseline", gap: "0.3rem", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "1.2rem", fontWeight: "bold", lineHeight: 1, color: dia.isToday ? C.goldMid : C.text, fontFamily: "'Inter', sans-serif" }}>{dia.dayNum}</span>
                      <span style={{ fontSize: "0.62rem", color: dia.isToday ? C.goldMid : C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: dia.isToday ? "bold" : "normal" }}>{dia.weekDay}</span>
                      {dia.isToday && <span style={{ fontSize: "0.48rem", background: C.goldMid, color: "#fff", borderRadius: "3px", padding: "0.05rem 0.28rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginLeft: "auto" }}>hoje</span>}
                    </div>

                    {/* Linha separadora minimalista */}
                    {srs && srs.total > 0 && (
                      <div style={{ height: "1px", background: C.divider, opacity: 0.5, margin: "0 -0.6rem 0.4rem" }} />
                    )}
                    {/* Badges SRS — quadrados com número, máx 2 por linha, centralizados */}
                    {srs && srs.total > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", marginBottom: "0.3rem" }}>
                          {["fail","hard","good","easy"].filter(k => srs[k] > 0).map(k => (
                            <div key={k}
                              title={RATING_LABELS[k]}
                              style={{ display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", background: RATING_COLORS[k]+"22", border: `1.5px solid ${RATING_COLORS[k]}55`, borderRadius: "8px", padding: "6px 4px", gap: "2px" }}>
                              <span style={{ fontSize: "0.88rem", color: RATING_COLORS[k], fontFamily: "'Inter', sans-serif", fontWeight: "bold", lineHeight: 1 }}>{srs[k]}</span>
                              <span style={{ fontSize: "0.42rem", color: RATING_COLORS[k], fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.06em", opacity: 0.8 }}>{RATING_LABELS[k]}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Lembretes manuais */}
                    {manuais.map(r => (
                      <div key={r.id} style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.25rem", background: C.surface, border: `1px solid ${C.divider}`, borderRadius: "10px", padding: "0.3rem 0.45rem" }}>
                        <button onClick={() => handleToggleRevisao(r.id)}
                          aria-label={r.concluida ? "Desmarcar" : "Concluir"}
                          style={{ width: "14px", height: "14px", minWidth: "14px", borderRadius: "3px", border: `1.5px solid ${r.concluida ? C.green : C.border}`, background: r.concluida ? C.green : "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          {r.concluida && <span style={{ fontSize: "0.5rem", color: "#fff", lineHeight: 1 }}>✓</span>}
                        </button>
                        <span style={{ flex: 1, fontSize: "0.68rem", color: r.concluida ? C.textFaint : C.text, fontFamily: "'Inter', sans-serif", textDecoration: r.concluida ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.texto}</span>
                        <button onClick={() => handleDeleteRevisao(r.id)}
                          aria-label="Excluir"
                          style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.7rem", lineHeight: 1, padding: 0, opacity: 0.5, flexShrink: 0 }}>✕</button>
                      </div>
                    ))}

                    {!hasContent && (
                      <div style={{ fontSize: "0.56rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center", opacity: 0.5, flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>—</div>
                    )}
                    {/* Botão revisar — fixo no rodapé da coluna */}
                    {srs && srs.total > 0 && (
                      <div style={{ marginTop: "auto" }}>
                        <div style={{ height: "1px", background: C.divider, opacity: 0.5, margin: "0 -0.6rem" }} />
                        <button onClick={() => handleIniciarSRS(dia.ds, srs)}
                          style={{ width: "100%", background: "transparent", border: "none", color: C.goldMid, padding: "0.5rem 0", fontSize: "0.68rem", fontFamily: "'Lora', Georgia, serif", cursor: "pointer", textAlign: "center", fontWeight: "bold", letterSpacing: "0.05em" }}>
                          ▶ Revisar {srs.total}
                        </button>
                      </div>
                    )}
                    {!srs && <div style={{ height: "0.65rem" }} />}
                  </div>
                );
              })}
            </div>
          </div>
        );

        return (
          <>
            {/* Modal SRS */}
            {revisaoSRSModal && (
              <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 900, padding: "1rem" }}
                onClick={() => setRevisaoSRSModal(null)}>
                <div onClick={e => e.stopPropagation()} style={{ background: C.bg, border: `1px solid ${C.borderStrong}`, borderRadius: "16px", padding: "1.4rem", maxWidth: "340px", width: "100%", boxShadow: C.shadowCard }}>
                  <div style={{ fontSize: "0.92rem", color: C.text, marginBottom: "0.25rem" }}>Iniciar revisão</div>
                  <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginBottom: "1.1rem" }}>
                    {revisaoSRSModal.total} card{revisaoSRSModal.total !== 1 ? "s" : ""} agendado{revisaoSRSModal.total !== 1 ? "s" : ""} para {revisaoSRSModal.ds.split("-").reverse().join("/")}
                  </div>
                  <label style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", display: "block", marginBottom: "0.35rem" }}>Quantos revisar?</label>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginBottom: "1.1rem" }}>
                    <input type="range" min={1} max={revisaoSRSModal.total} value={srsQtd}
                      onChange={e => setSrsQtd(Number(e.target.value))} style={{ flex: 1 }} />
                    <span style={{ fontSize: "1rem", fontWeight: "bold", color: C.goldMid, fontFamily: "'Inter', sans-serif", minWidth: "32px", textAlign: "right" }}>{srsQtd}</span>
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button onClick={() => setRevisaoSRSModal(null)} style={{ flex: 1, background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.55rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "10px" }}>Cancelar</button>
                    <button onClick={() => {
                      const pool = revisaoSRSModal.cards.slice(0, srsQtd);
                      setRevisaoSRSModal(null);
                      if (pool.length > 0 && typeof onRevisoesChange === "function") {
                        onRevisoesChange([...listaRevisoes, { _srsSession: true, cardIds: pool.map(c => c.id), id: "_srs_tmp" }]);
                      }
                    }} style={{ flex: 1, background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, border: "none", color: "#fff", padding: "0.55rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: "pointer", borderRadius: "10px" }}>
                      ▶ Iniciar
                    </button>
                  </div>
                </div>
              </div>
            )}
            {/* Desktop: lado a lado 50/50 | Mobile: coluna */}
            <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "1fr 1fr", gap: "0.65rem" }}>
              {heatmapBlock}
              {agendaBlock}
            </div>
          </>
        );
      })()}

    </div>
  );
});

export default StatsView;
