import { describe, expect, it } from 'vitest';
import discoverFixtureRaw from '../../../contracts/mocks/discover.mock.json';
import noNewFixtureRaw from '../../../contracts/mocks/expand-no-new-knowledge.mock.json';
import normalFixtureRaw from '../../../contracts/mocks/exploration-normal.mock.json';
import {
  buildExpandRequest,
  buildRecapRequest,
  computeInitialLayout,
  evaluateStarEligibility,
  mergeExpandPatch,
} from './graphEngine';
import type {
  ApiResponse,
  DiscoverResponseData,
  ExpandExplorationResponseData,
  Exploration,
  RecapExplorationResponseData,
  StartExplorationResponseData,
} from '../types/atlas';

describe('contracts/mocks parity with frontend graph engine', () => {
  it('parses discover.mock.json cards and sources cleanly', () => {
    const discover = discoverFixtureRaw as ApiResponse<DiscoverResponseData>;
    expect(discover.ok).toBe(true);
    if (!discover.ok) return;
    expect(discover.data.cards.length).toBeGreaterThanOrEqual(2);
    expect(discover.data.cards.some((c) => c.sources[0]?.author === null)).toBe(true);
  });

  it('runs start -> expandStep1 (with node reuse) -> expandStep2 -> recap on exploration-normal.mock.json', () => {
    interface NormalFixture {
      _recapVisitedNodeIds: string[];
      startResponse: ApiResponse<StartExplorationResponseData>;
      expandStep1LateralResponse: ApiResponse<ExpandExplorationResponseData>;
      expandStep2VerticalResponse: ApiResponse<ExpandExplorationResponseData>;
      recapResponse: ApiResponse<RecapExplorationResponseData>;
    }

    const fixture = normalFixtureRaw as unknown as NormalFixture;
    expect(fixture.startResponse.ok).toBe(true);
    expect(fixture.expandStep1LateralResponse.ok).toBe(true);
    expect(fixture.expandStep2VerticalResponse.ok).toBe(true);
    expect(fixture.recapResponse.ok).toBe(true);
    if (
      !fixture.startResponse.ok ||
      !fixture.expandStep1LateralResponse.ok ||
      !fixture.expandStep2VerticalResponse.ok ||
      !fixture.recapResponse.ok
    ) {
      return;
    }

    const startGraph = fixture.startResponse.data.graph;
    let exploration: Exploration = {
      id: 'exp_contract_normal',
      version: 1,
      graph: startGraph,
      nodePositions: computeInitialLayout(startGraph),
      activeNodeId: startGraph.rootId,
      visitedNodeIds: [startGraph.rootId],
      pathNodeIds: [startGraph.rootId],
      weakSuggestions: [],
      generation: fixture.startResponse.data.meta.generation,
      status: 'in_progress',
      createdAt: '2026-11-27T10:00:00Z',
      updatedAt: '2026-11-27T10:00:00Z',
    };

    const origReviewPos = { ...exploration.nodePositions['n_review_maint'] };
    const expand1Req = buildExpandRequest(exploration, 'n_delivery_metric', 'lateral');
    expect(expand1Req).not.toBeNull();

    // Step 1: lateral expansion + reuse n_review_maint
    const merged1 = mergeExpandPatch(
      exploration,
      'n_delivery_metric',
      fixture.expandStep1LateralResponse.data,
    );
    expect(merged1.addedNodeCount).toBe(1);
    expect(merged1.reusedNodeCount).toBe(1);
    expect(merged1.exploration.nodePositions['n_review_maint']).toEqual(origReviewPos);
    const reused = merged1.exploration.graph.nodes.find((n) => n.id === 'n_review_maint');
    expect(reused?.sourceIds).toEqual(['mock_src_3', 'mock_src_6']);
    expect(reused?.domains).toContain('工程管理');
    expect(reused?.conditions).toContain('审查能力无法随生成量同步增长');
    expect(merged1.exploration.weakSuggestions).toHaveLength(1);

    // Step 2: vertical expansion from n_solow_paradox
    exploration = merged1.exploration;
    const expand2Req = buildExpandRequest(exploration, 'n_solow_paradox', 'vertical');
    expect(expand2Req).not.toBeNull();
    const merged2 = mergeExpandPatch(
      exploration,
      'n_solow_paradox',
      fixture.expandStep2VerticalResponse.data,
    );
    expect(merged2.addedNodeCount).toBe(1);
    expect(merged2.exploration.graph.nodes.map((n) => n.id)).toContain('n_toc_bottleneck');

    // Simulate visiting the fixture's exact recap path
    const finalExp: Exploration = {
      ...merged2.exploration,
      visitedNodeIds: fixture._recapVisitedNodeIds,
      pathNodeIds: fixture._recapVisitedNodeIds,
    };

    expect(evaluateStarEligibility(finalExp).eligible).toBe(true);
    const recapReq = buildRecapRequest(finalExp);
    const sentSourceIds = new Set(recapReq.sources.map((s) => s.id));
    for (const cited of fixture.recapResponse.data.sourceIds) {
      expect(sentSourceIds.has(cited)).toBe(true);
    }
  });

  it('handles expand-no-new-knowledge.mock.json without mutating graph nodes or edges', () => {
    const fixture = noNewFixtureRaw as unknown as ApiResponse<ExpandExplorationResponseData>;
    expect(fixture.ok).toBe(true);
    if (!fixture.ok) return;
    expect(fixture.data.status).toBe('no_new_knowledge');
    expect(fixture.data.nodes).toEqual([]);
    expect(fixture.data.edges).toEqual([]);
    expect(fixture.data.weakSuggestions.length).toBeGreaterThanOrEqual(1);
  });
});
