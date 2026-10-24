// src/utils/syncMerge.js
// Algoritmo de resolução inteligente de conflitos para sincronização em nuvem (bidirectional merge).

/**
 * Retorna o timestamp de última revisão ou atualização do card.
 */
function getCardLatestActivityTime(card) {
  if (!card) return 0;
  if (card.updatedAt) {
    const t = new Date(card.updatedAt).getTime();
    if (!isNaN(t)) return t;
  }
  const history = card.reviewHistory;
  if (Array.isArray(history) && history.length > 0) {
    const last = history[history.length - 1];
    if (last && last.date) {
      const t = new Date(last.date).getTime();
      if (!isNaN(t)) return t;
    }
  }
  if (card.createdAt) {
    const t = new Date(card.createdAt).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

/**
 * Mescla dois arrays de reviewHistory mantendo até 50 itens sem duplicações exatas.
 */
function mergeReviewHistories(histA = [], histB = []) {
  const combined = [...histA, ...histB];
  const seen = new Set();
  const deduped = [];

  for (const item of combined) {
    if (!item) continue;
    const key = `${item.date || ""}_${item.key || ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }

  // Ordena por data crescente
  deduped.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  return deduped.slice(-50);
}

/**
 * Mescla dois cards com o mesmo ID, preservando as revisões mais recentes.
 */
export function mergeSingleCard(localCard, remoteCard) {
  if (!localCard) return remoteCard;
  if (!remoteCard) return localCard;

  const timeLocal = getCardLatestActivityTime(localCard);
  const timeRemote = getCardLatestActivityTime(remoteCard);

  // O card com atividade mais recente fornece o agendamento SRS atual
  const baseCard = timeLocal >= timeRemote ? localCard : remoteCard;
  const secondaryCard = timeLocal >= timeRemote ? remoteCard : localCard;

  const mergedHistory = mergeReviewHistories(localCard.reviewHistory, remoteCard.reviewHistory);

  return {
    ...secondaryCard,
    ...baseCard,
    flagged: localCard.flagged || remoteCard.flagged,
    tags: Array.from(new Set([...(localCard.tags || []), ...(remoteCard.tags || [])])),
    reviewHistory: mergedHistory,
    repetitions: baseCard.repetitions !== undefined ? baseCard.repetitions : secondaryCard.repetitions,
    interval: baseCard.interval !== undefined ? baseCard.interval : secondaryCard.interval,
    easeFactor: baseCard.easeFactor !== undefined ? baseCard.easeFactor : secondaryCard.easeFactor,
    nextReview: baseCard.nextReview || secondaryCard.nextReview,
    updatedAt: new Date(Math.max(timeLocal, timeRemote, Date.now())).toISOString(),
  };
}

/**
 * Mescla listas de cards de dois dispositivos.
 */
export function mergeCardLists(localCards = [], remoteCards = []) {
  const remoteMap = new Map();
  for (const c of remoteCards) {
    if (c && c.id) remoteMap.set(c.id, c);
  }

  const merged = [];
  const processedIds = new Set();

  for (const localCard of localCards) {
    if (!localCard || !localCard.id) continue;
    processedIds.add(localCard.id);

    if (remoteMap.has(localCard.id)) {
      merged.push(mergeSingleCard(localCard, remoteMap.get(localCard.id)));
    } else {
      // Card criado apenas localmente
      merged.push(localCard);
    }
  }

  // Adiciona cards que só existiam remotamente
  for (const remoteCard of remoteCards) {
    if (remoteCard && remoteCard.id && !processedIds.has(remoteCard.id)) {
      merged.push(remoteCard);
    }
  }

  return merged;
}

/**
 * Mescla histórico de atividade diária (statsActivityByDay) somando ou usando o maior valor de cada dia.
 */
export function mergeActivityByDay(localStats = {}, remoteStats = {}) {
  const result = { ...(localStats || {}) };
  for (const [day, count] of Object.entries(remoteStats || {})) {
    result[day] = Math.max(result[day] || 0, count || 0);
  }
  return result;
}

/**
 * Mescla streaks preservando a maior sequência válida recente.
 */
export function mergeStreaks(localStreak, remoteStreak) {
  if (!localStreak) return remoteStreak || { count: 0, lastDate: null };
  if (!remoteStreak) return localStreak || { count: 0, lastDate: null };

  const dateLocal = localStreak.lastDate || "";
  const dateRemote = remoteStreak.lastDate || "";

  if (dateLocal > dateRemote) return localStreak;
  if (dateRemote > dateLocal) return remoteStreak;
  return {
    count: Math.max(localStreak.count || 0, remoteStreak.count || 0),
    lastDate: dateLocal || dateRemote || null,
  };
}

/**
 * Executa a união completa dos estados de dois dispositivos (local e nuvem).
 */
export function mergeAppState(localState = {}, remoteState = {}) {
  const mergedCards = mergeCardLists(localState.cards || [], remoteState.cards || []);
  const mergedArchived = mergeCardLists(localState.archived || [], remoteState.archived || []);
  const mergedActivity = mergeActivityByDay(localState.statsActivityByDay, remoteState.statsActivityByDay);
  const mergedStreak = mergeStreaks(localState.streak, remoteState.streak);

  // Unifica lastFails
  const lastFailsSet = new Set([...(localState.lastFails || []), ...(remoteState.lastFails || [])]);

  // Unifica revisões agendadas
  const revisoesSet = new Set([...(localState.revisoes || []), ...(remoteState.revisoes || [])]);

  const timestamp = new Date().toISOString();

  return {
    ...remoteState,
    ...localState,
    cards: mergedCards,
    archived: mergedArchived,
    statsActivityByDay: mergedActivity,
    streak: mergedStreak,
    lastFails: Array.from(lastFailsSet),
    revisoes: Array.from(revisoesSet),
    dailyGoal: Math.max(localState.dailyGoal || 20, remoteState.dailyGoal || 20),
    dark: localState.dark || remoteState.dark || "light",
    _mergedAt: timestamp,
    _updatedAt: timestamp,
  };
}
