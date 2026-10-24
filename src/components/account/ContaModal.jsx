// src/components/account/ContaModal.jsx
import { useState, useEffect, useMemo, useRef, memo } from "react";
import { todayLocal } from "../../utils/appCore";
import { exportCardsToCsv, exportCardsToAnki, parseCardsFromText, downloadFile } from "../../utils/cardImportExport.js";
import Icons from "../Icons.jsx";
import ModalBase from "../ModalBase.jsx";
import apiClient from "../../api/client.js";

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

const ContaModal = memo(({ user, keyType, genUsedToday, genLimit, planLimits, genExpiresAt, activatedKey, onActivated, cards, archived, dataRef, onImport, onClose, onLogout, C }) => {
  const [syncStatus, setSyncStatus] = useState(null);
  const [keyInput, setKeyInput]     = useState("");
  const [keyStatus, setKeyStatus]   = useState(null); // { type: "ok"|"err"|"loading", msg }
  const fileRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  function handleKeyInput(e) {
    const raw = e.target.value.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 30);
    const formatted = raw.match(/.{1,5}/g)?.join("-") ?? raw;
    setKeyInput(formatted);
    setKeyStatus(null);
  }

  async function handleActivateKey() {
    const clean = keyInput.trim();
    if (clean.length < 35) { setKeyStatus({ type: "err", msg: "Chave incompleta." }); return; }
    setKeyStatus({ type: "loading", msg: "Verificando..." });
    try {
      const data = await apiClient.activateKey(clean);
      localStorage.setItem("keyType", data.type);
      if (data.expiresAt) localStorage.setItem("genExpiresAt", data.expiresAt);
      localStorage.setItem("activatedKey", clean);
      setKeyStatus({ type: "ok", msg: "✓ Chave ativada com sucesso!" });
      setKeyInput("");
      if (onActivated) onActivated(data.type, data.limit, data.expiresAt, clean);
    } catch (err) { setKeyStatus({ type: "err", msg: err.data?.error || "Erro de conexão. Tente novamente." }); }
  }

  async function handleDeleteKey() {
    const step1 = window.confirm("⚠️ Tem certeza? Essa ação é IRREVERSÍVEL — a chave será deletada permanentemente e não poderá ser recuperada.");
    if (!step1) return;
    const step2 = window.confirm("✋ Confirme novamente: a chave será deletada e você voltará ao plano gratuito. Não há como desfazer isso.");
    if (!step2) return;
    setKeyStatus({ type: "loading", msg: "Removendo chave..." });
    try {
      await apiClient.deleteKey();
      localStorage.removeItem("keyType");
      localStorage.removeItem("genExpiresAt");
      localStorage.removeItem("activatedKey");
      setKeyStatus({ type: "ok", msg: "Chave removida." });
      if (onActivated) onActivated("free", 3, null, null);
    } catch (err) { setKeyStatus({ type: "err", msg: err.data?.error || "Erro de conexão." }); }
  }

  async function handleForceSync() {
    setSyncStatus({ type: "loading", msg: "⟳ Sincronizando..." });
    try {
      await apiClient.syncPost(dataRef.current);
      if (isMountedRef.current) setSyncStatus({ type: "ok", msg: "✓ Sincronizado com sucesso!" });
    } catch (err) {
      if (isMountedRef.current) setSyncStatus({ type: "err", msg: err.data?.error || "Erro ao sincronizar." });
    }
    // Limpa a mensagem após 3s apenas se ainda montado
    setTimeout(() => { if (isMountedRef.current) setSyncStatus(null); }, 3000);
  }

  function exportBackup() {
    const payload = { version: "1.9", exportedAt: new Date().toISOString(), cards, archived };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `backup-flashcards-${todayLocal()}.json`;
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 200);
  }

  function handleExportCsv() {
    if (!cards || cards.length === 0) {
      alert("Nenhum card disponível para exportar.");
      return;
    }
    const csv = exportCardsToCsv(cards);
    downloadFile(csv, `flashcards-${todayLocal()}.csv`, "text/csv;charset=utf-8;");
  }

  function handleExportAnki() {
    if (!cards || cards.length === 0) {
      alert("Nenhum card disponível para exportar.");
      return;
    }
    const tsv = exportCardsToAnki(cards);
    downloadFile(tsv, `flashcards-anki-${todayLocal()}.txt`, "text/tab-separated-values;charset=utf-8;");
  }

  async function handleImportFile(e) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    try {
      const text = typeof f.text === "function" ? await f.text() : await new Promise((res, rej) => { const r = new FileReader(); r.onload = (ev) => res(ev.target.result); r.onerror = () => rej(); r.readAsText(f, "utf-8"); });
      const filename = (f.name || "").toLowerCase();
      let newCards = [];
      let newArchived = [];

      if (filename.endsWith(".csv") || filename.endsWith(".tsv") || filename.endsWith(".txt")) {
        const result = parseCardsFromText(text);
        if (result.cards.length === 0) {
          throw new Error(result.errors?.[0] || "Nenhum card válido identificado no arquivo.");
        }
        newCards = result.cards;
      } else {
        const parsed = JSON.parse(text);
        newCards = Array.isArray(parsed) ? parsed : (parsed.cards || []);
        newArchived = parsed.archived || [];
      }

      if (!Array.isArray(newCards) || newCards.length === 0) throw new Error("Nenhum card encontrado.");
      if (!window.confirm(`Importar ${newCards.length} card(s)? Eles serão adicionados aos existentes.`)) return;
      onImport({ cards: newCards, archived: newArchived });
      setSyncStatus({ type: "ok", msg: `✓ ${newCards.length} cards importados com sucesso.` });
      setTimeout(() => { if (isMountedRef.current) setSyncStatus(null); }, 4000);
    } catch (err) { setSyncStatus({ type: "err", msg: err?.message || "Erro ao importar." }); }
  }

  const secLbl = useMemo(() => ({ ...ST.secLblBase, color: C.textFaint, marginBottom: "0.45rem" }), [C]);
  const rowBtn = useMemo(() => ({
    width: "100%", display: "flex", alignItems: "center", gap: "0.55rem",
    background: C.surface, border: `1px solid ${C.border}`, color: C.textDim,
    padding: "0.6rem 0.9rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif",
    cursor: "pointer", borderRadius: "12px", textAlign: "left",
    transition: "border-color 0.2s, background 0.2s",
  }), [C]);

  return (
    <ModalBase title="Minha Conta" labelId="conta-title" onClose={onClose} C={C} maxWidth="480px">
      <div style={{ display: "flex", alignItems: "center", gap: "0.9rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.8rem 1rem" }}>
        <div style={{ width: "40px", height: "40px", borderRadius: "50%", background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1rem", color: "#fff", fontWeight: "bold", fontFamily: "'Inter', sans-serif", flexShrink: 0 }}>
          {(user?.email || user?.name || "U")[0].toUpperCase()}
        </div>
        <div>
          <div style={{ fontSize: "0.82rem", color: C.text, fontFamily: "'Inter', sans-serif" }}>{user?.email || user?.name || "Conta conectada"}</div>
          <div style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginTop: "0.1rem" }}>Google</div>
        </div>
      </div>

      {/* Plano atual + chave + validade */}
      {(() => {
        const planNames  = { dev: "Desenvolvedor Premium", test: "Plano Parceiro", paid: "Plano Premium", free: "Plano Gratuito" };
        const planColors = { dev: C.green, test: C.gold, paid: C.gold, free: C.textFaint };
        const effectivePlanLimits = planLimits || { dev: null, test: 50, paid: 30, free: 3 };

        // Calcula dias restantes e se expirou
        const daysLeft = genExpiresAt
          ? Math.max(0, Math.ceil((new Date(genExpiresAt) - new Date()) / 86400000))
          : null;
        const isExpired = daysLeft !== null && daysLeft === 0;

        // Plano efetivo: se expirou, trata como gratuito para exibição
        const effectiveType = isExpired ? "free" : (keyType || "free");
        const hasRealKey    = effectiveType !== "free" && effectiveType !== null;
        const name          = planNames[effectiveType] || "Plano Gratuito";
        const color         = planColors[effectiveType] || C.textFaint;
        const explicitLimit = !isExpired && genLimit !== null && genLimit !== undefined && Number.isFinite(Number(genLimit)) ? Number(genLimit) : null;
        const lim           = explicitLimit ?? effectivePlanLimits[effectiveType] ?? 3;
        const limitLabel    = effectiveType === "dev" ? null : `${genUsedToday ?? 0} de ${lim} gerações disponíveis hoje`;

        return (
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "1rem 1rem 0.85rem", display: "flex", flexDirection: "column", gap: "0.6rem", alignItems: "center", textAlign: "center" }}>

            {/* Linha 1: Label "Plano atual:" centralizado */}
            <div style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em" }}>Plano atual:</div>

            {/* Linha 2: Nome do plano como badge/botão centralizado */}
            <div style={{ background: `linear-gradient(135deg,${color}18,${color}30)`, border: `1.5px solid ${color}`, borderRadius: "20px", padding: "0.38rem 1.4rem", fontSize: "0.92rem", color, fontFamily: "'Lora', Georgia, serif", fontWeight: "bold", letterSpacing: "0.02em", display: "inline-block" }}>
              {name}
            </div>

            {/* Contador de gerações */}
            {limitLabel && <div style={{ fontSize: "0.65rem", color: C.textDim, fontFamily: "'Inter', sans-serif" }}>{limitLabel}</div>}

            {/* Separador */}
            <div style={{ borderTop: `1px solid ${C.divider}`, width: "100%", margin: "0.1rem 0" }} />

            {/* Linha 3: "Chave de Ativação" centralizado, dias restantes na mesma linha */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem" }}>
              <div style={{ fontSize: "0.58rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", textTransform: "uppercase", letterSpacing: "0.1em" }}>Chave de Ativação</div>
              {hasRealKey && effectiveType !== "dev" && daysLeft !== null && (
                <div style={{ fontSize: "0.62rem", color: daysLeft < 30 ? C.red : C.textFaint, fontFamily: "'Inter', sans-serif" }}>
                  · {daysLeft} dia{daysLeft !== 1 ? "s" : ""} restante{daysLeft !== 1 ? "s" : ""}
                </div>
              )}
            </div>

            {/* Mensagem de expiração */}
            {isExpired && (
              <div style={{ fontSize: "0.68rem", color: C.red, fontFamily: "'Inter', sans-serif" }}>
                Sua chave expirou. Adquira uma nova para continuar com o plano Premium.
              </div>
            )}

            {/* Linha 4: Caixa com chave ativa OU campo para inserir */}
            {hasRealKey ? (
              <div style={{ fontSize: "0.68rem", fontFamily: "monospace", color: C.textDim, letterSpacing: "0.04em", padding: "0.45rem 0.65rem", background: C.inputBg, border: `1px solid ${C.border}`, borderRadius: "10px", wordBreak: "break-all", width: "100%", boxSizing: "border-box", textAlign: "center" }}>
                {activatedKey || "···················································"}
              </div>
            ) : (
              <div style={{ display: "flex", gap: "0.4rem", width: "100%" }}>
                <input
                  value={keyInput}
                  onChange={handleKeyInput}
                  onKeyDown={(e) => e.key === "Enter" && handleActivateKey()}
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                  autoComplete="off" spellCheck={false}
                  style={{ flex: 1, background: C.inputBg, border: `1px solid ${keyStatus?.type === "err" ? C.red : C.border}`, color: C.text, borderRadius: "10px", padding: "0.5rem 0.65rem", fontSize: "0.72rem", fontFamily: "monospace", letterSpacing: "0.06em", outline: "none", textAlign: "center", transition: "border-color 0.2s" }}
                />
                <button
                  onClick={handleActivateKey}
                  disabled={keyInput.length < 35 || keyStatus?.type === "loading"}
                  style={{ padding: "0.5rem 0.8rem", borderRadius: "10px", background: keyInput.length >= 35 ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.surface, border: `1px solid ${C.border}`, color: keyInput.length >= 35 ? "#fff" : C.textFaint, fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: keyInput.length >= 35 ? "pointer" : "not-allowed", whiteSpace: "nowrap", flexShrink: 0, transition: "background 0.2s" }}
                >
                  {keyStatus?.type === "loading" ? "..." : "Ativar"}
                </button>
              </div>
            )}

            {keyStatus && (
              <div style={{ fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: keyStatus.type === "ok" ? C.green : keyStatus.type === "err" ? C.red : C.textDim }}>{keyStatus.msg}</div>
            )}

            {/* Linha 5: Deletar chave centralizado — só quando há chave ativa */}
            {hasRealKey && (
              <button
                onClick={handleDeleteKey}
                style={{ background: "none", border: "none", color: C.red, fontSize: "0.62rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", padding: "0.1rem 0", opacity: 0.7, textAlign: "center", width: "100%" }}
              >
                Deletar chave permanentemente
              </button>
            )}
          </div>
        );
      })()}

      <div>
        <label style={secLbl}>Sincronização</label>
        <button onClick={handleForceSync} style={rowBtn}>
          <Icons.Sync color={C.textDim} size={14} /> Forçar sincronização com a nuvem
        </button>
        {syncStatus && <div style={{ marginTop: "0.35rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", color: syncStatus.type === "ok" ? C.green : syncStatus.type === "err" ? C.red : C.textDim }}>{syncStatus.msg}</div>}
      </div>
      <div>
        <label style={secLbl}>Backup e Exportação / Importação</label>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
          <button onClick={exportBackup} style={rowBtn}>
            <Icons.Download color={C.textDim} size={14} /> Exportar backup completo (JSON)
          </button>
          <button onClick={handleExportCsv} style={rowBtn}>
            <Icons.Download color={C.textDim} size={14} /> Exportar flashcards em CSV (Excel)
          </button>
          <button onClick={handleExportAnki} style={rowBtn}>
            <Icons.Download color={C.textDim} size={14} /> Exportar flashcards para Anki (TSV)
          </button>
          <button onClick={() => fileRef.current?.click()} style={rowBtn}>
            <Icons.Upload color={C.textDim} size={14} /> Importar flashcards ou backup (JSON, CSV, Anki)
          </button>
          <input ref={fileRef} type="file" accept=".json,.csv,.tsv,.txt" onChange={handleImportFile} style={{ display: "none" }} />
        </div>
      </div>
      <button onClick={onLogout} style={{ width: "100%", background: "transparent", border: "1px solid rgba(200,80,80,0.4)", color: C.red, padding: "0.65rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "12px", fontWeight: "bold", transition: "background 0.2s" }}>
        Sair da conta
      </button>
    </ModalBase>
  );
});

export default ContaModal;