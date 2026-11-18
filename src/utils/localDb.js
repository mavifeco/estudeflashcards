// src/utils/localDb.js
// Camada local assíncrona sobre IndexedDB (`estudeflashcards_db`) com fallback automático
// em memória (`Map`) para ambientes sem `indexedDB` (ex.: Vitest/Node) e migração de `localStorage["flashcards-v1"]`.

const DB_NAME = "estudeflashcards_db";
const DB_VERSION = 1;
const LEGACY_STORAGE_KEY = "flashcards-v1";

const STORES = {
  CARDS: "cards",
  OUTBOX: "outbox",
  META: "meta",
};

const SETTINGS_META_KEY = "app_settings";
const CURSOR_META_KEY = "sync_cursor";
const MIGRATED_META_KEY = "legacy_migrated";

// Fallback em memória para ambientes sem IndexedDB (Vitest/Node ou modo privado restrito)
const memoryStores = {
  cards: new Map(),
  outbox: new Map(),
  meta: new Map(),
};
let memoryOutboxSeq = 1;
let dbPromise = null;
let initPromise = null;
let lastKnownSnapshot = null;

function cloneSnapshotForBaseline(state = {}) {
  return {
    cards: Array.isArray(state.cards) ? state.cards.map((c) => ({ ...c })) : [],
    archived: Array.isArray(state.archived) ? state.archived.map((c) => ({ ...c })) : [],
    ...extractSettings(state),
    ...(state._updatedAt ? { _updatedAt: state._updatedAt } : {}),
  };
}

export function getLastKnownLocalSnapshot() {
  return lastKnownSnapshot;
}

function hasIndexedDb() {
  return typeof indexedDB !== "undefined";
}

function getMemoryFallbackDb() {
  return { __memory: true };
}

function openDatabase() {
  if (!hasIndexedDb()) {
    return Promise.resolve(getMemoryFallbackDb());
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORES.CARDS)) {
          db.createObjectStore(STORES.CARDS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.OUTBOX)) {
          db.createObjectStore(STORES.OUTBOX, { keyPath: "seq", autoIncrement: true });
        }
        if (!db.objectStoreNames.contains(STORES.META)) {
          db.createObjectStore(STORES.META, { keyPath: "key" });
        }
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(getMemoryFallbackDb());
      req.onblocked = () => resolve(getMemoryFallbackDb());
    } catch {
      resolve(getMemoryFallbackDb());
    }
  });

  return dbPromise;
}

