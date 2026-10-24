import { useState, useCallback } from "react";
import { mkId } from "../utils/appCore.js";

export function useGeneration(cards, setCards, persist, derivedMaterias, derivedSubcatMap, setGenUsedToday, setDevLogs, authToken) {
  const [input, setInput] = useState("");
  const [genMateria, setGenMateria] = useState("");
  const [genSubmateria, setGenSubmateria] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [streamingCards, setStreamingCards] = useState([]);

  const handleGenerate = useCallback(async () => {
    if (!input.trim() || loading) return;
    setLoading(true); setStatus(null); setStreamingCards([]);
    const mat = genMateria || (derivedMaterias[0] || "Geral");
    const subcats = genSubmateria ? [genSubmateria] : derivedSubcatMap[mat] || [];

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);

    try {
      setStatus({ type: "loading", msg: "gerando" });

      const headers = { "Content-Type": "application/json" };
      const token = authToken || (typeof window !== "undefined" ? localStorage.getItem("authToken") : null);
      if (token) headers.Authorization = `Bearer ${token}`;

      let res;
      try {
        res = await fetch("/api/generate", {
          method: "POST",
          signal: ctrl.signal,
          credentials: "include",
          headers,
          body: JSON.stringify({ payload: input.trim(), subject: mat, subcats, sourceType: "raw_input", stream: true }),
        });
        clearTimeout(timer);
      } catch (err) {
        clearTimeout(timer);
        if (err.name === "AbortError") throw new Error("Tempo limite (90s).");
        throw err;
      }

      if (!res.ok) {
        let errData;
        try { errData = await res.json(); } catch { errData = {}; }
        if (res.status === 429 && errData.limitReached) {
          setStatus({ type: "err", msg: errData.error });
          setLoading(false);
          setStreamingCards([]);
          return;
        }
        throw new Error(errData.error || `Erro na API: ${res.status}`);
      }

      const contentType = res.headers.get("content-type") || "";

      // ── Processamento de Streaming SSE (Item 4.2) ──────────────────────────
      if (contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let streamBuffer = "";
        const accumulated = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          streamBuffer += decoder.decode(value, { stream: true });
          const parts = streamBuffer.split("\n\n");
          streamBuffer = parts.pop() || "";

          for (const block of parts) {
            const trimmed = block.trim();
            if (!trimmed.startsWith("data:")) continue;
            const dataStr = trimmed.replace(/^data:\s*/, "");

            try {
              const event = JSON.parse(dataStr);
              if (event.type === "card" && event.card) {
                const item = event.card;
                const formatted = {
                  front: (item.frente || "").trim(),
                  back: (item.verso_resposta || "").trim(),
                  citation: (item.verso_fundamentacao || "").trim(),
                  materia: mat,
                  submateria: genSubmateria,
                  id: mkId(),
                  createdAt: new Date().toISOString(),
                };

                if (formatted.front.length > 5 && formatted.back.length > 3) {
                  accumulated.push(formatted);
                  setStreamingCards([...accumulated]);
                }
              } else if (event.type === "error") {
                throw new Error(event.error || "Erro no fluxo de IA.");
              }
            } catch (e) {
              if (e.message && !e.message.includes("JSON")) throw e;
            }
          }
        }

        if (!accumulated.length) {
          setStatus({ type: "err", msg: "Não foi possível gerar cards. Tente novamente." });
          setLoading(false);
          setStreamingCards([]);
          return;
        }

        setGenUsedToday(prev => prev + 1);
        const updated = [...cards, ...accumulated];
        setCards(updated);
        persist({ cards: updated });
        setStatus({ type: "ok", count: accumulated.length, mat, sub: genSubmateria });
        setInput("");
        setStreamingCards([]);
        setTimeout(() => setStatus(null), 8000);
        setLoading(false);
        return;
      }

      // ── Fallback padrão para resposta JSON completa ────────────────────────
      setGenUsedToday(prev => prev + 1);

      let parsed;
      try {
        const raw = await res.json();
        if (raw && !Array.isArray(raw) && Array.isArray(raw.cards)) {
          parsed = raw.cards;
          if (raw.logs) setDevLogs({ endpoint: "generate", logs: raw.logs, elapsed: raw.elapsed, ts: Date.now() });
        } else {
          parsed = raw;
        }
      } catch {
        throw new Error("Resposta inválida da IA. Tente novamente.");
      }

      if (!Array.isArray(parsed) || parsed.length === 0) {
        setStatus({ type: "err", msg: "Texto insuficiente para gerar cards jurídicos." });
        setLoading(false);
        setStreamingCards([]);
        return;
      }

      const nc = parsed
        .map(item => ({
          front:    (item.frente || "").trim(),
          back:     (item.verso_resposta || "").trim(),
          citation: (item.verso_fundamentacao || "").trim(),
          materia:    mat,
          submateria: genSubmateria,
          id: mkId(),
          createdAt: new Date().toISOString(),
        }))
        .filter(c => c.front.length > 10 && c.back.length > 5);

      if (!nc.length) {
        setStatus({ type: "err", msg: "Não foi possível gerar cards. Tente novamente." });
        setLoading(false);
        setStreamingCards([]);
        return;
      }

      const updated = [...cards, ...nc];
      setCards(updated);
      persist({ cards: updated });
      setStatus({ type: "ok", count: nc.length, mat, sub: genSubmateria });
      setInput("");
      setStreamingCards([]);
      setTimeout(() => setStatus(null), 8000);

    } catch (err) {
      clearTimeout(timer);
      setStatus({ type: "err", msg: err.message || "Erro ao gerar." });
      setStreamingCards([]);
    }
    setLoading(false);
  }, [input, loading, genMateria, derivedMaterias, genSubmateria, derivedSubcatMap, cards, persist, setCards, setGenUsedToday, setDevLogs, authToken]);

  return {
    input, setInput,
    genMateria, setGenMateria,
    genSubmateria, setGenSubmateria,
    loading, status, setStatus,
    streamingCards,
    handleGenerate,
  };
}
