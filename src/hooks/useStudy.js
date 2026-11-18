// src/hooks/useStudy.js
// Controla a seleção da sessão de estudo e monta o pool de estudo.

import { useCallback, useMemo, useState } from "react";
import { isDue, isLeech } from "../utils/appCore";

export default function useStudy(cards, persist) {
  const [studyMateria, setStudyMateria] = useState("Todas");
  const [studySub, setStudySub] = useState("Todas");
  const [studyFilter, setStudyFilter] = useState("due");
  const [focusQueue, setFocusQueue] = useState(null);

  const studyPool = useMemo(() => {
    let pool = cards.filter(
      (c) =>
        studyMateria === "Todas" ||
        c.materia === studyMateria ||
        (typeof c.materia === "string" && c.materia.startsWith(`${studyMateria}::`))
    );
    if (studySub !== "Todas") {
      pool = pool.filter(
        (c) =>
          c.submateria === studySub ||
          (typeof c.submateria === "string" && c.submateria.startsWith(`${studySub} > `))
      );
    }
    return pool;
  }, [cards, studyMateria, studySub]);

  const studyDue = useMemo(() => studyPool.filter(isDue).length, [studyPool]);
  const studyNew = useMemo(
    () => studyPool.filter((c) => !(c.reviewHistory?.length > 0) && (Number(c.repetitions) || 0) === 0).length,
    [studyPool]
  );
  const studyLeeches = useMemo(() => studyPool.filter(isLeech).length, [studyPool]);

  const handleSessionEnd = useCallback(
    (failIds) => {
      persist({ lastFails: failIds }, { settingsChanged: true });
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
    studyNew,
    studyLeeches,
    handleSessionEnd,
  };
}

