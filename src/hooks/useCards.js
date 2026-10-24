// src/hooks/useCards.js
// Gerencia arrays de `cards` e `archived`, e centraliza mutações que devem persistir.

import { useCallback, useState } from "react";
import { calculateNextReview } from "../utils/appCore";

export default function useCards(initialCards, initialArchived, persist) {
  const [cards, setCards] = useState(initialCards);
  const [archived, setArchived] = useState(initialArchived);

  const archiveCard = useCallback(
    (id) => {
      const card = cards.find((c) => c.id === id);
      if (!card) return;
      const newCards = cards.filter((c) => c.id !== id);
      const newArchived = [{ ...card, archivedAt: new Date().toISOString() }, ...archived];
      setCards(newCards);
      setArchived(newArchived);
      persist({ cards: newCards, archived: newArchived });
    },
    [cards, archived, persist]
  );

  const restoreCard = useCallback(
    (id) => {
      const card = archived.find((c) => c.id === id);
      if (!card) return;
      const newArchived = archived.filter((c) => c.id !== id);
      const { archivedAt: _archivedAt, ...rest } = card;
      const newCards = [...cards, rest];
      setCards(newCards);
      setArchived(newArchived);
      persist({ cards: newCards, archived: newArchived });
    },
    [cards, archived, persist]
  );

  const deleteArchived = useCallback(
    (id) => {
      const newArchived = archived.filter((c) => c.id !== id);
      setArchived(newArchived);
      persist({ archived: newArchived });
    },
    [archived, persist]
  );

  const clearArchive = useCallback(() => {
    if (!window.confirm(`Excluir ${archived.length} card(s) arquivado(s)?`)) return;
    setArchived([]);
    persist({ archived: [] });
  }, [archived, persist]);

  const updateCard = useCallback(
    (updated) => {
      const isNew = !cards.find((c) => c.id === updated.id);
      const newCards = isNew ? [...cards, updated] : cards.map((c) => (c.id === updated.id ? updated : c));
      setCards(newCards);
      persist({ cards: newCards });
    },
    [cards, persist]
  );

  const changeMateria = useCallback(
    (id, newM, newSub) => {
      const newCards = cards.map((c) => (c.id === id ? { ...c, materia: newM, submateria: newSub } : c));
      setCards(newCards);
      persist({ cards: newCards });
    },
    [cards, persist]
  );

  const handleRate = useCallback(
    (cardId, key) => {
      const card = cards.find((c) => c.id === cardId);
      if (!card) return;
      const srs = calculateNextReview(card, key);
      const newCards = cards.map((c) => (c.id === cardId ? { ...c, ...srs } : c));
      setCards(newCards);
      persist({ cards: newCards });
      return newCards;
    },
    [cards, persist]
  );

  const revertCard = useCallback(
    (cardSnapshot) => {
      if (!cardSnapshot?.id) return;
      const newCards = cards.map((c) => (c.id === cardSnapshot.id ? cardSnapshot : c));
      setCards(newCards);
      persist({ cards: newCards });
      return newCards;
    },
    [cards, persist]
  );

  const deleteCards = useCallback(
    (ids) => {
      const idSet = new Set(ids);
      const newCards = cards.filter((c) => !idSet.has(c.id));
      setCards(newCards);
      persist({ cards: newCards });
      return newCards;
    },
    [cards, persist]
  );

  const archiveCards = useCallback(
    (ids) => {
      const idSet = new Set(ids);
      const toArchive = cards.filter((c) => idSet.has(c.id));
      const remaining = cards.filter((c) => !idSet.has(c.id));
      const now = new Date().toISOString();
      const newArchived = [...archived, ...toArchive.map((c) => ({ ...c, archivedAt: now }))];
      setCards(remaining);
      setArchived(newArchived);
      persist({ cards: remaining, archived: newArchived });
      return remaining;
    },
    [cards, archived, persist]
  );

  const changeMateriaBatch = useCallback(
    (ids, newM, newSub = "") => {
      const idSet = new Set(ids);
      const newCards = cards.map((c) => {
        if (!idSet.has(c.id)) return c;
        return {
          ...c,
          materia: newM,
          submateria: newSub !== undefined ? newSub : c.submateria,
        };
      });
      setCards(newCards);
      persist({ cards: newCards });
      return newCards;
    },
    [cards, persist]
  );

  // Importante: mantemos a API do hook igual ao original do App.jsx.
  return {
    cards,
    archived,
    archiveCard,
    archiveCards,
    restoreCard,
    deleteArchived,
    deleteCards,
    clearArchive,
    updateCard,
    changeMateria,
    changeMateriaBatch,
    handleRate,
    revertCard,
    setCards,
    setArchived,
  };
}

