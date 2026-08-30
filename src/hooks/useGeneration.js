import { useState, useCallback } from "react";
import { mkId } from "../utils/appCore.js";

export function useGeneration(cards, setCards, persist, derivedMaterias, derivedSubcatMap, setGenUsedToday, setDevLogs) {
  const [input, setInput] = useState("");
  const [genMateria, setGenMateria] = useState("");
  const [genSubmateria, setGenSubmateria] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);

  const handleGenerate = useCallback(async () => {
    if (!input.trim() || loading) return;
    setLoading(true); setStatus(null);
    const mat = genMateria || (derivedMaterias[0] || "Geral");
    const subcats = genSubmateria ? [genSubmateria] : derivedSubcatMap[mat] || [];

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);

    try {
      setStatus({ type: "loading", msg: "gerando" });

      let res;
      try {
        res = await fetch("/api/generate", {
          method: "POST",
          signal: ctrl.signal,
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ payload: input.trim(), subject: mat, subcats, sourceType: "raw_input" }),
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
          return;
        }
        throw new Error(errData.error || `Erro na API: ${res.status}`);
      }

      // Atualiza contador local após geração bem-sucedida
      setGenUsedToday(prev => prev + 1);

      let parsed;
      try {
        const raw = await res.json();
        // Dev response: { cards, logs, elapsed } — normal response: [...]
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
        return;
      }

      const updated = [...cards, ...nc];
      setCards(updated);
      persist({ cards: updated });
      setStatus({ type: "ok", count: nc.length, mat, sub: genSubmateria });
      setInput("");
      setTimeout(() => setStatus(null), 8000);

    } catch (err) {
      clearTimeout(timer);
      setStatus({ type: "err", msg: err.message || "Erro ao gerar." });
    }
    setLoading(false);
  }, [input, loading, genMateria, derivedMaterias, genSubmateria, derivedSubcatMap, cards, persist, setCards, setGenUsedToday, setDevLogs]);

  const handleGenerateFromCadernoBloco = useCallback(async (explicacoes, materia, categoria = "") => {
    if (!explicacoes || !explicacoes.length || loading) return;
    setLoading(true); setStatus(null);
    const exemplosText = (e) => Array.isArray(e) && e.length
      ? e.map((ex, idx) => `Exemplo ${idx + 1}: ${ex}`).join("\n")
      : "";
    const explanationText = explicacoes.map((item, idx) => [
      `BLOCO ${idx + 1}`,
      `DISPOSITIVO:\n${item.dispositivo || ""}`,
      item.fundamentacao ? `FUNDAMENTAÇÃO:\n${item.fundamentacao}` : "",
      item.explicacao ? `EXPLICAÇÃO:\n${item.explicacao}` : "",
      exemplosText(item.exemplos) ? `EXEMPLOS:\n${exemplosText(item.exemplos)}` : "",
      item.jurisprudencia ? `JURISPRUDÊNCIA:\n${item.jurisprudencia}` : "",
    ].filter(Boolean).join("\n\n")).join("\n\n---\n\n");
    const mat = (materia || "").trim() || "Geral";
    const sub = (categoria || "").trim();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      let res;
      try {
        res = await fetch("/api/generate", {
          method: "POST", signal: ctrl.signal, credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ payload: explanationText, subject: mat, subcats: sub ? [sub] : [], sourceType: "explanation_bundle" }),
        });
        clearTimeout(timer);
      } catch (err) {
        clearTimeout(timer);
        if (err.name === "AbortError") throw new Error("Tempo limite (90s).");
        throw err;
      }
      if (!res.ok) {
        let errData; try { errData = await res.json(); } catch { errData = {}; }
        if (res.status === 429 && errData.limitReached) {
          setStatus({ type: "err", msg: errData.error });
          setLoading(false); return;
        }
        throw new Error(errData.error || `Erro na API: ${res.status}`);
      }
      setGenUsedToday(prev => prev + 1);
      let parsed;
      try {
        const raw = await res.json();
        parsed = (raw && !Array.isArray(raw) && Array.isArray(raw.cards)) ? raw.cards : raw;
      } catch { throw new Error("Resposta inválida."); }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        setStatus({ type: "err", msg: "Não foi possível gerar cards." });
        setLoading(false); return;
      }
      const nc = parsed
        .map(item => ({
          front: (item.frente || "").trim(), back: (item.verso_resposta || "").trim(),
          citation: (item.verso_fundamentacao || "").trim(),
          materia: mat, submateria: sub, id: mkId(), createdAt: new Date().toISOString(),
        }))
        .filter(c => c.front.length > 10 && c.back.length > 5);
      if (!nc.length) {
        setStatus({ type: "err", msg: "Não foi possível gerar cards." });
        setLoading(false); return;
      }
      const updated = [...cards, ...nc];
      setCards(updated); persist({ cards: updated });
      setStatus({ type: "ok", count: nc.length });
    } catch (err) {
      clearTimeout(timer);
      setStatus({ type: "err", msg: err.message || "Erro ao gerar." });
    }
    setLoading(false);
  }, [loading, cards, persist, setCards, setGenUsedToday, setDevLogs]);

  return {
    input, setInput,
    genMateria, setGenMateria,
    genSubmateria, setGenSubmateria,
    loading, status, setStatus,
    handleGenerate,
    handleGenerateFromCadernoBloco
  };
}
