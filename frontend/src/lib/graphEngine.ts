import type {
  CompactNodeSummary,
  Exploration,
  ExpandDirection,
  ExpandExplorationRequest,
  ExpandExplorationResponseData,
  Graph,
  KnowledgeEdge,
  KnowledgeNode,
  NodePosition,
  RecapExplorationRequest,
  Source,
  WeakSuggestion,
} from '../types/atlas';

const COL_GAP = 320;
const ROW_GAP = 148;
const REQUEST_NODE_LIMIT = 25;
const REQUEST_SUMMARY_LIMIT = 200;
const EXPAND_SOURCE_LIMIT = 300;

/**
 * Compute initial deterministic 2D positions for root + first-layer branches.
 */
export function computeInitialLayout(graph: Graph): Record<string, NodePosition> {
  const positions: Record<string, NodePosition> = {};
  const nonRoot = graph.nodes.filter((n) => n.id !== graph.rootId);

  const totalHeight = Math.max(1, nonRoot.length - 1) * ROW_GAP;
  const centerY = totalHeight / 2 + 80;
  positions[graph.rootId] = { x: 40, y: centerY };

  nonRoot.forEach((node, idx) => {
    positions[node.id] = {
      x: 40 + COL_GAP,
      y: 80 + idx * ROW_GAP,
    };
  });

  return positions;
}

/**
 * Find a non-overlapping position to the right of targetNodeId while preserving
 * all existing node positions unchanged.
 */
function findFreePosition(
  anchor: NodePosition,
  occupied: NodePosition[],
  siblingIndex: number,
  siblingCount: number,
): NodePosition {
  const baseX = anchor.x + COL_GAP;
  const spreadStart = anchor.y - ((siblingCount - 1) * ROW_GAP) / 2;
  let candidateY = spreadStart + siblingIndex * ROW_GAP;

  let guard = 0;
  while (
    occupied.some(
      (pos) => Math.abs(pos.x - baseX) < 230 && Math.abs(pos.y - candidateY) < 120,
    ) &&
    guard < 24
  ) {
    candidateY += ROW_GAP * (guard % 2 === 0 ? 1 : -1) * Math.ceil((guard + 1) / 2);
    guard += 1;
  }

  return { x: baseX, y: Math.round(candidateY) };
}

export interface MergePatchResult {
  exploration: Exploration;
  addedNodeCount: number;
  reusedNodeCount: number;
  addedEdgeCount: number;
  addedSourceCount: number;
  addedWeakCount: number;
}

/**
 * Merge incremental expansion patch by stable IDs:
 * - Existing nodes keep their exact coordinates & identity (dedup reuse)
 * - Existing edges/sources are preserved without duplication
 * - New nodes are positioned incrementally without scrambling the existing layout
 */
