import type { Exploration, Star } from '../types/atlas';

const DB_NAME = 'zhimai_knowledge_atlas_v1';
const DB_VERSION = 1;
const STORE_EXPLORATIONS = 'explorations';
const STORE_STARS = 'stars';
const STORE_UI = 'ui_state';
const FALLBACK_KEY = 'zhimai_knowledge_atlas_fallback_v1';

interface FallbackPayload {
  explorations: Record<string, Exploration>;
  stars: Record<string, Star>;
  ui: Record<string, unknown>;
}

function readFallback(): FallbackPayload {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) return JSON.parse(raw) as FallbackPayload;
  } catch {
    // ignore corrupted local storage
  }
  return { explorations: {}, stars: {}, ui: {} };
}

function writeFallback(data: FallbackPayload): void {
  localStorage.setItem(FALLBACK_KEY, JSON.stringify(data));
}

function tryWriteFallback(data: FallbackPayload): void {
  try {
    writeFallback(data);
  } catch {
    // Non-critical UI state / draft writes should not crash navigation if storage is full
  }
}

function canUseIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined';
}

async function withOpenedDB<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openDB();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_EXPLORATIONS)) {
        db.createObjectStore(STORE_EXPLORATIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_STARS)) {
        const starStore = db.createObjectStore(STORE_STARS, { keyPath: 'id' });
        starStore.createIndex('explorationId', 'explorationId', { unique: true });
      }
      if (!db.objectStoreNames.contains(STORE_UI)) {
        db.createObjectStore(STORE_UI, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本地 IndexedDB 数据库'));
  });
}

export function buildStarFromExploration(exploration: Exploration): Star {
  const root = exploration.graph.nodes.find((n) => n.id === exploration.graph.rootId);
  const visitedSet = new Set(exploration.visitedNodeIds);
  const visitedNodes = exploration.graph.nodes.filter((n) => visitedSet.has(n.id));
  const domains = Array.from(new Set(visitedNodes.flatMap((n) => n.domains))).slice(0, 4);

  return {
    id: `star_${exploration.id}`,
    explorationId: exploration.id,
    title: root?.title ?? '未命名探索',
    domains: domains.length > 0 ? domains : ['主题探索'],
    summary: exploration.completion?.summary ?? root?.summary ?? '',
    nodeCount: exploration.graph.nodes.length,
    sourceCount: exploration.graph.sources.length,
    savedAt: exploration.completion?.savedAt ?? exploration.updatedAt,
  };
}

/**
 * Idempotently save completed exploration & bind 1:1 Star (`star_${exploration.id}`).
 * Re-saving an existing exploration updates the record without duplicating stars.
 */
export async function saveExplorationAndStar(
  exploration: Exploration,
): Promise<{ star: Star; isUpdate: boolean }> {
  const star = buildStarFromExploration(exploration);
  const db = canUseIndexedDB() ? await openDB().catch(() => null) : null;

  if (!db) {
    const data = readFallback();
    const isUpdate = Boolean(data.stars[star.id]);
    data.explorations[exploration.id] = exploration;
    data.stars[star.id] = star;
    data.ui.lastExplorationId = exploration.id;
    writeFallback(data);
    return { star, isUpdate };
  }

  try {
    const isUpdate = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction([STORE_EXPLORATIONS, STORE_STARS, STORE_UI], 'readwrite');
      const starStore = tx.objectStore(STORE_STARS);
      const checkReq = starStore.get(star.id);
      let existed = false;

      checkReq.onsuccess = () => {
        existed = Boolean(checkReq.result);
        tx.objectStore(STORE_EXPLORATIONS).put(exploration);
        starStore.put(star);
        tx.objectStore(STORE_UI).put({ key: 'lastExplorationId', value: exploration.id });
      };

      tx.oncomplete = () => resolve(existed);
      tx.onerror = () => reject(tx.error ?? new Error('本地保存事务失败'));
      tx.onabort = () => reject(tx.error ?? new Error('本地保存事务被中止'));
    });
    return { star, isUpdate };
  } finally {
    // A failed write must reach the UI. Reads still use the opened database.
    db.close();
  }
}

