// src/components/ui/AdminModal.jsx
import { useState, useEffect, useCallback, memo } from "react";
import ModalBase from "../ModalBase.jsx";
import Icons from "../Icons.jsx";

const EXPIRATION_OPTIONS = [
  { label: "7 dias (Teste)", value: 7 },
  { label: "15 dias", value: 15 },
  { label: "30 dias", value: 30 },
  { label: "365 dias (Anual)", value: 365 },
];

function formatDatePtBr(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR");
}

export const AdminModal = memo(({ isOpen, onClose, C, isMobile }) => {
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState(null);

  const [keyType, setKeyType] = useState("test");
  const [expiresInDays, setExpiresInDays] = useState(15);
  const [creatingKey, setCreatingKey] = useState(false);
  const [createdKey, setCreatedKey] = useState(null);
  const [keyActionError, setKeyActionError] = useState(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [revokingKey, setRevokingKey] = useState(null);

  const [runningHousekeeping, setRunningHousekeeping] = useState(false);
  const [housekeepingResult, setHousekeepingResult] = useState(null);
  const [housekeepingError, setHousekeepingError] = useState(null);

  const fetchUsers = useCallback(async (searchText = "") => {
    setLoadingUsers(true);
    setUsersError(null);
    try {
      const qs = searchText.trim() ? `?q=${encodeURIComponent(searchText.trim())}` : "";
      const res = await fetch(`/api/admin/users${qs}`, {
        method: "GET",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro HTTP ${res.status}`);
      }
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch (err) {
      setUsersError(err?.message || "Não foi possível carregar os usuários.");
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    fetchUsers("");
  }, [isOpen, fetchUsers]);

  if (!isOpen) return null;

  async function handleCreateKey(e) {
    e?.preventDefault();
    setCreatingKey(true);
    setKeyActionError(null);
    setCopiedKey(false);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_key",
          keyType,
          expiresInDays: Number(expiresInDays),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro HTTP ${res.status}`);
      }
      setCreatedKey({
        key: data.key,
        type: data.type || keyType,
        expiresAt: data.expiresAt || null,
      });
      fetchUsers(query);
    } catch (err) {
      setKeyActionError(err?.message || "Erro ao gerar chave.");
    } finally {
      setCreatingKey(false);
    }
  }

  async function handleCopyKey(value) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2500);
    } catch {
      setKeyActionError("Não foi possível copiar automaticamente. Selecione e copie a chave manualmente.");
    }
  }

  async function handleRevokeKey(userRow) {
    const keyToRevoke = userRow.key;
    const uid = userRow.id || userRow.user_id || userRow.userId;
    if (!keyToRevoke) return;
    const label = userRow.email || userRow.name || uid;
    if (!window.confirm(`Revogar a chave do usuário ${label}? O acesso voltará para o plano gratuito.`)) {
      return;
    }

    setRevokingKey(keyToRevoke);
    setKeyActionError(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke_key",
          key: keyToRevoke,
          userId: uid,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro HTTP ${res.status}`);
      }
      await fetchUsers(query);
    } catch (err) {
      setKeyActionError(err?.message || "Erro ao revogar chave.");
    } finally {
      setRevokingKey(null);
    }
  }

  async function handleRunHousekeeping() {
    setRunningHousekeeping(true);
    setHousekeepingError(null);
    setHousekeepingResult(null);
    try {
      const res = await fetch("/api/admin/housekeeping", {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro HTTP ${res.status}`);
      }
      setHousekeepingResult(data);
    } catch (err) {
      setHousekeepingError(err?.message || "Falha ao executar limpeza do banco.");
    } finally {
      setRunningHousekeeping(false);
    }
  }

  const labelStyle = {
    display: "block",
    fontSize: "0.66rem",
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    fontFamily: "var(--font-ui)",
    fontWeight: 600,
    color: C.textFaint,
    marginBottom: "0.35rem",
  };

  const inputStyle = {
    width: "100%",
    minHeight: "44px",
    boxSizing: "border-box",
    background: C.inputBg,
    border: `1px solid ${C.border}`,
    borderRadius: "10px",
    color: C.text,
    padding: "0.55rem 0.75rem",
    fontSize: "0.8rem",
    fontFamily: "var(--font-ui)",
    outline: "none",
  };

  const primaryBtnStyle = {
    minHeight: "44px",
    padding: "0 1rem",
    borderRadius: "10px",
    border: `1px solid ${C.goldMid}`,
    background: C.gold,
    color: "#fff",
    fontSize: "0.78rem",
    fontWeight: 600,
    fontFamily: "var(--font-ui)",
    cursor: "pointer",
    whiteSpace: "nowrap",
  };

  const secondaryBtnStyle = {
    minHeight: "44px",
    padding: "0 0.9rem",
    borderRadius: "10px",
    border: `1px solid ${C.border}`,
    background: C.surface,
    color: C.text,
    fontSize: "0.78rem",
    fontWeight: 600,
    fontFamily: "var(--font-ui)",
    cursor: "pointer",
    whiteSpace: "nowrap",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.4rem",
  };

  return (
    <ModalBase
      title="Painel Admin (Dev)"
      labelId="admin-modal-title"
      onClose={onClose}
      C={C}
      maxWidth={isMobile ? "100%" : "680px"}
    >
      {/* 1. Gerador de Chaves com validade configurável */}
      <section style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <div style={{ fontSize: "0.82rem", fontWeight: 700, color: C.text, fontFamily: "var(--font-ui)" }}>
          Gerar Chave de Acesso
        </div>
        <form
          onSubmit={handleCreateKey}
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr auto",
            gap: "0.6rem",
            alignItems: "end",
          }}
        >
          <div>
            <label htmlFor="admin-key-type" style={labelStyle}>Plano da chave</label>
            <select
              id="admin-key-type"
              value={keyType}
              onChange={(e) => setKeyType(e.target.value)}
              style={inputStyle}
            >
              <option value="test">Parceiro / Teste (50/dia + Beta)</option>
              <option value="paid">Premium (30/dia)</option>
            </select>
          </div>

          <div>
            <label htmlFor="admin-key-days" style={labelStyle}>Validade</label>
            <select
              id="admin-key-days"
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value))}
              style={inputStyle}
            >
              {EXPIRATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={creatingKey}
            style={{ ...primaryBtnStyle, opacity: creatingKey ? 0.7 : 1 }}
          >
            {creatingKey ? "Gerando..." : "Gerar chave"}
          </button>
        </form>

        {createdKey && (
          <div
            style={{
              display: "flex",
              flexDirection: isMobile ? "column" : "row",
              alignItems: isMobile ? "stretch" : "center",
              justifyContent: "space-between",
              gap: "0.6rem",
              padding: "0.75rem 0.9rem",
              background: C.surface,
              border: `1px solid ${C.goldMid}`,
              borderRadius: "10px",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "0.68rem", color: C.textFaint, fontFamily: "var(--font-ui)" }}>
                Chave {createdKey.type?.toUpperCase()} gerada · válida até {formatDatePtBr(createdKey.expiresAt)}
              </div>
              <div
                style={{
                  fontFamily: "monospace",
                  fontSize: "0.86rem",
                  fontWeight: 700,
                  color: C.gold,
                  letterSpacing: "0.04em",
                  wordBreak: "break-all",
                  marginTop: "0.2rem",
                }}
              >
                {createdKey.key}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopyKey(createdKey.key)}
              style={secondaryBtnStyle}
            >
              <Icons.Clipboard color={copiedKey ? C.green : C.textDim} size={15} />
              {copiedKey ? "Copiada!" : "Copiar"}
            </button>
          </div>
        )}

        {keyActionError && (
          <div style={{ fontSize: "0.74rem", color: C.red, fontFamily: "var(--font-ui)" }}>
            {keyActionError}
          </div>
        )}
      </section>

      {/* 2. Busca e Gestão de Usuários */}
      <section
        style={{
          borderTop: `1px solid ${C.divider}`,
          paddingTop: "1rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
          <div style={{ fontSize: "0.82rem", fontWeight: 700, color: C.text, fontFamily: "var(--font-ui)" }}>
            Usuários e Consumo
          </div>
          <span
            style={{
              fontSize: "0.72rem",
              fontFamily: "monospace",
              fontVariantNumeric: "tabular-nums",
              color: C.textFaint,
            }}
          >
            {users.length} {users.length === 1 ? "registro" : "registros"}
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchUsers(query);
          }}
          style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}
        >
          <div style={{ flex: 1, minWidth: "180px" }}>
            <label htmlFor="admin-user-search" style={labelStyle}>Buscar por e-mail, nome ou ID</label>
            <input
              id="admin-user-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ex: aluno@gmail.com"
              style={inputStyle}
            />
          </div>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <button type="submit" disabled={loadingUsers} style={secondaryBtnStyle}>
              <Icons.Sync color={C.textDim} size={15} />
              {loadingUsers ? "Buscando..." : "Buscar"}
            </button>
          </div>
        </form>

        {usersError && (
          <div
            style={{
              padding: "0.75rem",
              borderRadius: "10px",
              border: `1px solid ${C.red}`,
              background: C.surface,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.6rem",
              flexWrap: "wrap",
            }}
          >
            <span style={{ fontSize: "0.75rem", color: C.red, fontFamily: "var(--font-ui)" }}>
              {usersError}
            </span>
            <button type="button" onClick={() => fetchUsers(query)} style={secondaryBtnStyle}>
              Tentar novamente
            </button>
          </div>
        )}

        {loadingUsers && (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }} aria-busy="true">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="skeleton-box"
                style={{
                  height: "62px",
                  borderRadius: "10px",
                  border: `1px solid ${C.border}`,
                  background: C.surface,
                }}
              />
            ))}
          </div>
        )}

        {!loadingUsers && !usersError && users.length === 0 && (
          <div
            style={{
              padding: "1rem",
              textAlign: "center",
              fontSize: "0.78rem",
              color: C.textFaint,
              border: `1px dashed ${C.border}`,
              borderRadius: "10px",
              fontFamily: "var(--font-ui)",
            }}
          >
            Nenhum usuário encontrado para o filtro atual.
          </div>
        )}

        {!loadingUsers && !usersError && users.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {users.map((u, idx) => {
              const uid = u.id || u.user_id || u.userId || `row-${idx}`;
              const plan = u.keyType || u.key_type || u.type || "free";
              const usedToday = u.usedToday ?? u.used_today ?? 0;
              const cardsCount = u.cardsCount ?? u.cards_count ?? u.cardCount ?? 0;
              const expiresAt = u.expiresAt || u.expires_at || null;
              const updatedAt = u.updatedAt || u.updated_at || null;
              const planColor = plan === "dev" ? C.green : plan === "paid" || plan === "test" ? C.gold : C.textFaint;

              return (
                <div
                  key={uid}
                  style={{
                    padding: "0.75rem 0.25rem",
                    borderTop: idx === 0 ? `1px solid ${C.divider}` : `1px solid ${C.divider}`,
                    display: "flex",
                    flexDirection: isMobile ? "column" : "row",
                    justifyContent: "space-between",
                    alignItems: isMobile ? "stretch" : "center",
                    gap: "0.65rem",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <span
                        style={{
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          color: C.text,
                          fontFamily: "var(--font-ui)",
                          wordBreak: "break-word",
                        }}
                      >
                        {u.email || u.name || uid}
                      </span>
                      <span
                        style={{
                          fontSize: "0.62rem",
                          fontWeight: 700,
                          textTransform: "uppercase",
                          padding: "0.12rem 0.45rem",
                          borderRadius: "999px",
                          border: `1px solid ${planColor}`,
                          color: planColor,
                          fontFamily: "var(--font-ui)",
                        }}
                      >
                        {plan}
                      </span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "0.75rem",
                        marginTop: "0.28rem",
                        fontSize: "0.71rem",
                        fontFamily: "monospace",
                        fontVariantNumeric: "tabular-nums",
                        color: C.textDim,
                      }}
                    >
                      <span>Hoje: {usedToday} ger.</span>
                      <span>Cards: {cardsCount}</span>
                      <span>Val.: {formatDatePtBr(expiresAt)}</span>
                      <span>Sync: {formatDatePtBr(updatedAt)}</span>
                    </div>

                    {u.key && (
                      <div
                        style={{
                          fontSize: "0.68rem",
                          fontFamily: "monospace",
                          color: C.textFaint,
                          marginTop: "0.2rem",
                          wordBreak: "break-all",
                        }}
                      >
                        Chave: {u.key}
                      </div>
                    )}
                  </div>

                  {u.key && plan !== "dev" && (
                    <button
                      type="button"
                      disabled={revokingKey === u.key}
                      onClick={() => handleRevokeKey(u)}
                      style={{
                        ...secondaryBtnStyle,
                        borderColor: C.red,
                        color: C.red,
                        minHeight: "40px",
                        fontSize: "0.72rem",
                        opacity: revokingKey === u.key ? 0.6 : 1,
                      }}
                    >
                      {revokingKey === u.key ? "Revogando..." : "Revogar chave"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Housekeeping do Banco D1 */}
      <section
        style={{
          borderTop: `1px solid ${C.divider}`,
          paddingTop: "1rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.6rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: "0.82rem", fontWeight: 700, color: C.text, fontFamily: "var(--font-ui)" }}>
              Manutenção do Banco (Housekeeping)
            </div>
            <div style={{ fontSize: "0.71rem", color: C.textFaint, fontFamily: "var(--font-ui)", marginTop: "0.15rem" }}>
              Remove contadores de rate limit, métricas antigas, eventos expirados e tokens revogados.
            </div>
          </div>

          <button
            type="button"
            disabled={runningHousekeeping}
            onClick={handleRunHousekeeping}
            style={{ ...secondaryBtnStyle, opacity: runningHousekeeping ? 0.7 : 1 }}
          >
            <Icons.Trash color={C.textDim} size={15} />
            {runningHousekeeping ? "Limpando..." : "Executar limpeza"}
          </button>
        </div>

        {housekeepingError && (
          <div style={{ fontSize: "0.74rem", color: C.red, fontFamily: "var(--font-ui)" }}>
            {housekeepingError}
          </div>
        )}

        {housekeepingResult && (
          <div
            style={{
              padding: "0.65rem 0.85rem",
              borderRadius: "10px",
              border: `1px solid ${C.green}`,
              background: C.surface,
              fontSize: "0.72rem",
              fontFamily: "monospace",
              fontVariantNumeric: "tabular-nums",
              color: C.text,
            }}
          >
            ✓ Limpeza concluída ({formatDatePtBr(housekeepingResult.timestamp)}):
            {" "}rate_limit={housekeepingResult.purged?.rateLimitCounters ?? 0},
            {" "}ai_metrics={housekeepingResult.purged?.aiMetrics ?? 0},
            {" "}analytics={housekeepingResult.purged?.analyticsEvents ?? 0},
            {" "}revoked_tokens={housekeepingResult.purged?.revokedTokens ?? 0}
          </div>
        )}
      </section>
    </ModalBase>
  );
});

export default AdminModal;