export function mergeExpandPatch(
  current: Exploration,
  targetNodeId: string,
  patch: ExpandExplorationResponseData,
): MergePatchResult {
  const existingNodeMap = new Map<string, KnowledgeNode>(
    current.graph.nodes.map((n) => [n.id, n]),
  );
  const existingEdgeIds = new Set(current.graph.edges.map((e) => e.id));
  const existingSourceMap = new Map<string, Source>(
    current.graph.sources.map((s) => [s.id, s]),
  );

  const newNodes: KnowledgeNode[] = [];
  let reusedNodeCount = 0;

  for (const incoming of patch.nodes) {
    if (existingNodeMap.has(incoming.id)) {
      reusedNodeCount += 1;
      // Enrich sourceIds/domains/conditions/blindSpot conservatively without replacing stable node identity
      const prev = existingNodeMap.get(incoming.id)!;
      const mergedSourceIds = Array.from(new Set([...prev.sourceIds, ...incoming.sourceIds]));
      const mergedDomains = Array.from(new Set([...prev.domains, ...incoming.domains]));
      const mergedConditions =
        prev.conditions || incoming.conditions
          ? Array.from(new Set([...(prev.conditions ?? []), ...(incoming.conditions ?? [])]))
          : undefined;
      existingNodeMap.set(incoming.id, {
        ...prev,
        domains: mergedDomains,
        sourceIds: mergedSourceIds,
        blindSpot: prev.blindSpot ?? incoming.blindSpot,
        ...(mergedConditions ? { conditions: mergedConditions } : {}),
      });
    } else {
      existingNodeMap.set(incoming.id, incoming);
      newNodes.push(incoming);
    }
  }

  const nextEdges: KnowledgeEdge[] = [...current.graph.edges];
  let addedEdgeCount = 0;
  for (const edge of patch.edges) {
    if (!existingEdgeIds.has(edge.id)) {
      existingEdgeIds.add(edge.id);
      nextEdges.push(edge);
      addedEdgeCount += 1;
    }
  }

  let addedSourceCount = 0;
  for (const src of patch.sources) {
    if (!existingSourceMap.has(src.id)) {
      existingSourceMap.set(src.id, src);
      addedSourceCount += 1;
    }
  }

  const nextPositions: Record<string, NodePosition> = { ...current.nodePositions };
  const occupied: NodePosition[] = Object.values(nextPositions);
  const anchor = nextPositions[targetNodeId] ?? { x: 40, y: 160 };

  newNodes.forEach((node, idx) => {
    const pos = findFreePosition(anchor, occupied, idx, newNodes.length);
    nextPositions[node.id] = pos;
    occupied.push(pos);
  });

  const existingWeakTopics = new Set(current.weakSuggestions.map((w) => w.topic));
  const nextWeak: WeakSuggestion[] = [...current.weakSuggestions];
  let addedWeakCount = 0;
  for (const suggestion of patch.weakSuggestions ?? []) {
    if (!existingWeakTopics.has(suggestion.topic)) {
      existingWeakTopics.add(suggestion.topic);
      nextWeak.push(suggestion);
      addedWeakCount += 1;
    }
  }

  const updated: Exploration = {
    ...current,
    graph: {
      rootId: current.graph.rootId,
      nodes: Array.from(existingNodeMap.values()),
      edges: nextEdges,
      sources: Array.from(existingSourceMap.values()),
    },
    nodePositions: nextPositions,
    weakSuggestions: nextWeak,
    updatedAt: new Date().toISOString(),
  };

  return {
    exploration: updated,
    addedNodeCount: newNodes.length,
    reusedNodeCount,
    addedEdgeCount,
    addedSourceCount,
    addedWeakCount,
  };
}

export interface StarEligibility {
  eligible: boolean;
  nonRootVisitedCount: number;
  meaningfulEdgeCount: number;
  missingReasons: string[];
}

/**
 * Enforce the minimum completion rule before allowing Star light-up:
 * 1. At least 1 non-root knowledge node has been opened/visited
 * 2. At least 1 meaningful edge explains value to root topic + novelty
 */
export function evaluateStarEligibility(exploration: Exploration): StarEligibility {
  const nonRootVisited = exploration.visitedNodeIds.filter(
    (id) => id !== exploration.graph.rootId,
  );
  const meaningfulEdges = exploration.graph.edges.filter(
    (e) => Boolean(e.rootReason?.trim()) && Boolean(e.novelty?.trim()),
  );

  const missingReasons: string[] = [];
  if (nonRootVisited.length < 1) {
    missingReasons.push('请至少打开并阅读 1 个非根知识节点');
  }
  if (meaningfulEdges.length < 1) {
    missingReasons.push('请至少形成 1 条带有原题价值与增量说明的探索关系');
  }

  return {
    eligible: missingReasons.length === 0,
    nonRootVisitedCount: nonRootVisited.length,
    meaningfulEdgeCount: meaningfulEdges.length,
    missingReasons,
  };
}

function selectRequestNodes(nodes: KnowledgeNode[], priorityIds: string[]): CompactNodeSummary[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const selected: CompactNodeSummary[] = [];
  for (const id of new Set(priorityIds)) {
    const node = byId.get(id);
    if (!node) continue;
    selected.push({
      id,
      title: node.title,
      summary: Array.from(node.summary).slice(0, REQUEST_SUMMARY_LIMIT).join(''),
      sourceIds: node.sourceIds,
    });
    if (selected.length === REQUEST_NODE_LIMIT) break;
  }
  return selected;
}

