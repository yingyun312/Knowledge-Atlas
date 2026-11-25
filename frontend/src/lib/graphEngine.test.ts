import { describe, expect, it } from 'vitest';
import {
  buildExpandRequest,
  buildRecapRequest,
  computeInitialLayout,
  countDirectDescendants,
  evaluateStarEligibility,
  getHiddenSubtreeIds,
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

function makeLargeExploration(): Exploration {
  const base = makeSampleExploration();
  const extraNodes = Array.from({ length: 30 }, (_, idx) => ({
    ...base.graph.nodes[1],
    id: `n_${idx + 1}`,
    sourceIds: [`s_${idx + 1}`],
    summary: '🗺'.repeat(250),
  }));
  const extraSources = Array.from({ length: 310 }, (_, idx) => ({
    ...base.graph.sources[0],
    id: `s_${idx + 1}`,
  }));
  return {
    ...base,
    graph: {
      ...base.graph,
      nodes: [...base.graph.nodes.filter((node) => node.id !== 'n_root'), ...extraNodes, base.graph.nodes[0]],
      sources: [...base.graph.sources, ...extraSources],
    },
    visitedNodeIds: ['n_root', ...extraNodes.map((node) => node.id)],
    pathNodeIds: ['n_root', ...extraNodes.slice(0, 29).map((node) => node.id), 'missing', 'n_29'],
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
          id: 'n_a', // duplicate stable ID with enriched domain/conditions/sourceIds
          type: 'concept',
          title: '交付效率口径',
          summary: '重复节点不应再次绘制',
          domains: ['软件工程', '交付度量化'],
          sourceIds: ['s3'],
          state: 'supported',
          conditions: ['多人协作代码库'],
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
    const reusedA = merged.exploration.graph.nodes.find((n) => n.id === 'n_a');
    expect(reusedA?.domains).toEqual(['软件工程', '交付度量化']);
    expect(reusedA?.sourceIds).toEqual(['s1', 's3']);
    expect(reusedA?.conditions).toEqual(['多人协作代码库']);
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

  it('retains the root, target, and recent path when limiting a large expand request', () => {
    const exp = makeLargeExploration();
    const req = buildExpandRequest(exp, 'n_30', 'blindspot', '待查条件');
    expect(req).not.toBeNull();
    if (!req) return;

    const included = req.existingNodes.map((node) => node.id);
    expect(included).toHaveLength(25);
    expect(included.slice(0, 3)).toEqual(['n_root', 'n_30', 'n_29']);
    expect(included).not.toContain('n_1');
    expect(req.pathNodeIds).toEqual(['n_root', ...included.slice(2).reverse(), 'n_30']);
    expect(req.existingNodes[1].summary).toBe('🗺'.repeat(200));
    expect(req.existingSourceIds).toHaveLength(300);
    expect(req.existingSourceIds).toContain('s_30');
    expect(req.focusHint).toBe('待查条件');
    expect(buildExpandRequest(exp, 'n_root', 'lateral')?.pathNodeIds).toEqual(['n_root']);
    expect(buildExpandRequest(exp, 'missing', 'lateral')).toBeNull();
  });

  it('omits recap edges and sources associated only with nodes outside the cap', () => {
    const exp = makeLargeExploration();
    exp.pathNodeIds = ['n_root', 'n_30'];
    const edge = exp.graph.edges[0];
    exp.graph.edges = [
      { ...edge, id: 'e_early', to: 'n_1' },
      { ...edge, id: 'e_recent', to: 'n_30' },
    ];

    const req = buildRecapRequest(exp);
    const included = req.visitedNodes.map((node) => node.id);
    expect(included).toHaveLength(25);
    expect(included.slice(0, 2)).toEqual(['n_root', 'n_30']);
    expect(included).not.toContain('n_1');
    expect(req.visitedEdges.map(({ to }) => to)).toEqual(['n_30']);
    const rootAndRecentSourceIds = new Set(req.visitedNodes.flatMap((node) => node.sourceIds));
    expect(new Set(req.sources.map((source) => source.id))).toEqual(rootAndRecentSourceIds);
    expect(rootAndRecentSourceIds.has('s_1')).toBe(false);
  });

  it('computes hidden subtrees when collapsing a branch while keeping multi-path nodes visible', () => {
    const graph: Graph = {
      rootId: 'root',
      nodes: [
        { id: 'root', type: 'question', title: 'R', summary: '', domains: [], sourceIds: [], state: 'limited' },
        { id: 'a', type: 'concept', title: 'A', summary: '', domains: [], sourceIds: [], state: 'limited' },
        { id: 'a1', type: 'concept', title: 'A1', summary: '', domains: [], sourceIds: [], state: 'limited' },
        { id: 'b', type: 'concept', title: 'B', summary: '', domains: [], sourceIds: [], state: 'limited' },
        { id: 'shared', type: 'concept', title: 'Shared', summary: '', domains: [], sourceIds: [], state: 'limited' },
      ],
      edges: [
        { id: 'e1', from: 'root', to: 'a', relation: 'related', parentReason: '', rootReason: '', novelty: '', sourceIds: [], state: 'limited' },
        { id: 'e2', from: 'a', to: 'a1', relation: 'related', parentReason: '', rootReason: '', novelty: '', sourceIds: [], state: 'limited' },
        { id: 'e3', from: 'a', to: 'shared', relation: 'related', parentReason: '', rootReason: '', novelty: '', sourceIds: [], state: 'limited' },
        { id: 'e4', from: 'root', to: 'b', relation: 'related', parentReason: '', rootReason: '', novelty: '', sourceIds: [], state: 'limited' },
        { id: 'e5', from: 'b', to: 'shared', relation: 'related', parentReason: '', rootReason: '', novelty: '', sourceIds: [], state: 'limited' },
      ],
      sources: [],
    };

    const hidden = getHiddenSubtreeIds(graph, new Set(['a']));
    expect(hidden.has('root')).toBe(false);
    expect(hidden.has('a')).toBe(false);
    expect(hidden.has('a1')).toBe(true);
    // 'shared' is still reachable via root -> b -> shared, so it stays visible
    expect(hidden.has('shared')).toBe(false);
    expect(countDirectDescendants(graph, 'a')).toBe(1);
    expect(countDirectDescendants(graph, 'root')).toBe(4);
  });
});
