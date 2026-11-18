// src/hooks/useCards.js
// Gerencia arrays de `cards` e `archived`, e centraliza mutações com delta sync e updatedAt.

import { useCallback, useEffect, useRef, useState } from "react";
import { calculateNextReview, todayLocal } from "../utils/appCore";

const VALID_RATINGS = new Set(["fail", "hard", "good", "easy"]);

function makeReviewLogId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `rev-${crypto.randomUUID()}`;
  }
  return `rev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function useCards(initialCards, initialArchived, persist) {
  const [cards, setCardsState] = useState(initialCards);
  const [archived, setArchivedState] = useState(initialArchived);

  const cardsRef = useRef(cards);
  const archivedRef = useRef(archived);
  const lastReviewLogByCardRef = useRef({});

  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);

  useEffect(() => {
    archivedRef.current = archived;
  }, [archived]);

  const setCards = useCallback((nextOrUpdater) => {
    if (typeof nextOrUpdater === "function") {
      setCardsState((prev) => {
        const next = nextOrUpdater(prev);
        cardsRef.current = next;
        return next;
      });
    } else {
      cardsRef.current = nextOrUpdater;
      setCardsState(nextOrUpdater);
    }
  }, []);

  const setArchived = useCallback((nextOrUpdater) => {
    if (typeof nextOrUpdater === "function") {
      setArchivedState((prev) => {
        const next = nextOrUpdater(prev);
        archivedRef.current = next;
        return next;
      });
    } else {
      archivedRef.current = nextOrUpdater;
      setArchivedState(nextOrUpdater);
    }
  }, []);

  const archiveCard = useCallback(
    (id) => {
      const currentCards = cardsRef.current;
      const currentArchived = archivedRef.current;
      const card = currentCards.find((c) => c.id === id);
      if (!card) return;
      const now = new Date().toISOString();
      const archivedCard = { ...card, archivedAt: now, updatedAt: now };
      const newCards = currentCards.filter((c) => c.id !== id);
      const newArchived = [archivedCard, ...currentArchived];
      setCards(newCards);
      setArchived(newArchived);
      persist(
        { cards: newCards, archived: newArchived },
        { upserts: [{ ...archivedCard, status: "archived" }] }
      );
    },
    [persist, setCards, setArchived]
  );

  const restoreCard = useCallback(
    (id) => {
      const currentCards = cardsRef.current;
      const currentArchived = archivedRef.current;
      const card = currentArchived.find((c) => c.id === id);
      if (!card) return;
      const now = new Date().toISOString();
      const newArchived = currentArchived.filter((c) => c.id !== id);
      const { archivedAt: _archivedAt, status: _status, ...rest } = card;
      const restoredCard = { ...rest, updatedAt: now };
      const newCards = [...currentCards, restoredCard];
      setCards(newCards);
      setArchived(newArchived);
      persist(
        { cards: newCards, archived: newArchived },
        { upserts: [{ ...restoredCard, status: "active" }] }
      );
    },
    [persist, setCards, setArchived]
  );

  const deleteArchived = useCallback(
    (id) => {
      const currentArchived = archivedRef.current;
      const exists = currentArchived.some((c) => c.id === id);
      const newArchived = currentArchived.filter((c) => c.id !== id);
      setArchived(newArchived);
      persist(
        { archived: newArchived },
        exists ? { deletedIds: [id] } : null
      );
    },
    [persist, setArchived]
  );

  const clearArchive = useCallback(() => {
    const currentArchived = archivedRef.current;
    if (!window.confirm(`Excluir ${currentArchived.length} card(s) arquivado(s)?`)) return;
    const deletedIds = currentArchived.map((c) => c.id).filter(Boolean);
    setArchived([]);
    persist(
      { archived: [] },
      deletedIds.length > 0 ? { deletedIds } : null
    );
  }, [persist, setArchived]);

  const updateCard = useCallback(
    (updated) => {
      const currentCards = cardsRef.current;
      const now = new Date().toISOString();
      const cardWithMeta = {
        ...updated,
        createdAt: updated.createdAt || todayLocal(),
        updatedAt: now,
      };
      const isNew = !currentCards.find((c) => c.id === cardWithMeta.id);
      const newCards = isNew
        ? [...currentCards, cardWithMeta]
        : currentCards.map((c) => (c.id === cardWithMeta.id ? cardWithMeta : c));
      setCards(newCards);
      persist(
        { cards: newCards },
        { upserts: [{ ...cardWithMeta, status: "active" }] }
      );
    },
    [persist, setCards]
  );

  const changeMateria = useCallback(
    (id, newM, newSub) => {
      const currentCards = cardsRef.current;
      const now = new Date().toISOString();
      let updatedCard = null;
      const newCards = currentCards.map((c) => {
        if (c.id !== id) return c;
        updatedCard = {
          ...c,
          materia: newM,
          submateria: newSub !== undefined ? newSub : c.submateria,
          updatedAt: now,
        };
        return updatedCard;
      });
      setCards(newCards);
      persist(
        { cards: newCards },
        updatedCard ? { upserts: [{ ...updatedCard, status: "active" }] } : null
      );
    },
    [persist, setCards]
  );

  const handleRate = useCallback(
    (cardId, key, options = {}) => {
      const currentCards = cardsRef.current;
      const card = currentCards.find((c) => c.id === cardId);
      if (!card) return;
      if (!VALID_RATINGS.has(key)) return currentCards;

      const now = new Date().toISOString();
      const intervalBefore = Number(card.interval) || 0;
      const srs = calculateNextReview(card, key, options);
      const updatedCard = { ...card, ...srs, updatedAt: now };
      const newCards = currentCards.map((c) => (c.id === cardId ? updatedCard : c));

      const reviewLogId = makeReviewLogId();
      const stack = lastReviewLogByCardRef.current[cardId] || [];
      stack.push(reviewLogId);
      lastReviewLogByCardRef.current[cardId] = stack;

      const reviewLog = {
        id: reviewLogId,
        cardId,
        rating: key,
        studyDay: options?.today || todayLocal(),
        reviewedAt: now,
        intervalBefore,
        intervalAfter: srs.interval,
        easeAfter: srs.easeFactor,
      };

      setCards(newCards);
      persist(
        { cards: newCards },
        {
          upserts: [{ ...updatedCard, status: "active" }],
          reviewLogs: [reviewLog],
        }
      );
      return newCards;
    },
    [persist, setCards]
  );

  const revertCard = useCallback(
    (cardSnapshot) => {
      if (!cardSnapshot?.id) return;
      const currentCards = cardsRef.current;
      const now = new Date().toISOString();
      const restoredCard = { ...cardSnapshot, updatedAt: now };
      const newCards = currentCards.map((c) => (c.id === cardSnapshot.id ? restoredCard : c));

      const stack = lastReviewLogByCardRef.current[cardSnapshot.id];
      const undoLogId = Array.isArray(stack) && stack.length > 0 ? stack.pop() : null;

      setCards(newCards);
      persist(
        { cards: newCards },
        {
          upserts: [{ ...restoredCard, status: "active" }],
          ...(undoLogId ? { undoReviewLogIds: [undoLogId] } : {}),
        }
      );
      return newCards;
    },
    [persist, setCards]
  );

  const deleteCards = useCallback(
    (ids) => {
      const currentCards = cardsRef.current;
      const idSet = new Set(ids);
      const deletedIds = currentCards.filter((c) => idSet.has(c.id)).map((c) => c.id);
      const newCards = currentCards.filter((c) => !idSet.has(c.id));
      setCards(newCards);
      persist(
        { cards: newCards },
        deletedIds.length > 0 ? { deletedIds } : null
      );
      return newCards;
    },
    [persist, setCards]
  );

  const archiveCards = useCallback(
    (ids) => {
      const currentCards = cardsRef.current;
      const currentArchived = archivedRef.current;
      const idSet = new Set(ids);
      const now = new Date().toISOString();
      const toArchive = currentCards
        .filter((c) => idSet.has(c.id))
        .map((c) => ({ ...c, archivedAt: now, updatedAt: now }));
      if (toArchive.length === 0) return currentCards;

      const remaining = currentCards.filter((c) => !idSet.has(c.id));
      const newArchived = [...currentArchived, ...toArchive];
      setCards(remaining);
      setArchived(newArchived);
      persist(
        { cards: remaining, archived: newArchived },
        { upserts: toArchive.map((c) => ({ ...c, status: "archived" })) }
      );
      return remaining;
    },
    [persist, setCards, setArchived]
  );

  const changeMateriaBatch = useCallback(
    (ids, newM, newSub) => {
      const currentCards = cardsRef.current;
      const idSet = new Set(ids);
      const now = new Date().toISOString();
      const upserts = [];
      const newCards = currentCards.map((c) => {
        if (!idSet.has(c.id)) return c;
        const updated = {
          ...c,
          materia: newM,
          submateria: newSub !== undefined ? newSub : c.submateria,
          updatedAt: now,
        };
        upserts.push({ ...updated, status: "active" });
        return updated;
      });
      setCards(newCards);
      persist(
        { cards: newCards },
        upserts.length > 0 ? { upserts } : null
      );
      return newCards;
    },
    [persist, setCards]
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

