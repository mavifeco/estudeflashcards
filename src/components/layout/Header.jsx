import { useMemo } from "react";
import Icons from "../Icons.jsx";
import BalancaIcon from "../ui/BalancaIcon.jsx";

export default function Header({ isMobile, C, canAccessBeta, archived, setShowArchive, setShowConta, dark, toggleDark }) {
  const hdrBtnSt = useMemo(() => ({
    background: "none",
    border: `1px solid ${C.border}`,
    color: C.textFaint,
    padding: "0.32rem 0.5rem",
    cursor: "pointer",
    borderRadius: "10px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "border-color 0.2s, background 0.2s",
  }), [C]);

  return (
      <header style={{ padding: isMobile ? "0.75rem 1rem" : "0.9rem 1.6rem", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem", background: C.surface, backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <BalancaIcon color={C.goldMid} size={isMobile ? 28 : 34} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <h1 style={{ margin: 0, fontSize: isMobile ? "0.95rem" : "1.1rem", fontWeight: 600, color: C.text, fontFamily: "'Lora', Georgia, serif", display: 'inline-flex', alignItems: 'center' }}>Flashcards Jurídicos</h1>
            {canAccessBeta && (
              <span style={{ display: "inline-flex", alignItems: "center", marginLeft: "0.25rem", padding: "0.06rem 0.5rem", borderRadius: "999px", fontSize: isMobile ? "0.48rem" : "0.56rem", fontFamily: "'Inter', sans-serif", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.goldMid, border: `1px solid ${C.goldMid}55`, background: `${C.goldLight}22` }}>
                BETA
              </span>
            )}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
          <button onClick={() => setShowArchive(true)} style={{ ...hdrBtnSt, position: "relative" }} aria-label="Arquivo">
            <Icons.Archive color={C.textFaint} size={16} />
            {archived.length > 0 && (
              <span style={{ position: "absolute", top: "-5px", right: "-5px", background: C.goldMid, color: "#fff", fontSize: "0.48rem", borderRadius: "50%", width: "15px", height: "15px", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Inter', sans-serif", fontWeight: 700 }}>{archived.length}</span>
            )}
          </button>
          <button onClick={() => setShowConta(true)} title="Minha Conta" aria-label="Minha Conta" style={hdrBtnSt}>
            <Icons.User color={C.textFaint} size={16} />
          </button>
          <button onClick={toggleDark} title={dark === 'light' ? 'Modo escuro' : dark === 'dark' ? 'Modo AMOLED' : 'Modo claro'} aria-label="Alternar tema" style={hdrBtnSt}>
            {dark === 'amoled'
              ? <Icons.Sun  color={C.textFaint} size={16} />
              : dark === 'dark'
              ? <Icons.Star color={C.textFaint} size={16} />
              : <Icons.Moon color={C.textFaint} size={16} />
            }
          </button>
        </div>
      </header>
  );
}