function txPromise(db, storeNames, mode, fn) {
  if (db?.__memory) {
    return Promise.resolve(fn(null));
  }

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeNames, mode);
      let result;
      fn(tx, (val) => {
        result = val;
      });
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    } catch (err) {
      reject(err);
    }
  });
}

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getLocalMeta(key) {
  const db = await openDatabase();
  if (db.__memory) {
    return memoryStores.meta.has(key) ? memoryStores.meta.get(key) : null;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORES.META, "readonly");
      const req = tx.objectStore(STORES.META).get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setLocalMeta(key, value) {
  const db = await openDatabase();
  if (db.__memory) {
    memoryStores.meta.set(key, value);
    return;
  }

  await txPromise(db, [STORES.META], "readwrite", (tx) => {
    tx.objectStore(STORES.META).put({ key, value });
  });
}

async function getAllFromStore(storeName) {
  const db = await openDatabase();
  if (db.__memory) {
    if (storeName === STORES.CARDS) return Array.from(memoryStores.cards.values());
    if (storeName === STORES.OUTBOX) return Array.from(memoryStores.outbox.values()).sort((a, b) => a.seq - b.seq);
    if (storeName === STORES.META) return Array.from(memoryStores.meta.entries()).map(([key, value]) => ({ key, value }));
    return [];
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function extractSettings(state = {}) {
  return {
    streak: state.streak || { count: 0, lastDate: null },
    dark: state.dark ?? "light",
    dailyGoal: state.dailyGoal ?? 20,
    lastFails: Array.isArray(state.lastFails) ? state.lastFails : [],
    statsActivityByDay: state.statsActivityByDay ?? null,
    statsLastGoalEdit: state.statsLastGoalEdit ?? null,
    revisoes: Array.isArray(state.revisoes) ? state.revisoes : [],
    caderno: Array.isArray(state.caderno) ? state.caderno : [],
    statsResetAt: state.statsResetAt ?? null,
  };
}

export async function saveLocalSettings(settings) {
  const clean = extractSettings(settings);
  await setLocalMeta(SETTINGS_META_KEY, clean);
}

export async function saveCardsSnapshot(cards = [], archived = []) {
  const db = await openDatabase();
  const normalized = [
    ...(Array.isArray(cards) ? cards : [])
      .filter((c) => c?.id)
      .map((c) => ({ ...c, status: "active" })),
    ...(Array.isArray(archived) ? archived : [])
      .filter((c) => c?.id)
      .map((c) => ({ ...c, status: "archived" })),
  ];

  if (db.__memory) {
    memoryStores.cards.clear();
    for (const c of normalized) {
      memoryStores.cards.set(c.id, c);
    }
    return;
  }

  await txPromise(db, [STORES.CARDS], "readwrite", (tx) => {
    const store = tx.objectStore(STORES.CARDS);
    store.clear();
    for (const c of normalized) {
      store.put(c);
    }
  });
}

export async function saveLocalStateSnapshot(state = {}) {
  await saveCardsSnapshot(state.cards || [], state.archived || []);
  await saveLocalSettings(state);
  if (state._updatedAt) {
    await setLocalMeta(CURSOR_META_KEY, state._updatedAt);
  }
  lastKnownSnapshot = cloneSnapshotForBaseline(state);
}

export async function upsertLocalCards(cardsList = [], statusOverride = null) {
  const valid = (Array.isArray(cardsList) ? cardsList : []).filter((c) => c?.id);
  if (!valid.length) return;

  const db = await openDatabase();
  if (db.__memory) {
    for (const c of valid) {
      const status = statusOverride || (c.status === "archived" || c.archivedAt ? "archived" : "active");
      memoryStores.cards.set(c.id, { ...c, status });
    }
    return;
  }

  await txPromise(db, [STORES.CARDS], "readwrite", (tx) => {
    const store = tx.objectStore(STORES.CARDS);
    for (const c of valid) {
      const status = statusOverride || (c.status === "archived" || c.archivedAt ? "archived" : "active");
      store.put({ ...c, status });
    }
  });
}

export async function deleteLocalCards(ids = []) {
  const valid = (Array.isArray(ids) ? ids : []).filter(Boolean);
  if (!valid.length) return;

  const db = await openDatabase();
  if (db.__memory) {
    for (const id of valid) memoryStores.cards.delete(id);
    return;
  }

  await txPromise(db, [STORES.CARDS], "readwrite", (tx) => {
    const store = tx.objectStore(STORES.CARDS);
    for (const id of valid) store.delete(id);
  });
}

export async function enqueueOutboxMutation(mutation) {
  const db = await openDatabase();
  const entry = {
    type: mutation?.type || "delta",
    payload: mutation?.payload || mutation || {},
    createdAt: new Date().toISOString(),
  };

  if (db.__memory) {
    const seq = memoryOutboxSeq++;
    const full = { seq, ...entry };
    memoryStores.outbox.set(seq, full);
    return full;
  }

  let assignedSeq = null;
  await txPromise(db, [STORES.OUTBOX], "readwrite", (tx) => {
    const req = tx.objectStore(STORES.OUTBOX).add(entry);
    req.onsuccess = () => {
      assignedSeq = req.result;
    };
  });
  return { seq: assignedSeq, ...entry };
}

export async function getOutboxMutations() {
  return getAllFromStore(STORES.OUTBOX);
}

export async function removeOutboxMutations(seqs = []) {
  const valid = (Array.isArray(seqs) ? seqs : []).filter((s) => s !== null && s !== undefined);
  if (!valid.length) return;

  const db = await openDatabase();
  if (db.__memory) {
    for (const s of valid) memoryStores.outbox.delete(s);
    return;
  }

  await txPromise(db, [STORES.OUTBOX], "readwrite", (tx) => {
    const store = tx.objectStore(STORES.OUTBOX);
    for (const s of valid) store.delete(s);
  });
}

export async function clearOutbox() {
  const db = await openDatabase();
  if (db.__memory) {
    memoryStores.outbox.clear();
    return;
  }

  await txPromise(db, [STORES.OUTBOX], "readwrite", (tx) => {
    tx.objectStore(STORES.OUTBOX).clear();
  });
}

export async function initLocalDb() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    await openDatabase();

    // Migração automática do snapshot legado em localStorage["flashcards-v1"]
    if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const existingCards = await getAllFromStore(STORES.CARDS);
          const alreadyMigrated = await getLocalMeta(MIGRATED_META_KEY);

          if (parsed && typeof parsed === "object" && (!alreadyMigrated || existingCards.length === 0)) {
            await saveLocalStateSnapshot(parsed);
          }
          await setLocalMeta(MIGRATED_META_KEY, true);
          localStorage.removeItem(LEGACY_STORAGE_KEY);
        }
      } catch {
        // Ignora erro de JSON/storage na migração legada sem travar o boot
      }
    }
  })();

  return initPromise;
}

export async function loadLocalState() {
  await initLocalDb();

  const allCards = await getAllFromStore(STORES.CARDS);
  const settings = (await getLocalMeta(SETTINGS_META_KEY)) || {};
  const cursor = await getLocalMeta(CURSOR_META_KEY);

  const cards = [];
  const archived = [];

  for (const item of allCards) {
    if (!item?.id) continue;
    const { status, ...cleanCard } = item;
    if (status === "archived") {
      archived.push(cleanCard);
    } else {
      cards.push(cleanCard);
    }
  }

  const snapshot = {
    cards,
    archived,
    ...extractSettings(settings),
    ...(cursor ? { _updatedAt: cursor } : {}),
  };
  lastKnownSnapshot = cloneSnapshotForBaseline(snapshot);
  return snapshot;
}

export async function clearAllLocalDb() {
  const db = await openDatabase();
  if (db.__memory) {
    memoryStores.cards.clear();
    memoryStores.outbox.clear();
    memoryStores.meta.clear();
  } else {
    await txPromise(db, [STORES.CARDS, STORES.OUTBOX, STORES.META], "readwrite", (tx) => {
      tx.objectStore(STORES.CARDS).clear();
      tx.objectStore(STORES.OUTBOX).clear();
      tx.objectStore(STORES.META).clear();
    });
  }

  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  lastKnownSnapshot = null;
}

export function resetLocalDbForTest() {
  memoryStores.cards.clear();
  memoryStores.outbox.clear();
  memoryStores.meta.clear();
  memoryOutboxSeq = 1;
  dbPromise = null;
  initPromise = null;
  lastKnownSnapshot = null;
}

export { idbRequest };
