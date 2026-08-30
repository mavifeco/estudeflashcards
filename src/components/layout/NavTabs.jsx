import { useCallback } from "react";

export default function NavTabs({ activeTab, setActiveTab, cardsLength, isMobile, C }) {
  const tabSt = useCallback((act) => ({
    background: act ? C.gold + "18" : "none",
    border: "none",
    padding: isMobile ? "0.65rem 0.6rem" : "0.72rem 1rem",
    fontSize: isMobile ? "0.65rem" : "0.67rem",
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    fontFamily: "'Inter', sans-serif",
    cursor: "pointer",
    color: act ? C.gold : C.textFaint,
    borderBottom: act ? `2px solid ${C.goldMid}` : "2px solid transparent",
    borderRadius: act ? "8px 8px 0 0" : "0",
    marginBottom: "-1px",
    whiteSpace: "nowrap",
    fontWeight: act ? 600 : 500,
    transition: "color 0.2s, border-color 0.2s, background 0.2s",
  }), [isMobile, C]);

  return (
      <nav style={{ display: "flex", borderBottom: `1px solid ${C.border}`, padding: `0 ${isMobile ? "0.3rem" : "1.2rem"}`, background: C.surface, overflowX: "auto" }}>
        {[["cards", `Cards (${cardsLength})`], ["estudar", "Estudar"], ["materiais", "Materiais"], ["stats", "Estatísticas"]].map(([key, label]) => (
          <button key={key} onClick={() => setActiveTab(key)} aria-selected={activeTab === key} role="tab" style={tabSt(activeTab === key)}>{label}</button>
        ))}
      </nav>
  );
}
