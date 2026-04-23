// src/hooks/useStudy.js
// Controla a seleção da sessão de estudo e monta a fila de foco (priorizando erros).

import { useCallback, useMemo, useState } from "react";
import { isDue } from "../utils/appCore";

export default function useStudy(cards, persist) {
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
    handleSessionEnd,
  };
}

