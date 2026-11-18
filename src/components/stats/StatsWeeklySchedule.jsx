import { memo } from "react";
import { mkId, todayLocal, isDue } from "../../utils/appCore.js";

const RATING_LABELS = { fail: "Errei", hard: "Difícil", good: "Média", easy: "Fácil" };

const StatsWeeklySchedule = memo(({
  cards,
  revisoes,
  onRevisoesChange,
  isMobile,
  C,
  secLbl,
  revisaoSRSModal,
  setRevisaoSRSModal,
  srsQtd,
  setSrsQtd,
  novaRevisao,
  setNovaRevisao,
}) => {
  const isDarkTheme = C.bg === "#000000" || C.bg === "#1a1a18";
  const ratingColors = {
    fail: C.red,
    hard: C.goldMid,
    good: C.green,
    easy: isDarkTheme ? "#60A5FA" : "#1A56B0",
  };

  const todayStr = todayLocal();
  const listaRevisoes = revisoes || [];
  const revisoesMap = {};
  listaRevisoes.forEach((r) => {
    if (!revisoesMap[r.data]) revisoesMap[r.data] = [];
    revisoesMap[r.data].push(r);
  });

  // 7 dias: hoje (offset=0) até +6
  const dias = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return {
      ds,
      isToday: i === 0,
      weekDay: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][d.getDay()],
      dayNum: d.getDate(),
    };
  });

  // Cards atrasados ou novos sem nextReview entram no dia de hoje (isDue)
  const srsMap = {};
  cards.forEach((c) => {
    const targetDay = isDue(c) ? todayStr : c.nextReview;
    if (!targetDay) return;
    if (!srsMap[targetDay]) srsMap[targetDay] = { fail: 0, hard: 0, good: 0, easy: 0, total: 0 };
    const lastKey = c.reviewHistory?.length ? c.reviewHistory[c.reviewHistory.length - 1].key : "fail";
    if (srsMap[targetDay][lastKey] !== undefined) srsMap[targetDay][lastKey]++;
    srsMap[targetDay].total++;
  });

  const handleAddRevisao = () => {
    if (!novaRevisao.texto.trim() || !novaRevisao.data) return;
    const nova = { id: mkId(), texto: novaRevisao.texto.trim(), data: novaRevisao.data, concluida: false, tipo: "manual" };
    onRevisoesChange([...listaRevisoes, nova]);
    setNovaRevisao({ texto: "", data: todayLocal() });
  };

  const handleToggleRevisao = (id) => onRevisoesChange(listaRevisoes.map((r) => (r.id === id ? { ...r, concluida: !r.concluida } : r)));
  const handleDeleteRevisao = (id) => onRevisoesChange(listaRevisoes.filter((r) => r.id !== id));
  const handleIniciarSRS = (ds, srs) => {
    const cardsDodia = ds === todayStr
      ? cards.filter(isDue)
      : cards.filter((c) => c.nextReview === ds);
    setRevisaoSRSModal({ ds, cards: cardsDodia, total: srs.total });
    setSrsQtd(Math.min(srs.total, 10));
  };

  return (
    <>
      {revisaoSRSModal && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 900, padding: "1rem" }}
          onClick={() => setRevisaoSRSModal(null)}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.bg, border: `1px solid ${C.borderStrong}`, borderRadius: "16px", padding: "1.4rem", maxWidth: "340px", width: "100%", boxShadow: C.shadowCard }}>
            <div style={{ fontSize: "0.92rem", color: C.text, marginBottom: "0.25rem" }}>Iniciar revisão</div>
            <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginBottom: "1.1rem" }}>
              {revisaoSRSModal.total} card{revisaoSRSModal.total !== 1 ? "s" : ""} agendado{revisaoSRSModal.total !== 1 ? "s" : ""} para {revisaoSRSModal.ds.split("-").reverse().join("/")}
            </div>
            <label style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", display: "block", marginBottom: "0.35rem" }}>Quantos revisar?</label>
            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginBottom: "1.1rem" }}>
              <input type="range" min={1} max={revisaoSRSModal.total} value={srsQtd} onChange={(e) => setSrsQtd(Number(e.target.value))} style={{ flex: 1 }} />
              <span style={{ fontSize: "1rem", fontWeight: "bold", color: C.goldMid, fontFamily: "'Inter', sans-serif", fontVariantNumeric: "tabular-nums", minWidth: "32px", textAlign: "right" }}>{srsQtd}</span>
            </div>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button type="button" onClick={() => setRevisaoSRSModal(null)} style={{ flex: 1, minHeight: "42px", background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.55rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "10px" }}>Cancelar</button>
              <button
                type="button"
                onClick={() => {
                  const pool = revisaoSRSModal.cards.slice(0, srsQtd);
                  setRevisaoSRSModal(null);
                  if (pool.length > 0 && typeof onRevisoesChange === "function") {
                    onRevisoesChange([...listaRevisoes, { _srsSession: true, cardIds: pool.map((c) => c.id), id: "_srs_tmp" }]);
                  }
                }}
                style={{ flex: 1, minHeight: "42px", background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, border: "none", color: "#fff", padding: "0.55rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: "pointer", borderRadius: "10px" }}
              >
                ▶ Iniciar
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        {/* Cabeçalho */}
        <div style={{ padding: "0.5rem 1rem", borderBottom: `1px solid ${C.divider}`, background: C.surface }}>
          <label style={{ ...secLbl, marginBottom: 0 }}>Agenda da semana</label>
        </div>

        {/* Formulário lembrete */}
        <div style={{ padding: "0.6rem 1rem", borderBottom: `1px solid ${C.divider}`, display: "flex", gap: "0.5rem", alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 180px" }}>
            <div style={{ fontSize: "0.54rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "0.2rem" }}>Lembrete</div>
            <input
              value={novaRevisao.texto}
              onChange={(e) => setNovaRevisao((p) => ({ ...p, texto: e.target.value }))}
              onKeyDown={(e) => { if (e.key === "Enter") handleAddRevisao(); }}
              placeholder="Ex: Rever Direito Civil"
              style={{ width: "100%", minHeight: "38px", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.4rem 0.65rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "10px", boxSizing: "border-box" }}
            />
          </div>
          <div style={{ flex: "0 0 auto" }}>
            <div style={{ fontSize: "0.54rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "0.2rem" }}>Data</div>
            <input
              type="date"
              value={novaRevisao.data}
              onChange={(e) => setNovaRevisao((p) => ({ ...p, data: e.target.value }))}
              style={{ minHeight: "38px", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.4rem 0.65rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "10px", colorScheme: isDarkTheme ? "dark" : "light" }}
            />
          </div>
          <button
            type="button"
            onClick={handleAddRevisao}
            disabled={!novaRevisao.texto.trim()}
            style={{ minHeight: "38px", padding: "0 1rem", background: novaRevisao.texto.trim() ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.divider, color: novaRevisao.texto.trim() ? "#fff" : C.textFaint, border: "none", borderRadius: "10px", fontSize: "0.74rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: novaRevisao.texto.trim() ? "pointer" : "not-allowed", whiteSpace: "nowrap" }}
          >
            + Add
          </button>
        </div>

        {/* 7 dias — desktop: linha horizontal, mobile: coluna */}
        <div style={{ display: isMobile ? "flex" : "grid", flexDirection: isMobile ? "column" : undefined, gridTemplateColumns: isMobile ? undefined : "repeat(7, 1fr)", flex: 1 }}>
          {dias.map((dia, di) => {
            const srs = srsMap[dia.ds];
            const manuais = revisoesMap[dia.ds] || [];
            const hasContent = (srs && srs.total > 0) || manuais.length > 0;
            return (
              <div
                key={dia.ds}
                style={{
                  borderRight: !isMobile && di < 6 ? `1px solid ${C.divider}` : "none",
                  borderBottom: isMobile && di < 6 ? `1px solid ${C.divider}` : "none",
                  padding: "0.65rem 0.6rem 0",
                  background: dia.isToday ? C.surface : "transparent",
                  display: "flex",
                  flexDirection: "column",
                  minHeight: isMobile ? undefined : "160px",
                }}
              >
                {/* Cabeçalho do dia */}
                <div style={{ marginBottom: "0.45rem", display: "flex", alignItems: "baseline", gap: "0.3rem", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "1.2rem", fontWeight: "bold", lineHeight: 1, color: dia.isToday ? C.goldMid : C.text, fontFamily: "'Inter', sans-serif", fontVariantNumeric: "tabular-nums" }}>{dia.dayNum}</span>
                  <span style={{ fontSize: "0.62rem", color: dia.isToday ? C.goldMid : C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: dia.isToday ? "bold" : "normal" }}>{dia.weekDay}</span>
                  {dia.isToday && <span style={{ fontSize: "0.48rem", background: C.goldMid, color: "#fff", borderRadius: "3px", padding: "0.05rem 0.28rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginLeft: "auto" }}>hoje</span>}
                </div>

                {srs && srs.total > 0 && (
                  <div style={{ height: "1px", background: C.divider, opacity: 0.5, margin: "0 -0.6rem 0.4rem" }} />
                )}

                {srs && srs.total > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", marginBottom: "0.3rem" }}>
                      {["fail", "hard", "good", "easy"].filter((k) => srs[k] > 0).map((k) => (
                        <div
                          key={k}
                          title={RATING_LABELS[k]}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            flexDirection: "column",
                            background: ratingColors[k] + "22",
                            border: `1.5px solid ${ratingColors[k]}66`,
                            borderRadius: "8px",
                            padding: "6px 4px",
                            gap: "2px",
                          }}
                        >
                          <span style={{ fontSize: "0.88rem", color: ratingColors[k], fontFamily: "'Inter', sans-serif", fontVariantNumeric: "tabular-nums", fontWeight: "bold", lineHeight: 1 }}>{srs[k]}</span>
                          <span style={{ fontSize: "0.46rem", color: ratingColors[k], fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 600 }}>{RATING_LABELS[k]}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {manuais.map((r) => (
                  <div key={r.id} style={{ display: "flex", alignItems: "center", gap: "0.35rem", marginBottom: "0.25rem", background: C.surface, border: `1px solid ${C.divider}`, borderRadius: "10px", padding: "0.2rem 0.35rem" }}>
                    <button
                      type="button"
                      onClick={() => handleToggleRevisao(r.id)}
                      aria-label={r.concluida ? "Desmarcar lembrete" : "Concluir lembrete"}
                      style={{
                        minWidth: "28px",
                        minHeight: "28px",
                        padding: 0,
                        background: "transparent",
                        border: "none",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <span style={{ width: "16px", height: "16px", borderRadius: "4px", border: `1.5px solid ${r.concluida ? C.green : C.border}`, background: r.concluida ? C.green : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {r.concluida && <span style={{ fontSize: "0.55rem", color: "#fff", lineHeight: 1 }}>✓</span>}
                      </span>
                    </button>
                    <span style={{ flex: 1, fontSize: "0.68rem", color: r.concluida ? C.textFaint : C.text, fontFamily: "'Inter', sans-serif", textDecoration: r.concluida ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.texto}</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteRevisao(r.id)}
                      aria-label="Excluir lembrete"
                      style={{ background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: "0.75rem", lineHeight: 1, minWidth: "28px", minHeight: "28px", padding: 0, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}
                    >✕</button>
                  </div>
                ))}

                {!hasContent && (
                  <div style={{ fontSize: "0.56rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center", opacity: 0.5, flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>—</div>
                )}

                {srs && srs.total > 0 && (
                  <div style={{ marginTop: "auto" }}>
                    <div style={{ height: "1px", background: C.divider, opacity: 0.5, margin: "0 -0.6rem" }} />
                    <button
                      type="button"
                      onClick={() => handleIniciarSRS(dia.ds, srs)}
                      style={{ width: "100%", minHeight: "38px", background: "transparent", border: "none", color: C.goldMid, padding: "0.45rem 0", fontSize: "0.7rem", fontFamily: "'Lora', Georgia, serif", cursor: "pointer", textAlign: "center", fontWeight: "bold", letterSpacing: "0.04em" }}
                    >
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
    </>
  );
});

export default StatsWeeklySchedule;