export function buildExpandRequest(
  exploration: Exploration,
  targetNodeId: string,
  direction: ExpandDirection,
  focusHint?: string,
): ExpandExplorationRequest | null {
  const { rootId, nodes, sources } = exploration.graph;
  const recentPath = [...new Set([...exploration.pathNodeIds].reverse())];
  const existingNodes = selectRequestNodes(nodes, [
    rootId, targetNodeId, ...recentPath, ...nodes.map((node) => node.id),
  ]);
  const root = existingNodes[0];
  const retainedIds = new Set(existingNodes.map((node) => node.id));
  if (root?.id !== rootId || !retainedIds.has(targetNodeId)) return null;

  const intermediateIds = recentPath
    .filter((id) => retainedIds.has(id) && id !== rootId && id !== targetNodeId)
    .reverse();
  const availableSourceIds = new Set(sources.map((source) => source.id));
  const existingSourceIds = [...new Set([
    ...existingNodes.flatMap((node) => node.sourceIds ?? []),
    ...availableSourceIds,
  ])].filter((id) => availableSourceIds.has(id)).slice(0, EXPAND_SOURCE_LIMIT);
  const retainedSourceIds = new Set(existingSourceIds);
  return {
    rootTopic: root.title,
    rootId,
    targetNodeId,
    direction,
    focusHint: focusHint ?? null,
    pathNodeIds: targetNodeId === rootId ? [rootId] : [rootId, ...intermediateIds, targetNodeId],
    existingNodes: existingNodes.map((node) => ({
      ...node,
      sourceIds: [...new Set(node.sourceIds)].filter((id) => retainedSourceIds.has(id)),
    })),
    existingSourceIds,
  };
}

/** Build a recap from the actual visit history, retaining the root and most recent visits. */
export function buildRecapRequest(exploration: Exploration): RecapExplorationRequest {
  const { rootId, nodes, edges, sources } = exploration.graph;
  const rootNode = nodes.find((node) => node.id === rootId);
  const visitedSet = new Set(exploration.visitedNodeIds);
  const priority = [...exploration.pathNodeIds].reverse().filter((id) => visitedSet.has(id));
  if (visitedSet.has(rootId)) priority.unshift(rootId);
  const availableSourceIds = new Set(sources.map((source) => source.id));
  const visitedNodes = selectRequestNodes(nodes, [...priority, ...[...visitedSet].reverse()]).map(
    (node) => ({
      ...node,
      sourceIds: [...new Set(node.sourceIds)].filter((id) => availableSourceIds.has(id)),
    }),
  );
  const retainedIds = new Set(visitedNodes.map((node) => node.id));

  const visitedEdges = edges
    .filter((e) => retainedIds.has(e.from) && retainedIds.has(e.to))
    .map((e) => ({
      from: e.from,
      to: e.to,
      relation: e.relation,
      rootReason: e.rootReason,
      novelty: e.novelty,
    }));

  const visitedSourceIds = new Set(visitedNodes.flatMap((node) => node.sourceIds));

  const visitedSources = sources
    .filter((s) => visitedSourceIds.has(s.id))
    .map((s) => ({
      id: s.id,
      title: s.title,
      url: s.url,
      access: s.access,
    }));

  return {
    rootTopic: rootNode?.title ?? '',
    visitedNodes,
    visitedEdges,
    sources: visitedSources,
  };
}

/**
 * Compute node IDs hidden when `collapsedNodeIds` block traversal along outgoing edges.
 * A node remains visible if ANY directed path from `graph.rootId` reaches it without
 * traversing an edge whose `from` is in `collapsedNodeIds`. Root is always visible.
 */
export function getHiddenSubtreeIds(
  graph: Graph,
  collapsedNodeIds: Set<string>,
): Set<string> {
  const adj = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!adj.has(edge.from)) adj.set(edge.from, []);
    adj.get(edge.from)!.push(edge.to);
  }

  const visible = new Set<string>([graph.rootId]);
  const queue: string[] = [graph.rootId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (collapsedNodeIds.has(current)) continue;
    const neighbors = adj.get(current) ?? [];
    for (const next of neighbors) {
      if (!visible.has(next)) {
        visible.add(next);
        queue.push(next);
      }
    }
  }

  const hidden = new Set<string>();
  for (const node of graph.nodes) {
    if (!visible.has(node.id)) {
      hidden.add(node.id);
    }
  }
  return hidden;
}

/**
 * Count how many downstream nodes would be hidden if `nodeId` alone is collapsed.
 */
export function countDirectDescendants(graph: Graph, nodeId: string): number {
  return getHiddenSubtreeIds(graph, new Set([nodeId])).size;
}
