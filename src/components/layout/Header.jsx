import { useMemo } from "react";
import Icons from "../Icons.jsx";
import BalancaIcon from "../ui/BalancaIcon.jsx";

export default function Header({
  isMobile,
  C,
  canAccessBeta,
  archived,
  setShowArchive,
  setShowConta,
  dark,
  toggleDark,
  syncStatus = "synced",
  onManualSync,
  dailyGoal,
  todayReviewed,
}) {
  const hdrBtnSt = useMemo(() => ({
    background: "transparent",
    border: `1px solid ${C.border}`,
    color: C.textDim,
    width: "44px",
    height: "44px",
    minWidth: "44px",
    minHeight: "44px",
    cursor: "pointer",
    borderRadius: "12px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: C.shadowSm,
    transition: "all 0.16s cubic-bezier(0.16, 1, 0.3, 1)",
    position: "relative",
  }), [C]);

  const archiveLabel = archived.length > 0 ? `${archived.length} itens arquivados` : "Itens arquivados";
  const themeLabel = dark === 'light' ? 'Ativar modo escuro' : dark === 'dark' ? 'Ativar modo AMOLED' : 'Ativar modo claro';

  return (
    <header style={{
      padding: isMobile ? "0.65rem 1rem" : "0.85rem 1.75rem",
      borderBottom: `1px solid ${C.divider}`,
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "0.75rem",
      background: C.surface,
      backdropFilter: "blur(16px)",
      WebkitBackdropFilter: "blur(16px)",
      boxShadow: C.shadowSm,
      position: "sticky",
      top: 0,
      zIndex: 100,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: isMobile ? "0.6rem" : "0.85rem", minWidth: 0 }}>
        <BalancaIcon color={C.goldMid} size={isMobile ? 26 : 32} />
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{
              margin: 0,
              fontSize: "clamp(0.95rem, 2.5vw, 1.2rem)",
              fontWeight: 600,
              color: C.text,
              fontFamily: "'Lora', Georgia, serif",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              letterSpacing: "-0.01em",
              lineHeight: 1.15,
            }}>
              EstudeFlashcards
            </h1>
            <div style={{
              fontSize: isMobile ? "0.58rem" : "0.64rem",
              color: C.textDim,
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              letterSpacing: "0.04em",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              lineHeight: 1.1,
            }}>
              Concursos &amp; OAB
            </div>
          </div>
          {canAccessBeta && (
            <span style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "0.1rem 0.45rem",
              borderRadius: "999px",
              fontSize: isMobile ? "0.44rem" : "0.52rem",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: C.goldMid,
              border: `1px solid ${C.goldMid}44`,
              background: `${C.goldLight}18`,
              flexShrink: 0,
            }}>
              BETA
            </span>
          )}
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexShrink: 0 }}>
        {dailyGoal > 0 && typeof todayReviewed === "number" && (
          <div
            title={`Meta diária: ${todayReviewed} de ${dailyGoal} cards revisados hoje`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              padding: isMobile ? "0.22rem 0.45rem" : "0.3rem 0.65rem",
              borderRadius: "999px",
              fontSize: isMobile ? "0.62rem" : "0.72rem",
              fontFamily: "var(--font-ui, 'DM Sans', system-ui, sans-serif)",
              fontVariantNumeric: "tabular-nums",
              fontWeight: 600,
              background: todayReviewed >= dailyGoal ? `${C.green || "#10b981"}20` : `${C.gold}18`,
              color: todayReviewed >= dailyGoal ? (C.green || "#10b981") : C.goldMid,
              border: `1px solid ${todayReviewed >= dailyGoal ? (C.green || "#10b981") : C.goldMid}44`,
              marginRight: "2px",
            }}
          >
            <span>🎯</span>
            <span>{todayReviewed}/{dailyGoal}</span>
          </div>
        )}
        <button
          onClick={onManualSync}
          disabled={syncStatus === "syncing" || syncStatus === "offline"}
          className="btn-press"
          style={{
            ...hdrBtnSt,
            cursor: syncStatus === "syncing" || syncStatus === "offline" ? "default" : "pointer",
            opacity: syncStatus === "offline" ? 0.6 : 1,
          }}
          title={
            syncStatus === "syncing"
              ? "Sincronizando com a nuvem..."
              : syncStatus === "error"
              ? "Erro na sincronização (clique para tentar novamente)"
              : syncStatus === "offline"
              ? "Modo offline (sem internet)"
              : "Sincronizado na nuvem (clique para sincronizar)"
          }
          aria-label={
            syncStatus === "syncing"
              ? "Sincronizando"
              : syncStatus === "error"
              ? "Erro na sincronização"
              : syncStatus === "offline"
              ? "Modo offline"
              : "Sincronizado"
          }
        >
          {syncStatus === "syncing" ? (
            <span style={{ display: "inline-flex", animation: "spin 1s linear infinite" }}>
              <Icons.Sync color={C.goldMid || C.textDim} size={18} />
            </span>
          ) : syncStatus === "error" ? (
            <Icons.CloudOff color={C.red || "#ef4444"} size={18} />
          ) : syncStatus === "offline" ? (
            <Icons.CloudOff color={C.textDim} size={18} />
          ) : (
            <Icons.CloudCheck color={C.green || "#10b981"} size={18} />
          )}
        </button>

        <button
          onClick={() => setShowArchive(true)}
          className="btn-press"
          style={hdrBtnSt}
          aria-label={archiveLabel}
          title={archiveLabel}
        >
          <Icons.Archive color={C.textDim} size={18} />
          {archived.length > 0 && (
            <span
              title={archiveLabel}
              aria-label={archiveLabel}
              style={{
                position: "absolute",
                top: "3px",
                right: "3px",
                background: C.goldMid,
                color: "#fff",
                fontSize: "0.5rem",
                borderRadius: "50%",
                width: "16px",
                height: "16px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: "'Inter', sans-serif",
                fontWeight: 700,
                boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
              }}
            >
              {archived.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setShowConta(true)}
          title="Minha Conta"
          aria-label="Minha Conta"
          className="btn-press"
          style={hdrBtnSt}
        >
          <Icons.User color={C.textDim} size={18} />
        </button>

        <button
          onClick={toggleDark}
          title={themeLabel}
          aria-label={themeLabel}
          className="btn-press"
          style={hdrBtnSt}
        >
          {dark === 'amoled'
            ? <Icons.Sun  color={C.textDim} size={18} />
            : dark === 'dark'
            ? <Icons.Star color={C.textDim} size={18} />
            : <Icons.Moon color={C.textDim} size={18} />
          }
        </button>
      </div>
    </header>
  );
}
