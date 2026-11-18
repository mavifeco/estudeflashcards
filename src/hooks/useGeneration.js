import { useState, useCallback, useRef } from "react";
import { mkId, hasCloze } from "../utils/appCore.js";

export function useGeneration(cards, setCards, persist, derivedMaterias, derivedSubcatMap, setGenUsedToday, setDevLogs) {
  const [input, setInput] = useState("");
  const [genMateria, setGenMateria] = useState("");
  const [genSubmateria, setGenSubmateria] = useState("");
  const [studyMode, setStudyMode] = useState("padrao");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [streamingCards, setStreamingCards] = useState([]);
  const abortCtrlRef = useRef(null);

  const cancelGeneration = useCallback(() => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort("user_cancelled");
      abortCtrlRef.current = null;
    }
  }, []);

  const handleGenerate = useCallback(async () => {
    if (!input.trim() || loading) return;
    setLoading(true); setStatus(null); setStreamingCards([]);
    const mat = genMateria || (derivedMaterias[0] || "Geral");
    const subcats = genSubmateria ? [genSubmateria] : derivedSubcatMap[mat] || [];

    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;
    const timer = setTimeout(() => ctrl.abort("timeout"), 90000);

    const formatGeneratedCard = (item) => {
      const nowIso = new Date().toISOString();
      const frontText = (item.frente || "").trim();
      const backText = (item.verso_resposta || "").trim();
      const citationText = (item.verso_fundamentacao || "").trim();
      const resolvedCardType = hasCloze(frontText)
        ? "cloze"
        : (studyMode === "cebraspe" || item.tipo === "certo_errado")
          ? "certo_errado"
          : "basic";

      return {
        front: frontText,
        back: backText,
        citation: citationText,
        materia: mat,
        submateria: genSubmateria,
        cardType: resolvedCardType,
        id: mkId(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    };

    try {
      setStatus({ type: "loading", msg: "gerando" });

      let res;
      try {
        res = await fetch("/api/generate", {
          method: "POST",
          signal: ctrl.signal,
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            payload: input.trim(),
            subject: mat,
            subcats,
            sourceType: "raw_input",
            studyMode,
            stream: true,
          }),
        });
        clearTimeout(timer);
      } catch (err) {
        clearTimeout(timer);
        if (err?.name === "AbortError" || ctrl.signal.aborted) {
          if (ctrl.signal.reason === "user_cancelled") {
            throw new Error("Geração cancelada.");
          }
          throw new Error("Tempo limite (90s).");
        }
        throw err;
      }

      if (!res.ok) {
        let errData;
        try { errData = await res.json(); } catch { errData = {}; }
        if (res.status === 429 && errData.limitReached) {
          setStatus({ type: "err", msg: errData.error });
          setLoading(false);
          setStreamingCards([]);
          abortCtrlRef.current = null;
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
          let readRes;
          try {
            readRes = await reader.read();
          } catch (readErr) {
            if (ctrl.signal.reason === "user_cancelled") {
              throw new Error("Geração cancelada.");
            }
            if (readErr?.name === "AbortError") {
              throw new Error("Tempo limite (90s).");
            }
            throw readErr;
          }
          const { done, value } = readRes;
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
                const formatted = formatGeneratedCard(event.card);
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
          abortCtrlRef.current = null;
          return;
        }

        setGenUsedToday(prev => prev + 1);
        const updated = [...cards, ...accumulated];
        setCards(updated);
        persist({ cards: updated }, { upserts: accumulated });
        setStatus({ type: "ok", count: accumulated.length, mat, sub: genSubmateria });
        setInput("");
        setStreamingCards([]);
        setTimeout(() => setStatus(null), 8000);
        setLoading(false);
        abortCtrlRef.current = null;
        return;
      }

      // ── Fallback padrão para resposta JSON completa ────────────────────────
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
        setStatus({ type: "err", msg: "Texto insuficiente para gerar flashcards." });
        setLoading(false);
        setStreamingCards([]);
        abortCtrlRef.current = null;
        return;
      }

      const nc = parsed
        .map(formatGeneratedCard)
        .filter(c => c.front.length > 10 && c.back.length > 5);

      if (!nc.length) {
        setStatus({ type: "err", msg: "Não foi possível gerar cards. Tente novamente." });
        setLoading(false);
        setStreamingCards([]);
        abortCtrlRef.current = null;
        return;
      }

      setGenUsedToday(prev => prev + 1);
      const updated = [...cards, ...nc];
      setCards(updated);
      persist({ cards: updated }, { upserts: nc });
      setStatus({ type: "ok", count: nc.length, mat, sub: genSubmateria });
      setInput("");
      setStreamingCards([]);
      setTimeout(() => setStatus(null), 8000);

    } catch (err) {
      clearTimeout(timer);
      setStatus({ type: "err", msg: err.message || "Erro ao gerar." });
      setStreamingCards([]);
    }
    abortCtrlRef.current = null;
    setLoading(false);
  }, [input, loading, genMateria, derivedMaterias, genSubmateria, derivedSubcatMap, studyMode, cards, persist, setCards, setGenUsedToday, setDevLogs]);

  return {
    input, setInput,
    genMateria, setGenMateria,
    genSubmateria, setGenSubmateria,
    studyMode, setStudyMode,
    loading, status, setStatus,
    streamingCards,
    handleGenerate,
    cancelGeneration,
  };
}
