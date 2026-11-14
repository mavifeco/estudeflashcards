import { useMemo } from "react";
import Icons from "../Icons.jsx";

export default function NavTabs({ activeTab, setActiveTab, cardsLength, isMobile, C }) {
  const tabs = useMemo(() => [
    { key: "cards", label: `Cards (${cardsLength})`, shortLabel: `Cards (${cardsLength})`, icon: Icons.BookOpen },
    { key: "estudar", label: "Estudar", shortLabel: "Estudar", icon: Icons.Play },
    { key: "stats", label: "Estatísticas", shortLabel: "Estatísticas", icon: Icons.Target },
  ], [cardsLength]);

  // Navegação mobile: Barra fixa inferior (Bottom Navigation - StageShow Craft)
  if (isMobile) {
    return (
      <nav
        role="tablist"
        aria-label="Navegação Principal"
        style={{
          position: "fixed",
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 850,
          background: C.surface,
          borderTop: `1px solid ${C.divider}`,
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          paddingBottom: "max(env(safe-area-inset-bottom), 6px)",
          paddingTop: "5px",
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          boxShadow: "0 -4px 24px rgba(0, 0, 0, 0.08)",
        }}
      >
        {tabs.map((tab) => {
          const act = activeTab === tab.key;
          const IconComp = tab.icon;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              role="tab"
              aria-selected={act}
              className="btn-press"
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "3px",
                minHeight: "48px",
                padding: "4px 8px",
                border: "none",
                background: "transparent",
                cursor: "pointer",
                color: act ? C.goldMid : C.textDim,
                transition: "color 0.16s cubic-bezier(0.16, 1, 0.3, 1), transform 0.15s cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              <div style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "3px 16px",
                borderRadius: "16px",
                background: act ? `${C.goldMid}22` : "transparent",
                border: act ? `1px solid ${C.goldMid}35` : "1px solid transparent",
                transition: "all 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
              }}>
                <IconComp color={act ? C.goldMid : C.textDim} size={18} />
              </div>
              <span style={{
                fontSize: "0.68rem",
                fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
                fontVariantNumeric: "tabular-nums",
                fontWeight: act ? 700 : 500,
                letterSpacing: "0.02em",
                whiteSpace: "nowrap",
              }}>
                {tab.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>
    );
  }

  // Navegação desktop: Abas clássicas no topo
  return (
    <nav
      role="tablist"
      aria-label="Navegação Principal"
      style={{
        display: "flex",
        borderBottom: `1px solid ${C.divider}`,
        padding: "0 1.75rem",
        background: C.surface,
        gap: "0.5rem",
        boxShadow: C.shadowSm,
      }}
    >
      {tabs.map((tab) => {
        const act = activeTab === tab.key;
        return (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            role="tab"
            aria-selected={act}
            className="btn-press"
            style={{
              background: act ? `${C.gold}14` : "transparent",
              border: "none",
              padding: "0.75rem 1.25rem",
              fontSize: "0.72rem",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              fontVariantNumeric: "tabular-nums",
              cursor: "pointer",
              color: act ? C.gold : C.textDim,
              borderBottom: act ? `2.5px solid ${C.goldMid}` : "2.5px solid transparent",
              borderRadius: "8px 8px 0 0",
              marginBottom: "-1px",
              whiteSpace: "nowrap",
              fontWeight: act ? 600 : 500,
              transition: "all 0.18s cubic-bezier(0.16, 1, 0.3, 1)",
            }}
          >
            {tab.label}
          </button>
        );
      })}
    </nav>
  );
}