export async function listStars(): Promise<Star[]> {
  if (!canUseIndexedDB()) {
    const data = readFallback();
    return Object.values(data.stars).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  try {
    const stars = await withOpenedDB((db) => new Promise<Star[]>((resolve, reject) => {
      const tx = db.transaction(STORE_STARS, 'readonly');
      const req = tx.objectStore(STORE_STARS).getAll();
      req.onsuccess = () => resolve((req.result as Star[]) ?? []);
      req.onerror = () => reject(req.error);
      tx.onabort = () => reject(tx.error ?? new Error('读取星空事务被中止'));
    }));
    return stars.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    const data = readFallback();
    return Object.values(data.stars).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }
}

export async function getExploration(explorationId: string): Promise<Exploration | null> {
  if (!canUseIndexedDB()) {
    return readFallback().explorations[explorationId] ?? null;
  }

  try {
    return await withOpenedDB((db) => new Promise<Exploration | null>((resolve, reject) => {
      const tx = db.transaction(STORE_EXPLORATIONS, 'readonly');
      const req = tx.objectStore(STORE_EXPLORATIONS).get(explorationId);
      req.onsuccess = () => resolve((req.result as Exploration | undefined) ?? null);
      req.onerror = () => reject(req.error);
      tx.onabort = () => reject(tx.error ?? new Error('读取探索记录事务被中止'));
    }));
  } catch {
    return readFallback().explorations[explorationId] ?? null;
  }
}

export async function setUiValue(key: string, value: unknown): Promise<void> {
  if (!canUseIndexedDB()) {
    const data = readFallback();
    data.ui[key] = value;
    tryWriteFallback(data);
    return;
  }
  try {
    await withOpenedDB((db) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_UI, 'readwrite');
      tx.objectStore(STORE_UI).put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('写入 UI 状态事务被中止'));
    }));
  } catch {
    const data = readFallback();
    data.ui[key] = value;
    tryWriteFallback(data);
  }
}

export async function getUiValue<T>(key: string, defaultValue: T): Promise<T> {
  if (!canUseIndexedDB()) {
    const val = readFallback().ui[key];
    return (val as T | undefined) ?? defaultValue;
  }
  try {
    return await withOpenedDB((db) => new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_UI, 'readonly');
      const req = tx.objectStore(STORE_UI).get(key);
      req.onsuccess = () => {
        const record = req.result as { key: string; value: T } | undefined;
        resolve(record ? record.value : defaultValue);
      };
      req.onerror = () => reject(req.error);
      tx.onabort = () => reject(tx.error ?? new Error('读取 UI 状态事务被中止'));
    }));
  } catch {
    const val = readFallback().ui[key];
    return (val as T | undefined) ?? defaultValue;
  }
}

export async function deleteExplorationAndStar(explorationId: string): Promise<void> {
  const starId = `star_${explorationId}`;
  if (!canUseIndexedDB()) {
    const data = readFallback();
    delete data.explorations[explorationId];
    delete data.stars[starId];
    if (data.ui.lastExplorationId === explorationId) {
      delete data.ui.lastExplorationId;
    }
    writeFallback(data);
    return;
  }

  try {
    await withOpenedDB((db) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_EXPLORATIONS, STORE_STARS], 'readwrite');
      tx.objectStore(STORE_EXPLORATIONS).delete(explorationId);
      tx.objectStore(STORE_STARS).delete(starId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('删除探索记录事务被中止'));
    }));
  } catch {
    const data = readFallback();
    delete data.explorations[explorationId];
    delete data.stars[starId];
    writeFallback(data);
  }
}

const DRAFT_KEY = 'activeDraftExploration';

export async function saveDraftExploration(exploration: Exploration): Promise<void> {
  await setUiValue(DRAFT_KEY, exploration);
}

export async function getDraftExploration(): Promise<Exploration | null> {
  return getUiValue<Exploration | null>(DRAFT_KEY, null);
}

export async function clearDraftExploration(): Promise<void> {
  await setUiValue(DRAFT_KEY, null);
}

export async function clearAllStorage(): Promise<void> {
  try {
    localStorage.removeItem(FALLBACK_KEY);
  } catch {
    // ignore
  }
  if (!canUseIndexedDB()) return;
  try {
    await withOpenedDB((db) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_EXPLORATIONS, STORE_STARS, STORE_UI], 'readwrite');
      tx.objectStore(STORE_EXPLORATIONS).clear();
      tx.objectStore(STORE_STARS).clear();
      tx.objectStore(STORE_UI).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('清空本地存储事务被中止'));
    }));
  } catch {
    // ignore
  }
}
