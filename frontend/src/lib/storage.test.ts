import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllStorage,
  clearDraftExploration,
  deleteExplorationAndStar,
  getDraftExploration,
  getExploration,
  getUiValue,
  listStars,
  saveDraftExploration,
  saveExplorationAndStar,
  setUiValue,
} from './storage';
import type { Exploration } from '../types/atlas';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function makeCompletedExploration(id: string): Exploration {
  return {
    id,
    version: 1,
    graph: {
      rootId: 'n_root',
      nodes: [
        {
          id: 'n_root',
          type: 'question',
          title: '城市地铁为何亏损？',
          summary: '根问题摘要',
          domains: ['城市经济'],
          sourceIds: ['s1'],
          state: 'disputed',
        },
        {
          id: 'n_ext',
          type: 'concept',
          title: '土地增值与外部性',
          summary: '跨领域视角',
          domains: ['公共政策'],
          sourceIds: ['s1'],
          state: 'supported',
        },
      ],
      edges: [
        {
          id: 'e1',
          from: 'n_root',
          to: 'n_ext',
          relation: 'explains',
          parentReason: '从外部性解释票箱之外收益',
          rootReason: '解释亏损原因与综合社会回报',
          novelty: '引入票箱外土地溢价视角',
          sourceIds: ['s1'],
          state: 'supported',
        },
      ],
      sources: [
        {
          id: 's1',
          url: 'https://www.zhihu.com/',
          title: '来源 1',
          author: null,
          kind: 'zhihu',
          access: 'summary',
          retrievedAt: '2026-11-25T16:00:00Z',
        },
      ],
    },
    nodePositions: { n_root: { x: 40, y: 80 }, n_ext: { x: 360, y: 80 } },
    activeNodeId: 'n_ext',
    visitedNodeIds: ['n_root', 'n_ext'],
    pathNodeIds: ['n_root', 'n_ext'],
    weakSuggestions: [],
    status: 'completed',
    createdAt: '2026-11-25T16:00:00Z',
    updatedAt: '2026-11-25T16:00:00Z',
    completion: {
      summary: '已完成总结',
      sourceIds: ['s1'],
      savedAt: '2026-11-25T16:05:00Z',
    },
  };
}

describe('storage fallback & idempotent star persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(async () => {
    await clearAllStorage();
    vi.unstubAllGlobals();
  });

  it('saves exploration and star idempotently without duplicating stars on re-save', async () => {
    const exp = makeCompletedExploration('exp_day2_1');

    const first = await saveExplorationAndStar(exp);
    expect(first.isUpdate).toBe(false);
    expect(first.star.id).toBe('star_exp_day2_1');
    expect((await listStars())).toHaveLength(1);

    const updatedExp: Exploration = {
      ...exp,
      updatedAt: '2026-11-25T16:20:00Z',
      completion: {
        summary: '更新后的总结',
        sourceIds: ['s1'],
        savedAt: '2026-11-25T16:20:00Z',
      },
    };
    const second = await saveExplorationAndStar(updatedExp);
    expect(second.isUpdate).toBe(true);
    const stars = await listStars();
    expect(stars).toHaveLength(1);
    expect(stars[0].summary).toBe('更新后的总结');

    const restored = await getExploration('exp_day2_1');
    expect(restored?.completion?.summary).toBe('更新后的总结');
    expect(restored?.visitedNodeIds).toEqual(['n_root', 'n_ext']);
  });

  it('persists and clears UI values cleanly', async () => {
    expect(await getUiValue('discoverScrollY', 0)).toBe(0);
    await setUiValue('discoverScrollY', 420);
    expect(await getUiValue('discoverScrollY', 0)).toBe(420);
    await clearAllStorage();
    expect(await getUiValue('discoverScrollY', 0)).toBe(0);
  });

  it('reports an aborted IndexedDB save without writing an inaccessible fallback star', async () => {
    const previous = makeCompletedExploration('exp_existing');
    await saveExplorationAndStar(previous);
    const fallbackWrite = vi.spyOn(localStorage, 'setItem');
    const close = vi.fn();
    const error = new DOMException('Storage quota exceeded', 'QuotaExceededError');
    const tx = { error, onabort: () => {}, objectStore: () => ({ get: () => ({}) }) };
    const db = {
      close,
      transaction() {
        queueMicrotask(() => tx.onabort());
        return tx;
      },
    };
    vi.stubGlobal('indexedDB', {
      open() {
        const request = { result: db, onsuccess: () => {} };
        queueMicrotask(() => request.onsuccess());
        return request;
      },
    });

    try {
      await expect(saveExplorationAndStar(makeCompletedExploration('exp_new'))).rejects.toBe(error);
      expect(fallbackWrite).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledOnce();
    } finally {
      vi.stubGlobal('indexedDB', undefined);
    }
    expect((await listStars()).map((star) => star.explorationId)).toEqual([previous.id]);
    expect(await getExploration(previous.id)).toEqual(previous);
  });

  it('deletes only the targeted star and exploration while keeping others intact', async () => {
    await saveExplorationAndStar(makeCompletedExploration('exp_keep'));
    await saveExplorationAndStar(makeCompletedExploration('exp_remove'));
    expect((await listStars())).toHaveLength(2);

    await deleteExplorationAndStar('exp_remove');
    const remaining = await listStars();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].explorationId).toBe('exp_keep');
    expect(await getExploration('exp_remove')).toBeNull();
    expect(await getExploration('exp_keep')).not.toBeNull();
  });

  it('saves, restores, and clears in-progress drafts without minting stars', async () => {
    const draft = { ...makeCompletedExploration('exp_draft_1'), status: 'in_progress' as const };
    await saveDraftExploration(draft);

    expect(await listStars()).toHaveLength(0);
    const restored = await getDraftExploration();
    expect(restored?.id).toBe('exp_draft_1');

    await clearDraftExploration();
    expect(await getDraftExploration()).toBeNull();
  });

  it('swallows quota errors on non-critical UI and draft saves without crashing navigation', async () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    });

    await expect(setUiValue('discoverScrollY', 240)).resolves.toBeUndefined();
    const draft = { ...makeCompletedExploration('exp_draft_quota'), status: 'in_progress' as const };
    await expect(saveDraftExploration(draft)).resolves.toBeUndefined();
  });
});
