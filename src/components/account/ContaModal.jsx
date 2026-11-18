// src/components/account/ContaModal.jsx
import { useState, useEffect, useMemo, useRef, memo } from "react";
import { todayLocal } from "../../utils/appCore";
import {
  exportCardsToCsv,
  exportCardsToAnki,
  parseCardsFromText,
  exportDeckPackage,
  parseDeckPackage,
  downloadFile,
} from "../../utils/cardImportExport.js";
import { useAppStore } from "../../store/useAppStore.js";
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

const ContaModal = memo(({
  user,
  keyType,
  genUsedToday,
  genLimit,
  planLimits,
  genExpiresAt,
  activatedKey,
  onActivated,
  cards,
  archived,
  dataRef,
  onImport,
  onClose,
  onLogout,
  persist,
  onOpenAdmin,
  onAccountDeleted,
  C,
}) => {
  const [syncStatus, setSyncStatus] = useState(null);
  const [keyInput, setKeyInput] = useState("");
  const [keyStatus, setKeyStatus] = useState(null); // { type: "ok"|"err"|"loading", msg }
  const [selectedDeckMateria, setSelectedDeckMateria] = useState("");
  const [showDeletePanel, setShowDeletePanel] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const fileRef = useRef(null);
  const isMountedRef = useRef(true);

  const dailyGoal = useAppStore((s) => s.dailyGoal);
  const setDailyGoal = useAppStore((s) => s.setDailyGoal);

  const [notifStatus, setNotifStatus] = useState(() => {
    if (typeof Notification === "undefined") return "unsupported";
    return Notification.permission;
  });

  const materias = useMemo(() => {
    const list = Array.from(new Set(cards.map((c) => c.materia || "Geral"))).sort();
    return list;
  }, [cards]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  const updateDailyGoal = (val) => {
    const parsed = Number.isFinite(Number(val)) ? Math.round(Number(val)) : 20;
    const nextVal = Math.max(1, Math.min(300, parsed));
    setDailyGoal(nextVal);
    if (dataRef?.current) {
      dataRef.current.dailyGoal = nextVal;
    }
    if (typeof persist === "function") {
      persist({ dailyGoal: nextVal }, { settingsChanged: true });
    }
  };

  const handleRequestNotif = async () => {
    if (typeof Notification === "undefined") {
      alert("Notificações não são suportadas neste navegador.");
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifStatus(perm);
      if (perm === "granted") {
        new Notification("EstudeFlashcards", {
          body: "Lembretes de estudo ativados! Vamos manter o foco nos estudos!",
          icon: "/icons/icon-192.png",
        });
      }
    } catch {
      // falha silenciosa
    }
  };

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
      else localStorage.removeItem("genExpiresAt");
      localStorage.removeItem("activatedKey"); // limpeza legada: a chave fica só em memória
      setKeyStatus({ type: "ok", msg: "✓ Chave ativada com sucesso!" });
      setKeyInput("");
      if (onActivated) onActivated(data.type, data.limit, data.expiresAt ?? null, clean);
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
      const freeLimit = planLimits?.free ?? 3;
      if (onActivated) onActivated("free", freeLimit, null, null);
    } catch (err) { setKeyStatus({ type: "err", msg: err.data?.error || "Erro de conexão." }); }
  }

  async function handleDeleteAccount() {
    if (deleteConfirmText.trim() !== "EXCLUIR") {
      setDeleteError("Digite exatamente EXCLUIR para confirmar.");
      return;
    }
    setDeletingAccount(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "EXCLUIR" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro HTTP ${res.status}`);
      }

      try {
        localStorage.removeItem("user_profile");
        localStorage.removeItem("keyType");
        localStorage.removeItem("genExpiresAt");
        localStorage.removeItem("activatedKey");
        localStorage.removeItem("activation_skipped");
        localStorage.removeItem("flashcards-v1");
      } catch {
        // ignore storage errors
      }

      if (typeof onAccountDeleted === "function") {
        await onAccountDeleted();
      } else if (typeof onLogout === "function") {
        await onLogout();
      }
      onClose?.();
    } catch (err) {
      if (isMountedRef.current) {
        setDeleteError(err?.message || "Não foi possível excluir a conta. Tente novamente.");
      }
    } finally {
      if (isMountedRef.current) {
        setDeletingAccount(false);
      }
    }
  }

  async function handleForceSync() {
    setSyncStatus({ type: "loading", msg: "⟳ Sincronizando..." });
    try {
      await apiClient.syncPost(dataRef.current);
      if (isMountedRef.current) setSyncStatus({ type: "ok", msg: "✓ Sincronizado com sucesso!" });
    } catch (err) {
      if (isMountedRef.current) setSyncStatus({ type: "err", msg: err.data?.error || "Erro ao sincronizar." });
    }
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

  function handleExportDeck() {
    if (!selectedDeckMateria) {
      alert("Selecione uma disciplina para exportar o baralho.");
      return;
    }
    const deckCards = cards.filter((c) => (c.materia || "Geral") === selectedDeckMateria);
    if (deckCards.length === 0) {
      alert("Nenhum card nesta disciplina.");
      return;
    }
    const pkg = exportDeckPackage(selectedDeckMateria, deckCards);
    const safeFilename = selectedDeckMateria.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    downloadFile(pkg, `baralho-${safeFilename}.json`, "application/json;charset=utf-8;");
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
        const deckPkg = parseDeckPackage(text);
        if (deckPkg.valid && deckPkg.cards.length > 0) {
          newCards = deckPkg.cards;
        } else {
          const parsed = JSON.parse(text);
          newCards = Array.isArray(parsed) ? parsed : (parsed.cards || []);
          newArchived = parsed.archived || [];
        }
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
    padding: "0.6rem 0.9rem", fontSize: "0.76rem", fontFamily: "var(--font-ui, 'Inter', sans-serif)",
    cursor: "pointer", borderRadius: "12px", textAlign: "left",
    minHeight: "44px",
    transition: "border-color 0.2s, background 0.2s",
  }), [C]);

  const safeDailyGoal = Number.isFinite(Number(dailyGoal)) ? Number(dailyGoal) : 20;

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

      {/* Painel Administrativo (exclusivo dev) */}
      {keyType === "dev" && typeof onOpenAdmin === "function" && (
        <div>
          <label style={secLbl}>Administração</label>
          <button
            type="button"
            onClick={() => {
              onClose?.();
              onOpenAdmin();
            }}
            style={{
              ...rowBtn,
              borderColor: C.goldMid,
              color: C.gold,
              fontWeight: 600,
              justifyContent: "space-between",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem" }}>
              <Icons.Layers color={C.gold} size={14} /> Painel Admin (Dev)
            </span>
            <span style={{ fontSize: "0.68rem", color: C.textFaint }}>Usuários, chaves & manutenção →</span>
          </button>
        </div>
      )}

      {/* Meta de Estudo Diária */}
      <div>
        <label style={secLbl}>Meta de Estudo Diária</label>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "12px", padding: "0.6rem 0.9rem" }}>
          <div>
            <div style={{ fontSize: "0.78rem", color: C.text, fontFamily: "'Inter', sans-serif", fontWeight: 600 }}>Cards por dia</div>
            <div style={{ fontSize: "0.65rem", color: C.textFaint, fontFamily: "'Inter', sans-serif" }}>Consistência de retenção de longo prazo (1–300)</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            <button
              type="button"
              onClick={() => updateDailyGoal(safeDailyGoal - 5)}
              aria-label="Diminuir meta diária"
              style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textDim, borderRadius: "8px", width: "36px", height: "36px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "bold" }}
              title="Diminuir meta"
            >-</button>
            <span style={{ fontSize: "0.95rem", color: C.goldMid, fontWeight: 700, fontFamily: "monospace", fontVariantNumeric: "tabular-nums", minWidth: "34px", textAlign: "center" }}>{safeDailyGoal}</span>
            <button
              type="button"
              onClick={() => updateDailyGoal(safeDailyGoal + 5)}
              aria-label="Aumentar meta diária"
              style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.textDim, borderRadius: "8px", width: "36px", height: "36px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "bold" }}
              title="Aumentar meta"
            >+</button>
          </div>
        </div>
      </div>

      {/* Lembrete de Estudo (PWA) */}
      <div>
        <label style={secLbl}>Lembrete de Estudo</label>
        <button type="button" onClick={handleRequestNotif} style={rowBtn}>
          <Icons.Zap color={notifStatus === "granted" ? C.green : C.textDim} size={14} />
          {notifStatus === "granted"
            ? "✓ Notificações de lembrete diário ativadas"
            : notifStatus === "denied"
            ? "Notificações bloqueadas pelo navegador"
            : "Ativar notificações de lembrete diário"}
        </button>
      </div>

      {/* Plano atual + chave + validade */}
      {(() => {
        const planNames = { dev: "Desenvolvedor Premium", test: "Plano Parceiro", paid: "Plano Premium", free: "Plano Gratuito" };
        const planColors = { dev: C.green, test: C.gold, paid: C.gold, free: C.textFaint };
        const effectivePlanLimits = planLimits || { dev: null, test: 50, paid: 30, free: 3 };
        const hasKnownKeyLimit = genLimit !== undefined;
        const maxLimit = keyType === "dev" && genLimit == null
          ? null
          : hasKnownKeyLimit
            ? genLimit
            : (keyType && Object.prototype.hasOwnProperty.call(effectivePlanLimits, keyType)
                ? effectivePlanLimits[keyType]
                : 3);
        const limitStr = maxLimit === null ? "Ilimitado" : `${genUsedToday ?? 0}/${maxLimit} gerações hoje`;
        const hasRealKey = keyType && keyType !== "free";
        const expStr = genExpiresAt ? new Date(genExpiresAt).toLocaleDateString("pt-BR") : null;

        return (
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", padding: "0.8rem 1rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <span style={{ fontSize: "0.78rem", fontWeight: "bold", color: planColors[keyType] || C.text, fontFamily: "'Inter', sans-serif" }}>
                  {planNames[keyType] || "Plano Gratuito"}
                </span>
                {hasRealKey && (
                  <span style={{ fontSize: "0.55rem", padding: "0.1rem 0.4rem", borderRadius: "6px", background: `${planColors[keyType] || C.gold}20`, color: planColors[keyType] || C.gold, border: `1px solid ${planColors[keyType] || C.gold}40`, fontFamily: "'Inter', sans-serif", fontWeight: "bold", textTransform: "uppercase" }}>
                    Ativo
                  </span>
                )}
              </div>
              <span style={{ fontSize: "0.68rem", color: C.textDim, fontFamily: "monospace", fontVariantNumeric: "tabular-nums" }}>{limitStr}</span>
            </div>

            {hasRealKey && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "0.3rem", borderTop: `1px solid ${C.border}` }}>
                {activatedKey && (
                  <span style={{ fontSize: "0.65rem", fontFamily: "monospace", color: C.textDim, letterSpacing: "0.05em" }}>
                    ••••-••••-{activatedKey.slice(-10)}
                  </span>
                )}
                {expStr && (
                  <span style={{ fontSize: "0.65rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", marginLeft: "auto" }}>
                    Válido até {expStr}
                  </span>
                )}
              </div>
            )}

            {!hasRealKey && (
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <input
                  value={keyInput}
                  onChange={handleKeyInput}
                  placeholder="CHAVE-DE-ATIVACAO-AQUI"
                  style={{ flex: 1, minHeight: "40px", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.45rem 0.65rem", fontSize: "0.72rem", fontFamily: "monospace", outline: "none", borderRadius: "10px", boxSizing: "border-box" }}
                />
                <button
                  type="button"
                  onClick={handleActivateKey}
                  disabled={keyInput.length < 35 || keyStatus?.type === "loading"}
                  style={{ minHeight: "40px", padding: "0.5rem 0.8rem", borderRadius: "10px", background: keyInput.length >= 35 ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.surface, border: `1px solid ${C.border}`, color: keyInput.length >= 35 ? "#fff" : C.textFaint, fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", fontWeight: "bold", cursor: keyInput.length >= 35 ? "pointer" : "not-allowed", whiteSpace: "nowrap", flexShrink: 0, transition: "background 0.2s" }}
                >
                  {keyStatus?.type === "loading" ? "..." : "Ativar"}
                </button>
              </div>
            )}

            {keyStatus && (
              <div style={{ fontSize: "0.68rem", fontFamily: "'Inter', sans-serif", color: keyStatus.type === "ok" ? C.green : keyStatus.type === "err" ? C.red : C.textDim }}>{keyStatus.msg}</div>
            )}

            {hasRealKey && (
              <button
                type="button"
                onClick={handleDeleteKey}
                style={{ background: "none", border: "none", color: C.red, fontSize: "0.62rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", padding: "0.25rem 0", opacity: 0.75, textAlign: "center", width: "100%" }}
              >
                Deletar chave permanentemente
              </button>
            )}
          </div>
        );
      })()}

      <div>
        <label style={secLbl}>Sincronização</label>
        <button type="button" onClick={handleForceSync} style={rowBtn}>
          <Icons.Sync color={C.textDim} size={14} /> Forçar sincronização com a nuvem
        </button>
        {syncStatus && <div style={{ marginTop: "0.35rem", fontSize: "0.72rem", fontFamily: "'Inter', sans-serif", color: syncStatus.type === "ok" ? C.green : syncStatus.type === "err" ? C.red : C.textDim }}>{syncStatus.msg}</div>}
      </div>

      {/* Compartilhar Baralho por Disciplina */}
      {materias.length > 0 && (
        <div>
          <label style={secLbl}>Compartilhar Baralho por Disciplina</label>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
            <select
              value={selectedDeckMateria}
              onChange={(e) => setSelectedDeckMateria(e.target.value)}
              style={{
                flex: 1,
                minHeight: "44px",
                background: C.surface,
                border: `1px solid ${C.border}`,
                color: C.text,
                padding: "0.55rem 0.7rem",
                borderRadius: "10px",
                fontSize: "0.76rem",
                fontFamily: "'Inter', sans-serif",
                outline: "none",
              }}
            >
              <option value="">Selecione uma disciplina...</option>
              {materias.map((m) => (
                <option key={m} value={m}>
                  {m} ({cards.filter((c) => (c.materia || "Geral") === m).length} cards)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportDeck}
              disabled={!selectedDeckMateria}
              style={{
                ...rowBtn,
                width: "auto",
                whiteSpace: "nowrap",
                opacity: selectedDeckMateria ? 1 : 0.5,
                cursor: selectedDeckMateria ? "pointer" : "not-allowed",
              }}
              title="Exportar baralho da disciplina selecionada em JSON"
            >
              <Icons.Download color={C.textDim} size={14} /> Exportar
            </button>
          </div>
        </div>
      )}

      <div>
        <label style={secLbl}>Backup e Exportação / Importação</label>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
          <button type="button" onClick={exportBackup} style={rowBtn}>
            <Icons.Download color={C.textDim} size={14} /> Exportar backup completo (JSON)
          </button>
          <button type="button" onClick={handleExportCsv} style={rowBtn}>
            <Icons.Download color={C.textDim} size={14} /> Exportar flashcards em CSV (Excel)
          </button>
          <button type="button" onClick={handleExportAnki} style={rowBtn}>
            <Icons.Download color={C.textDim} size={14} /> Exportar flashcards para Anki (TSV)
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} style={rowBtn}>
            <Icons.Upload color={C.textDim} size={14} /> Importar flashcards ou backup (JSON, CSV, Anki)
          </button>
          <div style={{ fontSize: "0.66rem", color: C.textFaint, fontFamily: "'Inter', sans-serif", lineHeight: 1.45, paddingLeft: "0.2rem" }}>
            Dica Anki: no Anki Desktop, use Arquivo → Exportar → &ldquo;Notas em Texto Simples (.txt)&rdquo; (UTF-8) para importar seus cards aqui.
          </div>
          <input ref={fileRef} type="file" accept=".json,.csv,.tsv,.txt" onChange={handleImportFile} style={{ display: "none" }} />
        </div>
      </div>

      {/* Privacidade e Conta (LGPD) */}
      <div style={{ borderTop: `1px solid ${C.divider}`, paddingTop: "0.85rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.4rem" }}>
          <label style={{ ...secLbl, marginBottom: 0 }}>Privacidade e Conta (LGPD)</label>
          <div style={{ display: "flex", gap: "0.65rem", fontSize: "0.66rem", fontFamily: "'Inter', sans-serif" }}>
            <a href="/privacidade.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Privacidade</a>
            <a href="/termos.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Termos</a>
          </div>
        </div>

        {!showDeletePanel ? (
          <button
            type="button"
            onClick={() => {
              setShowDeletePanel(true);
              setDeleteError(null);
            }}
            style={{
              ...rowBtn,
              borderColor: "rgba(200,80,80,0.4)",
              color: C.red,
            }}
          >
            <Icons.Trash color={C.red} size={14} /> Excluir minha conta e todos os dados
          </button>
        ) : (
          <div
            style={{
              background: C.surface,
              border: `1px solid ${C.red}`,
              borderRadius: "12px",
              padding: "0.85rem",
              display: "flex",
              flexDirection: "column",
              gap: "0.6rem",
            }}
          >
            <div style={{ fontSize: "0.74rem", color: C.text, fontWeight: 600, fontFamily: "'Inter', sans-serif" }}>
              Exclusão definitiva de conta (LGPD)
            </div>
            <div style={{ fontSize: "0.68rem", color: C.textDim, lineHeight: 1.45, fontFamily: "'Inter', sans-serif" }}>
              Esta ação apaga permanentemente seu perfil, todos os flashcards, histórico de revisões, logs de geração, telemetria e chave vinculada. Não pode ser desfeita.
            </div>
            <div>
              <label
                htmlFor="delete-account-confirm"
                style={{ display: "block", fontSize: "0.66rem", color: C.textDim, fontFamily: "'Inter', sans-serif", marginBottom: "0.3rem" }}
              >
                Digite <strong>EXCLUIR</strong> para confirmar:
              </label>
              <input
                id="delete-account-confirm"
                value={deleteConfirmText}
                onChange={(e) => {
                  setDeleteConfirmText(e.target.value);
                  setDeleteError(null);
                }}
                placeholder="EXCLUIR"
                autoComplete="off"
                style={{
                  width: "100%",
                  minHeight: "40px",
                  boxSizing: "border-box",
                  background: C.inputBg,
                  border: `1px solid ${deleteError ? C.red : C.border}`,
                  borderRadius: "8px",
                  color: C.text,
                  padding: "0.45rem 0.65rem",
                  fontSize: "0.78rem",
                  fontFamily: "monospace",
                  outline: "none",
                }}
              />
            </div>

            {deleteError && (
              <div style={{ fontSize: "0.68rem", color: C.red, fontFamily: "'Inter', sans-serif" }}>
                {deleteError}
              </div>
            )}

            <div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => {
                  setShowDeletePanel(false);
                  setDeleteConfirmText("");
                  setDeleteError(null);
                }}
                style={{
                  minHeight: "40px",
                  padding: "0 0.85rem",
                  borderRadius: "8px",
                  border: `1px solid ${C.border}`,
                  background: "transparent",
                  color: C.textDim,
                  fontSize: "0.74rem",
                  fontFamily: "'Inter', sans-serif",
                  cursor: "pointer",
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingAccount || deleteConfirmText.trim() !== "EXCLUIR"}
                onClick={handleDeleteAccount}
                style={{
                  minHeight: "40px",
                  padding: "0 0.9rem",
                  borderRadius: "8px",
                  border: `1px solid ${C.red}`,
                  background: deleteConfirmText.trim() === "EXCLUIR" ? C.red : "transparent",
                  color: deleteConfirmText.trim() === "EXCLUIR" ? "#fff" : C.textFaint,
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  fontFamily: "'Inter', sans-serif",
                  cursor: deletingAccount || deleteConfirmText.trim() !== "EXCLUIR" ? "not-allowed" : "pointer",
                  opacity: deletingAccount ? 0.7 : 1,
                }}
              >
                {deletingAccount ? "Excluindo..." : "Confirmar exclusão permanente"}
              </button>
            </div>
          </div>
        )}
      </div>

      <button type="button" onClick={onLogout} style={{ width: "100%", minHeight: "44px", background: "transparent", border: "1px solid rgba(200,80,80,0.4)", color: C.red, padding: "0.65rem", fontSize: "0.76rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", borderRadius: "12px", fontWeight: "bold", transition: "background 0.2s" }}>
        Sair da conta
      </button>
    </ModalBase>
  );
});

export default ContaModal;
