import React, { useState, useCallback } from 'react';
import { useAppStore } from '../../store/useAppStore';

export default function DevLogPanel({ C, isMobile }) {
  const { keyType, aiOpsSummary, setAiOpsSummary, devLogs } = useAppStore();
  const [showLogsPanel, setShowLogsPanel] = useState(false);
  const [devLogsExpanded, setDevLogsExpanded] = useState(false);
  const [devLogsShowAll, setDevLogsShowAll] = useState(false);
  const [openDevLogMap, setOpenDevLogMap] = useState({});

  const toggleDevLogOpen = useCallback((i) => {
    setOpenDevLogMap(prev => ({ ...prev, [i]: !prev[i] }));
  }, []);

  if (keyType !== "dev" || (!aiOpsSummary && !devLogs)) {
    return null;
  }

  return (
    <>
      <button
        onClick={() => setShowLogsPanel(v => !v)}
        style={{
          position: "fixed", bottom: "1rem", right: "1rem", zIndex: 900,
          width: "40px", height: "40px", borderRadius: "50%",
          background: C.surface, border: `1px solid ${C.border}`,
          color: C.textDim, cursor: "pointer", fontSize: "1rem",
          display: "flex", alignItems: "center", justifyContent: "center",
          boxShadow: "0 2px 10px rgba(0,0,0,0.2)",
        }}
        title="Logs de IA e debug (dev only)"
      >
        🧾
      </button>
      {showLogsPanel && (
        <div style={{
          position: "fixed", bottom: devLogsExpanded ? "2rem" : "3.8rem", right: "1rem", zIndex: 900,
          width: isMobile ? "calc(100vw - 2rem)" : (devLogsExpanded ? "calc(100vw - 4rem)" : "460px"), maxHeight: devLogsExpanded ? "85vh" : "55vh",
          background: C.card, border: `1px solid ${C.border}`, borderRadius: "14px",
          boxShadow: "0 6px 24px rgba(0,0,0,0.26)", overflowY: "auto",
          color: C.text,
        }}>
          <div style={{ padding: "0.65rem 0.95rem", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", background: C.surface, borderRadius: "14px 14px 0 0" }}>
            <span style={{ fontFamily: "'Inter', sans-serif", fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: C.textDim }}>
              Logs unificados
            </span>
            <div style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
              <button onClick={() => setDevLogsExpanded(v => !v)} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.95rem" }} title="Expandir painel">{devLogsExpanded ? "🗗" : "🗖"}</button>
              <button onClick={() => setDevLogsShowAll(v => !v)} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.78rem" }} title="Mostrar todos os textos">{devLogsShowAll ? "Ocultar textos" : "Mostrar tudo"}</button>
              <button onClick={async () => {
                try {
                  const res = await fetch('/api/metrics/reset', { method: 'POST', credentials: 'include' });
                  if (!res.ok) throw new Error('reset failed');
                  const s = await fetch('/api/metrics/summary?windowHours=24', { credentials: 'include' });
                  if (s.ok) {
                    const data = await s.json();
                    setAiOpsSummary(data);
                  } else {
                    setAiOpsSummary(null);
                  }
                } catch {
                  setAiOpsSummary(null);
                }
              }} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.78rem" }} title="Zerar estatísticas">Zerar</button>
              <button onClick={() => setShowLogsPanel(false)} style={{ background: "none", border: "none", color: C.textFaint, cursor: "pointer", fontSize: "0.85rem" }}>✕</button>
            </div>
          </div>

          {aiOpsSummary && (
            <div style={{ padding: "0.8rem 0.95rem", borderBottom: devLogs ? `1px solid ${C.divider}` : "none" }}>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, marginBottom: "0.45rem", color: C.text }}>Saúde IA</div>
              <div style={{ fontSize: "0.82rem", color: C.textDim, lineHeight: 1.5 }}>
                Generate: p50 {Math.round((aiOpsSummary?.endpoints?.generate?.p50Ms || 0) / 1000)}s · p90 {Math.round((aiOpsSummary?.endpoints?.generate?.p90Ms || 0) / 1000)}s
              </div>
              <div style={{ fontSize: "0.82rem", color: C.textDim, lineHeight: 1.5, marginTop: "0.3rem" }}>
                Explain: p50 {Math.round((aiOpsSummary?.endpoints?.explain?.p50Ms || 0) / 1000)}s · p90 {Math.round((aiOpsSummary?.endpoints?.explain?.p90Ms || 0) / 1000)}s
              </div>
              <div style={{ marginTop: "0.75rem", fontSize: "0.7rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint }}>Providers</div>
              <div style={{ marginTop: "0.5rem", display: "grid", gap: "0.5rem" }}>
                {(aiOpsSummary.providers || []).slice(0, 8).map((p) => {
                  const errPct = p.errorRate == null ? null : Math.round(p.errorRate * 100);
                  const okColor = errPct == null ? C.textFaint : errPct >= 50 ? C.red : errPct >= 20 ? C.goldMid : C.green;
                  return (
                    <div key={p.provider} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", padding: "0.4rem 0", borderBottom: `1px solid ${C.divider}` }}>
                      <span style={{ fontFamily: "monospace", color: C.text }}>{p.provider}</span>
                      <span style={{ color: okColor, fontFamily: "'Inter', sans-serif", fontSize: "0.78rem" }}>
                        {errPct == null ? "n/a" : `${errPct}% erro`} · {p.attempts} tent.
                      </span>
                    </div>
                  );
                })}
              </div>
              {Array.isArray(aiOpsSummary.errorBuckets) && aiOpsSummary.errorBuckets.length > 0 && (
                <div style={{ marginTop: "0.8rem" }}>
                  <div style={{ fontSize: "0.7rem", letterSpacing: "0.08em", textTransform: "uppercase", color: C.textFaint }}>Top erros</div>
                  <div style={{ marginTop: "0.4rem", display: "grid", gap: "0.35rem" }}>
                    {aiOpsSummary.errorBuckets.slice(0, 5).map((e) => (
                      <div key={e.errorCode} style={{ display: "flex", justifyContent: "space-between", color: C.textDim, fontSize: "0.78rem" }}>
                        <span style={{ fontFamily: "monospace" }}>{e.errorCode}</span>
                        <span>{e.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {devLogs && (
            <div style={{ padding: "0.8rem 0.95rem" }}>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, marginBottom: "0.45rem", color: C.text }}>Depuração</div>
              <div style={{ fontSize: "0.72rem", color: C.textDim, marginBottom: "0.75rem" }}>
                {devLogs.endpoint.toUpperCase()} · {devLogs.logs.length} chamadas{devLogs.elapsed ? ` · ${(devLogs.elapsed / 1000).toFixed(1)}s` : ""}
              </div>
              {devLogs.logs.map((log, i) => (
                <div key={i} style={{ padding: "0.55rem 0", borderBottom: i < devLogs.logs.length - 1 ? `1px solid ${C.divider}` : "none" }}>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}>
                    <span style={{ fontSize: "0.78rem", lineHeight: 1 }}>{log.ok ? "✅" : "❌"}</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ color: C.text, fontSize: "0.82rem", marginBottom: "0.15rem", display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <span style={{ color: C.gold, fontWeight: 700 }}>{log.provider}</span>
                          <span style={{ color: C.textDim }}> · {log.model}</span>
                          {log.step && <span style={{ color: C.textDim }}> · {log.step}</span>}
                        </div>
                        <div>
                          <button onClick={() => toggleDevLogOpen(i)} style={{ background: 'none', border: 'none', color: C.textFaint, cursor: 'pointer', fontSize: '0.78rem', marginRight: '0.4rem' }}>{openDevLogMap[i] || devLogsShowAll ? 'Ocultar' : 'Ver'}</button>
                        </div>
                      </div>
                      {log.error && <div style={{ color: C.red, fontSize: "0.74rem", marginTop: "0.1rem" }}>{log.error}</div>}
                      {(devLogsShowAll || openDevLogMap[i]) && (
                        <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: '0.78rem', marginTop: '0.45rem', background: C.surface, padding: '0.6rem', borderRadius: '8px', overflowX: 'auto', maxHeight: devLogsExpanded ? '50vh' : '18vh' }}>
                          {log.raw || log.text || JSON.stringify(log, null, 2)}
                        </pre>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!aiOpsSummary && !devLogs && (
            <div style={{ padding: "1rem", color: C.textDim, fontSize: "0.82rem" }}>
              Sem registros disponíveis no momento.
            </div>
          )}
        </div>
      )}
    </>
  );
}
