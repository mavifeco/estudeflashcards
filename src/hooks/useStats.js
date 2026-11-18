// src/hooks/useStats.js
// Calcula estatísticas derivadas dos cards (fila de aprendizado, KPIs, sanguessugas e séries temporais).

import { useMemo } from "react";
import { errRate, isDue, isLeech, isMastered, isMature, pastDateLocal, todayLocal } from "../utils/appCore";

const isNewCard = (c) => !c.reviewHistory?.length && !(Number(c.repetitions) > 0);

export default function useStats(cards, materias, subcatMap) {
  const today = todayLocal();

  const dueAll = useMemo(() => cards.filter(isDue).length, [cards]);

  const todayReviewed = useMemo(
    () => cards.reduce((s, c) => s + (c.reviewHistory?.filter((r) => r.date === today).length || 0), 0),
    [cards, today]
  );

  const newCards = useMemo(() => cards.filter(isNewCard).length, [cards]);

  // Aprendendo: já revisado (ou com repetições) mas ainda não dominado
  const learning = useMemo(
    () => cards.filter((c) => !isNewCard(c) && !isMastered(c)).length,
    [cards]
  );

  // Dominado: critério completo em isMastered (repetitions >= 3, interval >= 14, easeFactor >= 2.0)
  const mastered = useMemo(() => cards.filter(isMastered).length, [cards]);

  // Maduro: intervalo atual >= 21 dias (definição Anki)
  const mature = useMemo(() => cards.filter(isMature).length, [cards]);

  // Sanguessugas (leeches): lapses >= 6 ou falhas >= 6
  const leeches = useMemo(() => cards.filter(isLeech).length, [cards]);

  const mStats = useMemo(
    () =>
      materias
        .map((m) => {
          const mc = cards.filter((c) => c.materia === m);
          const listedSubcats = subcatMap?.[m] || [];
          const cardSubcats = mc.map((c) => c.submateria).filter((s) => typeof s === "string" && s.trim() !== "");
          const subcats = [...new Set([...listedSubcats, ...cardSubcats])];

          // Calcula errRate somente sobre cards que foram respondidos ao menos 1×
          // Retorna null quando nenhum foi respondido (evita distorção pela média com 0s)
          const calcErrRate = (arr) => {
            const reviewed = arr.filter((c) => c.reviewHistory?.length > 0);
            return reviewed.length ? reviewed.reduce((a, c) => a + errRate(c), 0) / reviewed.length : null;
          };

          const subcatStats = subcats.map((s) => {
            const sc = mc.filter((c) => c.submateria === s);
            return {
              sub: s,
              count: sc.length,
              mastered: sc.filter(isMastered).length,
              mature: sc.filter(isMature).length,
              due: sc.filter(isDue).length,
              errRate: calcErrRate(sc),
            };
          });

          const general = mc.filter((c) => !c.submateria || c.submateria === "");
          if (general.length > 0) {
            subcatStats.unshift({
              sub: "(Geral)",
              count: general.length,
              mastered: general.filter(isMastered).length,
              mature: general.filter(isMature).length,
              due: general.filter(isDue).length,
              errRate: calcErrRate(general),
            });
          }

          return {
            materia: m,
            count: mc.length,
            mastered: mc.filter(isMastered).length,
            mature: mc.filter(isMature).length,
            due: mc.filter(isDue).length,
            errRate: calcErrRate(mc),
            subcatStats,
          };
        })
        .filter((s) => s.count > 0),
    [cards, materias, subcatMap]
  );

  const last7 = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const cnt = cards.reduce((s, c) => s + (c.reviewHistory?.filter((r) => r.date === ds).length || 0), 0);
      return { ds, cnt, label: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][d.getDay()] };
    }).reverse();
  }, [cards]);

  const last7Detailed = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

      const counts = { fail: 0, hard: 0, good: 0, easy: 0 };
      let total = 0;

      cards.forEach((c) =>
        (c.reviewHistory || []).forEach((r) => {
          if (r.date === ds && counts[r.key] !== undefined) {
            counts[r.key]++;
            total++;
          }
        })
      );

      return { ds, total, counts, byKey: counts, label: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][d.getDay()], isToday: ds === today };
    });
  }, [cards, today]);

  // Escala garantida 0–100 (inteiro) ou null se < 5 revisões nos últimos 30 dias
  const retentionRate = useMemo(() => {
    const cutoff = pastDateLocal(30);
    let total = 0;
    let positive = 0;

    cards.forEach((c) =>
      (c.reviewHistory || []).forEach((r) => {
        if (r.date >= cutoff) {
          total++;
          if (r.key === "good" || r.key === "easy") positive++;
        }
      })
    );

    if (total < 5) return null;
    return Math.min(100, Math.max(0, Math.round((positive / total) * 100)));
  }, [cards]);

  return {
    dueAll,
    todayReviewed,
    newCards,
    learning,
    mastered,
    mature,
    leeches,
    mStats,
    last7,
    last7Detailed,
    retentionRate,
    maxDay: Math.max(...last7.map((d) => d.cnt), 1),
  };
}