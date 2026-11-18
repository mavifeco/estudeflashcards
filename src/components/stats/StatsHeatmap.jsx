import { memo } from "react";

const CELL = 28;
const GAP = 3;
const NUM_WEEKS = 20;
const DAY_NAMES = ["D", "S", "T", "Q", "Q", "S", "S"];
const MONTH_NAMES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const StatsHeatmap = memo(({
  statsActivityByDay,
  todayStr,
  C,
  secLbl,
  heatTip,
  setHeatTip,
}) => {
  const countMap = statsActivityByDay || {};

  const endDay = new Date(todayStr + "T12:00:00");
  const startDay = new Date(endDay);
  startDay.setDate(startDay.getDate() - (NUM_WEEKS * 7 - 1));
  startDay.setDate(startDay.getDate() - startDay.getDay()); // alinha ao domingo

  const weeks = [];
  const cursor = new Date(startDay);
  while (cursor <= endDay) {
    const week = [];
    for (let d = 0; d < 7; d++) {
      const ds = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
      week.push({ ds, count: countMap[ds] || 0, isToday: ds === todayStr, isFuture: ds > todayStr });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }

  const cutoff30 = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();

  let total30 = 0;
  let bestDay = 0;
  Object.entries(countMap).forEach(([dt, cnt]) => {
    if (dt >= cutoff30) {
      total30 += cnt;
      if (cnt > bestDay) bestDay = cnt;
    }
  });
  const avg30 = Math.round(total30 / 30);

  const getColor = (count, isFuture) => {
    if (isFuture) return "transparent";
    if (count === 0) return C.heatmapEmpty;
    if (count <= 3) return C.gold + "66";
    if (count <= 8) return C.goldMid + "aa";
    if (count <= 15) return C.goldMid;
    return C.green;
  };

  const monthLabels = weeks.map((wk, wi) => {
    const first = wk.find((d) => !d.isFuture);
    if (!first) return "";
    const mo = first.ds.slice(0, 7);
    const prev = wi > 0 ? weeks[wi - 1].find((d) => !d.isFuture) : null;
    return (!prev || prev.ds.slice(0, 7) !== mo) ? MONTH_NAMES[new Date(first.ds + "T12:00:00").getMonth()] : "";
  });

  const svgW = 20 + weeks.length * (CELL + GAP);
  const svgH = 16 + 7 * (CELL + GAP);

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, overflow: "hidden" }}>
      {/* Cabeçalho */}
      <div style={{ padding: "0.5rem 1rem", borderBottom: `1px solid ${C.divider}`, background: C.surface }}>
        <label style={{ ...secLbl, marginBottom: 0 }}>Atividade (140 dias)</label>
      </div>

      {/* 3 stats rápidos */}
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

      {/* Grid SVG */}
      <div style={{ padding: "0.7rem 0.9rem" }}>
        <svg viewBox={`0 0 ${svgW} ${svgH}`} width="100%" height="auto" style={{ display: "block" }}>
          {weeks.map((_, wi) => monthLabels[wi] ? (
            <text key={`m${wi}`} x={20 + wi * (CELL + GAP) + CELL / 2} y={12} textAnchor="middle" fontSize="11" fill={C.textFaint} fontFamily="'Inter', sans-serif">
              {monthLabels[wi]}
            </text>
          ) : null)}

          {DAY_NAMES.map((dn, di) => di % 2 === 0 ? (
            <text key={`d${di}`} x={16} y={16 + di * (CELL + GAP) + CELL / 2 + 4} textAnchor="end" fontSize="11" fill={C.textFaint} fontFamily="'Inter', sans-serif">
              {dn}
            </text>
          ) : null)}

          {weeks.map((wk, wi) =>
            wk.map((day, di) => {
              const x = 20 + wi * (CELL + GAP);
              const y = 16 + di * (CELL + GAP);
              const bg = getColor(day.count, day.isFuture);
              const cellKey = `${wi}-${di}`;
              const isHovered = heatTip?.key === cellKey;
              return (
                <g
                  key={cellKey}
                  role={!day.isFuture ? "button" : undefined}
                  tabIndex={!day.isFuture ? 0 : undefined}
                  aria-label={!day.isFuture ? `${day.ds.split("-").reverse().join("/")}: ${day.count} revisões` : undefined}
                  onMouseEnter={() => { if (!day.isFuture) setHeatTip({ key: cellKey, ds: day.ds, count: day.count }); }}
                  onMouseLeave={() => setHeatTip(null)}
                  onClick={() => {
                    if (!day.isFuture) {
                      setHeatTip((prev) => (prev?.key === cellKey ? null : { key: cellKey, ds: day.ds, count: day.count }));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (!day.isFuture && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      setHeatTip((prev) => (prev?.key === cellKey ? null : { key: cellKey, ds: day.ds, count: day.count }));
                    }
                  }}
                  style={{ cursor: day.isFuture ? "default" : "pointer" }}
                >
                  <rect
                    x={x}
                    y={y}
                    width={CELL}
                    height={CELL}
                    rx={2}
                    fill={bg}
                    stroke={isHovered ? C.text : day.isToday ? C.goldMid : day.isFuture ? C.divider : "none"}
                    strokeWidth={isHovered ? 2 : day.isToday ? 1.5 : 0.5}
                  />
                  {!day.isFuture && day.count > 0 && (
                    <text
                      x={x + CELL / 2}
                      y={y + CELL / 2 + 4}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="700"
                      fill={day.count > 8 ? "#fff" : C.textDim}
                      fontFamily="'Inter', sans-serif"
                      style={{ pointerEvents: "none" }}
                    >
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
          {[C.heatmapEmpty, C.gold + "66", C.goldMid + "aa", C.goldMid, C.green].map((bg, i) => (
            <div key={i} style={{ width: "12px", height: "12px", borderRadius: "2px", background: bg }} />
          ))}
          <span style={{ fontSize: "0.6rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginLeft: "2px" }}>Mais</span>
        </div>
      </div>
    </div>
  );
});

export default StatsHeatmap;
