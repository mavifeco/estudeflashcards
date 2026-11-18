// src/utils/syncMerge.js
// Algoritmo de resolução de conflitos para sincronização em nuvem (LWW, tombstones,
// deduplicação de revisões por ID e proteção contra ressurreição após reset/delete).

function getCardLatestActivityTime(card) {
  if (!card) return 0;
  if (card.updatedAt) {
    const t = new Date(card.updatedAt).getTime();
    if (!isNaN(t)) return t;
  }
  const history = card.reviewHistory;
  if (Array.isArray(history) && history.length > 0) {
    const last = history[history.length - 1];
    if (last && (last.reviewedAt || last.date)) {
      const t = new Date(last.reviewedAt || last.date).getTime();
      if (!isNaN(t)) return t;
    }
  }
  if (card.archivedAt) {
    const t = new Date(card.archivedAt).getTime();
    if (!isNaN(t)) return t;
  }
  if (card.createdAt) {
    const t = new Date(card.createdAt).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

function filterHistoryByReset(list = [], statsResetAt = null) {
  if (!statsResetAt) return Array.isArray(list) ? list.filter(Boolean) : [];
  const resetDay = String(statsResetAt).slice(0, 10);
  const resetMs = new Date(statsResetAt).getTime();

  return (Array.isArray(list) ? list : []).filter((item) => {
    if (!item) return false;
    if (item.reviewedAt && Number.isFinite(resetMs)) {
      const t = new Date(item.reviewedAt).getTime();
      if (Number.isFinite(t)) return t > resetMs;
    }
    if (item.date && resetDay) {
      return String(item.date).slice(0, 10) >= resetDay;
    }
    return true;
  });
}

/**
 * Mescla dois arrays de reviewHistory sem colapsar revisões repetidas no mesmo dia (YYYY-MM-DD)
 * e respeitando `statsResetAt` quando fornecido.
 */
function mergeReviewHistories(histA = [], histB = [], statsResetAt = null) {
  const cleanA = filterHistoryByReset(histA, statsResetAt);
  const cleanB = filterHistoryByReset(histB, statsResetAt);

  const byId = new Map();
  const countsA = new Map();
  const countsB = new Map();
  const legacyItems = [];

  for (const item of cleanA) {
    if (item.id) {
      byId.set(item.id, item);
    } else {
      const sig = `${item.reviewedAt || item.date || ""}_${item.key || ""}`;
      countsA.set(sig, (countsA.get(sig) || 0) + 1);
      legacyItems.push({ sig, item, source: "A" });
    }
  }

  for (const item of cleanB) {
    if (item.id) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    } else {
      const sig = `${item.reviewedAt || item.date || ""}_${item.key || ""}`;
      countsB.set(sig, (countsB.get(sig) || 0) + 1);
      legacyItems.push({ sig, item, source: "B" });
    }
  }

  const merged = Array.from(byId.values());
  const emittedCounts = new Map();
  const allSigs = new Set([...countsA.keys(), ...countsB.keys()]);

  for (const entry of legacyItems) {
    if (!allSigs.has(entry.sig)) continue;
    const targetCount = Math.max(countsA.get(entry.sig) || 0, countsB.get(entry.sig) || 0);
    const already = emittedCounts.get(entry.sig) || 0;
    if (already < targetCount) {
      emittedCounts.set(entry.sig, already + 1);
      merged.push(entry.item);
    }
  }

  merged.sort((a, b) => {
    const ta = a.reviewedAt || a.date || "";
    const tb = b.reviewedAt || b.date || "";
    return ta.localeCompare(tb);
  });

  return merged;
}

/**
 * Mescla dois cards com o mesmo ID, preservando `flagged` e `tags` do card mais recente
 * e sem avançar artificialmente `updatedAt` para `Date.now()`.
 */
export function mergeSingleCard(localCard, remoteCard, statsResetAt = null) {
  if (!localCard) return remoteCard;
  if (!remoteCard) return localCard;

  const timeLocal = getCardLatestActivityTime(localCard);
  const timeRemote = getCardLatestActivityTime(remoteCard);

  const baseCard = timeLocal >= timeRemote ? localCard : remoteCard;
  const secondaryCard = timeLocal >= timeRemote ? remoteCard : localCard;

  const mergedHistory = mergeReviewHistories(
    localCard.reviewHistory,
    remoteCard.reviewHistory,
    statsResetAt
  );

  const resolvedTags = Array.isArray(baseCard.tags)
    ? [...baseCard.tags]
    : Array.isArray(secondaryCard.tags)
      ? [...secondaryCard.tags]
      : [];

  const resolvedFlagged = baseCard.flagged !== undefined
    ? Boolean(baseCard.flagged)
    : Boolean(secondaryCard.flagged);

  const maxTime = Math.max(timeLocal, timeRemote);
  const resolvedUpdatedAt = maxTime > 0
    ? new Date(maxTime).toISOString()
    : (baseCard.updatedAt || secondaryCard.updatedAt);

  const result = {
    ...secondaryCard,
    ...baseCard,
    flagged: resolvedFlagged,
    tags: resolvedTags,
    reviewHistory: mergedHistory,
    repetitions: baseCard.repetitions !== undefined ? baseCard.repetitions : secondaryCard.repetitions,
    interval: baseCard.interval !== undefined ? baseCard.interval : secondaryCard.interval,
    easeFactor: baseCard.easeFactor !== undefined ? baseCard.easeFactor : secondaryCard.easeFactor,
    nextReview: baseCard.nextReview !== undefined ? baseCard.nextReview : secondaryCard.nextReview,
  };

  if (resolvedUpdatedAt) {
    result.updatedAt = resolvedUpdatedAt;
  }

  return result;
}

/**
 * Mescla listas de cards de dois dispositivos respeitando tombstones (`deletedCardIds`).
 */
export function mergeCardLists(localCards = [], remoteCards = [], deletedIds = [], statsResetAt = null) {
  const deletedSet = new Set((Array.isArray(deletedIds) ? deletedIds : []).filter(Boolean));
  const remoteMap = new Map();

  for (const c of Array.isArray(remoteCards) ? remoteCards : []) {
    if (c && c.id && !deletedSet.has(c.id)) {
      remoteMap.set(c.id, c);
    }
  }

  const merged = [];
  const processedIds = new Set();

  for (const localCard of Array.isArray(localCards) ? localCards : []) {
    if (!localCard || !localCard.id || deletedSet.has(localCard.id)) continue;
    processedIds.add(localCard.id);

    if (remoteMap.has(localCard.id)) {
      merged.push(mergeSingleCard(localCard, remoteMap.get(localCard.id), statsResetAt));
    } else {
      merged.push(localCard);
    }
  }

  for (const remoteCard of Array.isArray(remoteCards) ? remoteCards : []) {
    if (remoteCard && remoteCard.id && !deletedSet.has(remoteCard.id) && !processedIds.has(remoteCard.id)) {
      merged.push(remoteCard);
    }
  }

  return merged;
}

/**
 * Mescla histórico de atividade diária preservando o maior valor por dia pós-reset.
 */
export function mergeActivityByDay(localStats = {}, remoteStats = {}, statsResetAt = null) {
  const resetDay = statsResetAt ? String(statsResetAt).slice(0, 10) : null;
  const result = {};

  for (const [day, count] of Object.entries(localStats || {})) {
    if (resetDay && day < resetDay) continue;
    result[day] = Number(count) || 0;
  }
  for (const [day, count] of Object.entries(remoteStats || {})) {
    if (resetDay && day < resetDay) continue;
    result[day] = Math.max(result[day] || 0, Number(count) || 0);
  }
  return result;
}

/**
 * Mescla streaks preservando a maior sequência válida recente pós-reset.
 */
export function mergeStreaks(localStreak, remoteStreak, statsResetAt = null) {
  const resetDay = statsResetAt ? String(statsResetAt).slice(0, 10) : null;
  const cleanStreak = (s) => {
    if (!s) return { count: 0, lastDate: null };
    if (resetDay && s.lastDate && s.lastDate < resetDay) {
      return { count: 0, lastDate: null };
    }
    return s;
  };

  const l = cleanStreak(localStreak);
  const r = cleanStreak(remoteStreak);

  const dateLocal = l.lastDate || "";
  const dateRemote = r.lastDate || "";

  if (dateLocal > dateRemote) return l;
  if (dateRemote > dateLocal) return r;
  return {
    count: Math.max(l.count || 0, r.count || 0),
    lastDate: dateLocal || dateRemote || null,
  };
}

/**
 * Deduplica revisões agendadas por `r.id` (evita duplicação de objetos em `new Set`).
 */
export function mergeRevisoes(localRevisoes = [], remoteRevisoes = []) {
  const map = new Map();

  const insert = (item) => {
    if (!item || item._srsSession) return;
    if (typeof item === "object" && item.id !== undefined && item.id !== null) {
      const key = `id:${item.id}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, item);
      } else {
        const tNew = item.updatedAt || "";
        const tOld = existing.updatedAt || "";
        if (tNew >= tOld) map.set(key, item);
      }
    } else {
      const key = `prim:${String(item)}`;
      if (!map.has(key)) map.set(key, item);
    }
  };

  for (const r of Array.isArray(remoteRevisoes) ? remoteRevisoes : []) insert(r);
  for (const r of Array.isArray(localRevisoes) ? localRevisoes : []) insert(r);

  return Array.from(map.values());
}

function maxIsoString(a, b) {
  if (!a) return b || null;
  if (!b) return a || null;
  return a >= b ? a : b;
}

/**
 * Executa a união completa dos estados de dois dispositivos (local e nuvem),
 * garantindo exclusão mútua entre `cards` e `archived`, tombstones, `statsResetAt` e meta diária real.
 */
export function mergeAppState(localState = {}, remoteState = {}) {
  const deletedSet = new Set([
    ...(Array.isArray(localState.deletedCardIds) ? localState.deletedCardIds : []),
    ...(Array.isArray(remoteState.deletedCardIds) ? remoteState.deletedCardIds : []),
  ]);

  const statsResetAt = maxIsoString(localState.statsResetAt, remoteState.statsResetAt);
  const localResetNewer = Boolean(
    localState.statsResetAt && (!remoteState.statsResetAt || localState.statsResetAt > remoteState.statsResetAt)
  );
  const remoteResetNewer = Boolean(
    remoteState.statsResetAt && (!localState.statsResetAt || remoteState.statsResetAt > localState.statsResetAt)
  );

  const localCardsMap = new Map();
  for (const c of Array.isArray(localState.cards) ? localState.cards : []) {
    if (c?.id && !deletedSet.has(c.id)) localCardsMap.set(c.id, { item: c, bucket: "cards" });
  }
  for (const c of Array.isArray(localState.archived) ? localState.archived : []) {
    if (c?.id && !deletedSet.has(c.id)) localCardsMap.set(c.id, { item: c, bucket: "archived" });
  }

  const remoteCardsMap = new Map();
  for (const c of Array.isArray(remoteState.cards) ? remoteState.cards : []) {
    if (c?.id && !deletedSet.has(c.id)) remoteCardsMap.set(c.id, { item: c, bucket: "cards" });
  }
  for (const c of Array.isArray(remoteState.archived) ? remoteState.archived : []) {
    if (c?.id && !deletedSet.has(c.id)) remoteCardsMap.set(c.id, { item: c, bucket: "archived" });
  }

  const allIds = new Set([...localCardsMap.keys(), ...remoteCardsMap.keys()]);
  const mergedCards = [];
  const mergedArchived = [];

  for (const id of allIds) {
    const lEntry = localCardsMap.get(id);
    const rEntry = remoteCardsMap.get(id);

    if (lEntry && rEntry) {
      const mergedCard = mergeSingleCard(lEntry.item, rEntry.item, statsResetAt);
      let targetBucket = lEntry.bucket;

      if (lEntry.bucket !== rEntry.bucket) {
        const tl = getCardLatestActivityTime(lEntry.item);
        const tr = getCardLatestActivityTime(rEntry.item);
        targetBucket = tl >= tr ? lEntry.bucket : rEntry.bucket;
      }

      if (targetBucket === "archived") {
        mergedArchived.push({
          ...mergedCard,
          archivedAt: mergedCard.archivedAt || lEntry.item.archivedAt || rEntry.item.archivedAt || new Date().toISOString(),
        });
      } else {
        const { archivedAt: _archivedAt, ...activeCard } = mergedCard;
        mergedCards.push(activeCard);
      }
    } else if (lEntry) {
      if (lEntry.bucket === "archived") mergedArchived.push(lEntry.item);
      else mergedCards.push(lEntry.item);
    } else if (rEntry) {
      if (rEntry.bucket === "archived") mergedArchived.push(rEntry.item);
      else mergedCards.push(rEntry.item);
    }
  }

  let mergedActivity;
  let mergedStreak;

  if (localResetNewer) {
    mergedActivity = mergeActivityByDay(localState.statsActivityByDay || {}, {}, statsResetAt);
    mergedStreak = mergeStreaks(localState.streak, null, statsResetAt);
  } else if (remoteResetNewer) {
    mergedActivity = mergeActivityByDay({}, remoteState.statsActivityByDay || {}, statsResetAt);
    mergedStreak = mergeStreaks(null, remoteState.streak, statsResetAt);
  } else {
    mergedActivity = mergeActivityByDay(
      localState.statsActivityByDay,
      remoteState.statsActivityByDay,
      statsResetAt
    );
    mergedStreak = mergeStreaks(localState.streak, remoteState.streak, statsResetAt);
  }

  const lastFailsSet = new Set([...(localState.lastFails || []), ...(remoteState.lastFails || [])]);
  const revisoes = mergeRevisoes(localState.revisoes, remoteState.revisoes);

  const localUpdated = localState._updatedAt || "";
  const remoteUpdated = remoteState._updatedAt || "";
  const resolvedDailyGoal = remoteUpdated > localUpdated && remoteState.dailyGoal !== undefined
    ? remoteState.dailyGoal
    : (localState.dailyGoal ?? remoteState.dailyGoal ?? 20);

  const resolvedGoalEdit = remoteUpdated > localUpdated && remoteState.statsLastGoalEdit !== undefined
    ? remoteState.statsLastGoalEdit
    : (localState.statsLastGoalEdit ?? remoteState.statsLastGoalEdit ?? null);

  const resolvedUpdatedAt = maxIsoString(localUpdated, remoteUpdated) || new Date().toISOString();

  return {
    ...remoteState,
    ...localState,
    cards: mergedCards,
    archived: mergedArchived,
    statsActivityByDay: Object.keys(mergedActivity).length > 0 || statsResetAt ? mergedActivity : null,
    streak: mergedStreak,
    lastFails: Array.from(lastFailsSet),
    revisoes,
    dailyGoal: resolvedDailyGoal,
    statsLastGoalEdit: resolvedGoalEdit,
    dark: localState.dark || remoteState.dark || "light",
    statsResetAt: statsResetAt || null,
    _mergedAt: new Date().toISOString(),
    _updatedAt: resolvedUpdatedAt,
  };
}

/**
 * Aplica resposta incremental `?since=` v2 sobre o estado local atual.
 */
export function applyServerDelta(localState = {}, delta = {}) {
  const deletedSet = new Set(Array.isArray(delta.deletedCardIds) ? delta.deletedCardIds : []);
  const activeMap = new Map();
  const archivedMap = new Map();

  for (const c of Array.isArray(localState.cards) ? localState.cards : []) {
    if (c?.id && !deletedSet.has(c.id)) activeMap.set(c.id, c);
  }
  for (const c of Array.isArray(localState.archived) ? localState.archived : []) {
    if (c?.id && !deletedSet.has(c.id)) archivedMap.set(c.id, c);
  }

  const statsResetAt = maxIsoString(localState.statsResetAt, delta.settings?.statsResetAt);

  for (const remoteCard of Array.isArray(delta.upsertedCards) ? delta.upsertedCards : []) {
    if (!remoteCard?.id || deletedSet.has(remoteCard.id)) continue;

    const existing = activeMap.get(remoteCard.id) || archivedMap.get(remoteCard.id);
    const isRemoteArchived = remoteCard.status === "archived" || Boolean(remoteCard.archivedAt);
    const { status: _status, ...cleanRemote } = remoteCard;

    let finalCard = cleanRemote;
    let targetArchived = isRemoteArchived;

    if (existing) {
      const merged = mergeSingleCard(existing, cleanRemote, statsResetAt);
      const tLocal = getCardLatestActivityTime(existing);
      const tRemote = getCardLatestActivityTime(cleanRemote);
      targetArchived = tRemote >= tLocal ? isRemoteArchived : archivedMap.has(remoteCard.id);
      finalCard = merged;
    }

    activeMap.delete(remoteCard.id);
    archivedMap.delete(remoteCard.id);

    if (targetArchived) {
      archivedMap.set(remoteCard.id, {
        ...finalCard,
        archivedAt: finalCard.archivedAt || new Date().toISOString(),
      });
    } else {
      const { archivedAt: _archivedAt, ...activeCard } = finalCard;
      activeMap.set(remoteCard.id, activeCard);
    }
  }

  const settings = delta.settings || {};
  const hasRemoteSettings = Boolean(delta.settings && typeof delta.settings === "object");

  const nextState = {
    ...localState,
    cards: Array.from(activeMap.values()),
    archived: Array.from(archivedMap.values()),
    ...(hasRemoteSettings
      ? {
          dailyGoal: settings.dailyGoal ?? localState.dailyGoal ?? 20,
          statsLastGoalEdit: settings.statsLastGoalEdit !== undefined ? settings.statsLastGoalEdit : localState.statsLastGoalEdit,
          dark: settings.dark || localState.dark || "light",
          streak: settings.streak || localState.streak || { count: 0, lastDate: null },
          lastFails: settings.lastFails ?? localState.lastFails ?? [],
          statsActivityByDay: settings.statsActivityByDay !== undefined ? settings.statsActivityByDay : localState.statsActivityByDay,
          revisoes: settings.revisoes !== undefined
            ? mergeRevisoes(localState.revisoes, settings.revisoes)
            : (localState.revisoes || []),
          caderno: settings.caderno ?? localState.caderno ?? [],
          statsResetAt: statsResetAt || null,
        }
      : {}),
    _updatedAt: delta.updatedAt || localState._updatedAt || new Date().toISOString(),
  };

  return nextState;
}
