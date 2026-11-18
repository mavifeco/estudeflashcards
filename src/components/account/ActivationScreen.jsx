// src/components/account/ActivationScreen.jsx
import { useState, memo } from "react";
import apiClient from "../../api/client.js";

const ActivationScreen = memo(({ onActivated, onSkip, C }) => {
  const [step, setStep] = useState("choice"); // "choice" | "key"
  const [keyInput, setKeyInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);

  function handleInput(e) {
    const raw = e.target.value.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 30);
    setKeyInput(raw.match(/.{1,5}/g)?.join("-") ?? raw);
    setError(null);
  }

  async function handleActivate() {
    const clean = keyInput.trim();
    if (clean.length < 35) { setError("Chave incompleta. Verifique e tente novamente."); return; }
    setLoading(true); setError(null);
    try {
      const data = await apiClient.activateKey(clean);
      setSuccess(true);
      setTimeout(() => onActivated(data.type, data.limit, data.expiresAt, clean), 1200);
    } catch (err) {
      setError(err.data?.error || "Chave inválida.");
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100dvh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center", padding: "1.5rem" }}>
      <div style={{ width: "100%", maxWidth: "420px", display: "flex", flexDirection: "column", gap: "1.4rem" }}>

        {/* Marca */}
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "2rem", marginBottom: "0.35rem" }}>🃏</div>
          <div style={{ fontSize: "1.35rem", fontWeight: "bold", color: C.gold, fontFamily: "'Lora', Georgia, serif" }}>
            EstudeFlashcards
          </div>
          <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "var(--font-ui, 'Inter', sans-serif)", marginTop: "0.2rem" }}>
            Memorização estratégica para Concursos Públicos &amp; OAB
          </div>
        </div>

        {success ? (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "12px", padding: "2rem", textAlign: "center" }}>
            <div style={{ fontSize: "2rem", marginBottom: "0.6rem" }}>✓</div>
            <div style={{ fontSize: "0.9rem", color: C.green, fontFamily: "'Inter', sans-serif", fontWeight: "bold" }}>Plano ativado com sucesso!</div>
            <div style={{ fontSize: "0.72rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginTop: "0.3rem" }}>Carregando...</div>
          </div>
        ) : step === "choice" ? (
          /* ── Tela de escolha ── */
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div style={{ fontSize: "0.74rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center", marginBottom: "0.25rem" }}>
              Escolha como deseja estudar no EstudeFlashcards
            </div>

            {/* Opção Gratuita */}
            <button
              type="button"
              onClick={onSkip}
              style={{
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: "12px",
                padding: "1.1rem 1.2rem",
                minHeight: "44px",
                cursor: "pointer",
                textAlign: "left",
                display: "flex",
                flexDirection: "column",
                gap: "0.3rem",
                transition: "border-color 0.15s",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "0.88rem", color: C.text, fontFamily: "'Inter', sans-serif", fontWeight: "bold" }}>Plano Gratuito</span>
                <span style={{ fontSize: "0.68rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "999px", padding: "0.15rem 0.55rem" }}>Grátis</span>
              </div>
              <div style={{ fontSize: "0.72rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.5 }}>
                Criação manual e revisão espaçada ilimitadas para qualquer disciplina.<br />
                Gerador automático com IA: <strong style={{ color: C.text }}>3 vezes por dia.</strong>
              </div>
            </button>

            {/* Opção Premium */}
            <button
              type="button"
              onClick={() => setStep("key")}
              style={{
                background: `linear-gradient(135deg, ${C.card}, ${C.surface})`,
                border: `1.5px solid ${C.goldMid}`,
                borderRadius: "12px",
                padding: "1.1rem 1.2rem",
                minHeight: "44px",
                cursor: "pointer",
                textAlign: "left",
                display: "flex",
                flexDirection: "column",
                gap: "0.3rem",
                position: "relative",
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "0.88rem", color: C.gold, fontFamily: "'Inter', sans-serif", fontWeight: "bold" }}>Tenho uma Chave de Acesso</span>
                <span style={{ fontSize: "0.68rem", color: "#fff", fontFamily: "'Inter', sans-serif", background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, borderRadius: "999px", padding: "0.15rem 0.55rem" }}>Premium / Parceiro</span>
              </div>
              <div style={{ fontSize: "0.72rem", color: C.textDim, fontFamily: "'Inter', sans-serif", lineHeight: 1.5 }}>
                Criação manual e revisão espaçada ilimitadas.<br />
                Gerador com IA para Concursos: <strong style={{ color: C.gold }}>até 30+ vezes por dia.</strong>
              </div>
            </button>

            <div style={{ fontSize: "0.66rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textAlign: "center", lineHeight: 1.45, marginTop: "0.2rem" }}>
              Ainda não possui chave? Comece pelo Plano Gratuito — você poderá ativar uma chave a qualquer momento em Minha Conta.
            </div>
          </div>
        ) : (
          /* ── Tela de inserção da chave ── */
          <div style={{ background: C.card, border: `1.5px solid ${C.goldMid}`, borderRadius: "12px", padding: "1.6rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div>
              <div style={{ fontSize: "0.88rem", color: C.gold, fontFamily: "'Inter', sans-serif", fontWeight: "bold", marginBottom: "0.2rem" }}>Ativar Chave de Acesso</div>
              <div style={{ fontSize: "0.68rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>Insira sua chave recebida (30 caracteres) abaixo</div>
            </div>
            <div>
              <input
                value={keyInput}
                onChange={handleInput}
                onKeyDown={(e) => e.key === "Enter" && handleActivate()}
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                autoFocus
                autoComplete="off" spellCheck={false}
                style={{ width: "100%", minHeight: "44px", boxSizing: "border-box", background: C.inputBg, border: `1.5px solid ${error ? C.red : C.goldMid}`, color: C.text, borderRadius: "12px", padding: "0.75rem 0.9rem", fontSize: "0.86rem", fontFamily: "monospace", letterSpacing: "0.08em", outline: "none", transition: "border-color 0.2s" }}
              />
              {error && <div style={{ marginTop: "0.4rem", fontSize: "0.68rem", color: C.red, fontFamily: "'Inter', sans-serif" }}>{error}</div>}
            </div>
            <button
              type="button"
              onClick={handleActivate}
              disabled={loading || keyInput.length < 35}
              style={{ width: "100%", minHeight: "44px", padding: "0.8rem", background: keyInput.length >= 35 ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.surface, border: `1px solid ${C.border}`, color: keyInput.length >= 35 ? "#fff" : C.textFaint, borderRadius: "12px", fontSize: "0.82rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: keyInput.length >= 35 ? "pointer" : "not-allowed", opacity: loading ? 0.7 : 1, transition: "background 0.2s, opacity 0.2s" }}
            >
              {loading ? "Verificando..." : "Ativar Plano"}
            </button>
            <button
              type="button"
              onClick={() => { setStep("choice"); setError(null); setKeyInput(""); }}
              style={{ background: "none", border: "none", minHeight: "40px", color: C.textFaint, fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", textAlign: "center" }}
            >
              ← Voltar
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

export default ActivationScreen;
