// useStudy.js - file purpose: .js code
// src/hooks/useStudy.js
// Controla a seleção da sessão de estudo e monta a fila de foco (priorizando erros).

import { useCallback, useMemo, useState } from "react";
import { buildQueue, isDue } from "../utils/appCore";

export default function useStudy(cards, _materias, subcatMap, lastFails, handleRate, persist) {
  // _materias e handleRate ficam apenas para manter compatibilidade com a assinatura do App.jsx original.
  // A lógica atual do App usa apenas cards/mapeamentos + filtros internos.
  void _materias;
  void subcatMap;
  void handleRate;

  const [studyMateria, setStudyMateria] = useState("Todas");
  const [studySub, setStudySub] = useState("Todas");
  const [studyFilter, setStudyFilter] = useState("due");
  const [focusQueue, setFocusQueue] = useState(null);

  const studyPool = useMemo(() => {
    let pool = cards.filter((c) => studyMateria === "Todas" || c.materia === studyMateria);
    if (studySub !== "Todas") pool = pool.filter((c) => c.submateria === studySub);
    return pool;
  }, [cards, studyMateria, studySub]);

  const studyDue = useMemo(() => studyPool.filter(isDue).length, [studyPool]);
  const quickCnt = useMemo(() => studyPool.filter((c) => lastFails.includes(c.id)).length, [studyPool, lastFails]);

  const startFocus = useCallback(() => {
    let pool = cards.filter((c) => studyMateria === "Todas" || c.materia === studyMateria);
    if (studySub !== "Todas") pool = pool.filter((c) => c.submateria === studySub);
    if (studyFilter === "due") pool = pool.filter(isDue);
    if (studyFilter === "quick") pool = pool.filter((c) => lastFails.includes(c.id));
    if (!pool.length) return;
    setFocusQueue(buildQueue(pool));
  }, [cards, studyMateria, studySub, studyFilter, lastFails]);

  const handleSessionEnd = useCallback(
    (failIds) => {
      persist({ lastFails: failIds });
    },
    [persist]
  );

  return {
    studyMateria,
    setStudyMateria,
    studySub,
    setStudySub,
    studyFilter,
    setStudyFilter,
    focusQueue,
    setFocusQueue,
    studyPool,
    studyDue,
    quickCnt,
    startFocus,
    handleSessionEnd,
  };
}

