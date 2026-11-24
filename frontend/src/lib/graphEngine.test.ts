import { describe, expect, it } from 'vitest';
import {
  buildRecapRequest,
  computeInitialLayout,
  evaluateStarEligibility,
  mergeExpandPatch,
} from './graphEngine';
import { buildStarFromExploration } from './storage';
import type { Exploration, Graph } from '../types/atlas';

function makeSampleExploration(): Exploration {
  const graph: Graph = {
    rootId: 'n_root',
    nodes: [
      {
        id: 'n_root',
        type: 'question',
        title: 'AI 编程能否提效？',
        summary: '根问题摘要',
        domains: ['软件工程'],
        sourceIds: ['s1'],
        state: 'disputed',
      },
      {
        id: 'n_a',
        type: 'concept',
        title: '交付效率口径',
        summary: '节点 A 摘要',
        domains: ['软件工程'],
        sourceIds: ['s1'],
        state: 'supported',
      },
      {
        id: 'n_b',
        type: 'claim',
        title: '维护成本后移',
        summary: '未访问节点 B 摘要',
        domains: ['质量保障'],
        sourceIds: ['s2'],
        state: 'limited',
      },
    ],
    edges: [
      {
        id: 'e_1',
        from: 'n_root',
        to: 'n_a',
        relation: 'prerequisite',
        parentReason: '先定义效率口径',
        rootReason: '厘清原题争议前提',
        novelty: '区分局部产出与端到端交付',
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
        retrievedAt: '2026-11-24T15:00:00Z',
      },
      {
        id: 's2',
        url: 'https://www.zhihu.com/',
        title: '来源 2',
        author: '作者 B',
        kind: 'zhihu',
        access: 'summary',
        retrievedAt: '2026-11-24T15:00:00Z',
      },
    ],
  };

  return {
    id: 'exp_test_1',
    version: 1,
    graph,
    nodePositions: computeInitialLayout(graph),
    activeNodeId: 'n_root',
    visitedNodeIds: ['n_root'],
    pathNodeIds: ['n_root'],
    weakSuggestions: [],
    status: 'in_progress',
    createdAt: '2026-11-24T15:00:00Z',
    updatedAt: '2026-11-24T15:00:00Z',
  };
}

describe('graphEngine & star invariants', () => {
  it('merges expand patch incrementally, preserves old positions, and deduplicates node IDs', () => {
    const exp = makeSampleExploration();
    const oldRootPos = { ...exp.nodePositions['n_root'] };
    const oldAPos = { ...exp.nodePositions['n_a'] };

    const merged = mergeExpandPatch(exp, 'n_a', {
      status: 'expanded',
      nodes: [
        {
          id: 'n_a', // duplicate stable ID
          type: 'concept',
          title: '交付效率口径',
          summary: '重复节点不应再次绘制',
          domains: ['软件工程'],
          sourceIds: ['s3'],
          state: 'supported',
        },
        {
          id: 'n_solow',
          type: 'concept',
          title: '索洛生产率悖论',
          summary: '经济学视角',
          domains: ['经济学'],
          sourceIds: ['s3'],
          state: 'supported',
        },
      ],
      edges: [
        {
          id: 'e_a_solow',
          from: 'n_a',
          to: 'n_solow',
          relation: 'explains',
          parentReason: '经济学类比',
          rootReason: '解释原题滞后效应',
          novelty: '引入配套流程变量',
          sourceIds: ['s3'],
          state: 'supported',
        },
      ],
      sources: [
        {
          id: 's3',
          url: 'https://www.zhihu.com/',
          title: '来源 3',
          author: '作者 C',
          kind: 'zhihu',
          access: 'summary',
          retrievedAt: '2026-11-24T15:05:00Z',
        },
      ],
      weakSuggestions: [{ topic: '经济学史', reason: '弱关联建议' }],
    });

    expect(merged.addedNodeCount).toBe(1);
    expect(merged.reusedNodeCount).toBe(1);
    expect(merged.exploration.graph.nodes).toHaveLength(4);
    expect(merged.exploration.nodePositions['n_root']).toEqual(oldRootPos);
    expect(merged.exploration.nodePositions['n_a']).toEqual(oldAPos);
    expect(merged.exploration.nodePositions['n_solow']).toBeDefined();
    expect(merged.exploration.weakSuggestions).toHaveLength(1);
  });

  it('blocks star eligibility until at least one non-root node is visited', () => {
    const exp = makeSampleExploration();
    expect(evaluateStarEligibility(exp).eligible).toBe(false);

    const visitedExp: Exploration = { ...exp, visitedNodeIds: ['n_root', 'n_a'] };
    expect(evaluateStarEligibility(visitedExp).eligible).toBe(true);
  });

  it('builds recap payload strictly from visited nodes only', () => {
    const exp: Exploration = {
      ...makeSampleExploration(),
      visitedNodeIds: ['n_root', 'n_a'],
    };
    const req = buildRecapRequest(exp);
    expect(req.visitedNodes.map((n) => n.id)).toEqual(['n_root', 'n_a']);
    expect(req.visitedNodes.some((n) => n.id === 'n_b')).toBe(false);
    expect(req.sources.map((s) => s.id)).toEqual(['s1']);
  });

  it('binds Star ID 1:1 with explorationId for idempotent updates', () => {
    const exp = makeSampleExploration();
    const star1 = buildStarFromExploration(exp);
    const star2 = buildStarFromExploration({ ...exp, updatedAt: '2026-11-24T16:00:00Z' });
    expect(star1.id).toBe(`star_${exp.id}`);
    expect(star2.id).toBe(star1.id);
  });

  it('blocks star eligibility for sources-fallback graphs with empty edge novelty', () => {
    const base = makeSampleExploration();
    const fallbackExp: Exploration = {
      ...base,
      generation: 'sources',
      visitedNodeIds: ['n_root', 'n_a'],
      graph: {
        ...base.graph,
        edges: base.graph.edges.map((e) => ({ ...e, novelty: '' })),
      },
    };
    const res = evaluateStarEligibility(fallbackExp);
    expect(res.eligible).toBe(false);
    expect(res.meaningfulEdgeCount).toBe(0);
  });

  it('caps recap visitedNodes summaries to 200 characters', () => {
    const base = makeSampleExploration();
    const longSummary = '长'.repeat(260);
    const exp: Exploration = {
      ...base,
      visitedNodeIds: ['n_root', 'n_a'],
      graph: {
        ...base.graph,
        nodes: base.graph.nodes.map((n) =>
          n.id === 'n_a' ? { ...n, summary: longSummary } : n,
        ),
      },
    };
    const req = buildRecapRequest(exp);
    const nodeA = req.visitedNodes.find((n) => n.id === 'n_a');
    expect(nodeA?.summary.length).toBe(200);
  });
});
