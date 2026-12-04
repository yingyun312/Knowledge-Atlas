/**
 * API and browser persistence types mirrored from contracts/types.v1.ts.
 * SimulatedFault is only used by the frontend test mode.
 */

export type SourceKind = 'zhihu' | 'external';
export type SourceAccess = 'summary' | 'full' | 'metadata';

export interface Source {
  id: string;
  url: string;
  title: string;
  author: string | null;
  kind: SourceKind;
  access: SourceAccess;
  /** Cleaned excerpt, at most 200 Unicode code points for current backend responses. */
  snippet?: string;
  retrievedAt: string;
  available?: boolean;
}

export type NodeType = 'question' | 'concept' | 'claim' | 'evidence';
export type EvidenceState = 'supported' | 'limited' | 'disputed' | 'hypothesis';

export interface KnowledgeNode {
  id: string;
  type: NodeType;
  title: string;
  summary: string;
  domains: string[];
  sourceIds: string[];
  state: EvidenceState;
  blindSpot?: string;
  conditions?: string[];
}

export type RelationType =
  | 'related'
  | 'prerequisite'
  | 'explains'
  | 'supports'
  | 'challenges'
  | 'depends_on';

export interface KnowledgeEdge {
  id: string;
  from: string;
  to: string;
  relation: RelationType;
  parentReason: string;
  rootReason: string;
  novelty: string;
  sourceIds: string[];
  state: EvidenceState;
}

export interface Graph {
  rootId: string;
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  sources: Source[];
}

export interface NodePosition {
  x: number;
  y: number;
}

export interface ExplorationCompletion {
  summary: string;
  keyTakeaways?: string[];
  openQuestions?: string[];
  sourceIds: string[];
  evidenceNotice?: string;
  savedAt: string;
}

export interface Exploration {
  id: string;
  version: 1;
  graph: Graph;
  nodePositions: Record<string, NodePosition>;
  activeNodeId: string;
  visitedNodeIds: string[];
  pathNodeIds: string[];
  weakSuggestions: WeakSuggestion[];
  generation?: 'ai' | 'sources';
  status: 'in_progress' | 'completed';
  createdAt: string;
  updatedAt: string;
  completion?: ExplorationCompletion;
}

export interface Star {
  id: string;
  explorationId: string;
  title: string;
  domains: string[];
  summary?: string;
  nodeCount: number;
  sourceCount: number;
  savedAt: string;
}

export type DiscoverMode = 'live' | 'curated' | 'cached';

export interface DiscoverCard {
  id: string;
  topic: string;
  summary: string;
  category: string;
  boundary?: string;
  suggestedDirection?: string;
  sourceIds: string[];
  sources: Source[];
}

export interface WeakSuggestion {
  topic: string;
  reason: string;
  domains?: string[];
}

export type ApiErrorCode =
  | 'INVALID_INPUT'
  | 'EMPTY_RESULT'
  | 'NO_NEW_KNOWLEDGE'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'UPSTREAM_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  retryable?: boolean;
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export interface HealthData {
  status: 'ok' | 'degraded';
  capabilities: {
    zhihuSearch: boolean;
    zhihuHot: boolean;
    webSearch: boolean;
  };
  timestamp: string;
}

export interface DiscoverResponseData {
  mode: DiscoverMode;
  notice?: string;
  cards: DiscoverCard[];
  retrievedAt: string;
  isMock?: boolean;
}

export interface StartExplorationRequest {
  topic: string;
  entry: 'card' | 'search' | 'weak_suggestion' | 'new_topic';
  seedCardId?: string | null;
  seedSourceIds?: string[];
}

export interface StartExplorationResponseData {
  graph: Graph;
  overview: string;
  meta: {
    retrievedAt: string;
    sourceCoverage: 'summary' | 'mixed' | 'full' | 'metadata';
    generation?: 'ai' | 'sources';
  };
  isMock?: boolean;
}

export type ExpandDirection = 'lateral' | 'vertical' | 'blindspot';

export interface CompactNodeSummary {
  id: string;
  title: string;
  summary: string;
  sourceIds?: string[];
}

export interface ExpandExplorationRequest {
  rootTopic: string;
  rootId: string;
  targetNodeId: string;
  direction: ExpandDirection;
  focusHint?: string | null;
  pathNodeIds: string[];
  existingNodes: CompactNodeSummary[];
  existingSourceIds: string[];
}

export interface ExpandExplorationResponseData {
  status: 'expanded' | 'no_new_knowledge';
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  sources: Source[];
  weakSuggestions: WeakSuggestion[];
  message?: string;
  isMock?: boolean;
}

export interface RecapExplorationRequest {
  rootTopic: string;
  visitedNodes: CompactNodeSummary[];
  visitedEdges: Array<{
    from: string;
    to: string;
    relation: RelationType;
    rootReason: string;
    novelty: string;
  }>;
  sources: Array<{
    id: string;
    title: string;
    url: string;
    access: SourceAccess;
  }>;
}

export interface RecapExplorationResponseData {
  summary: string;
  keyTakeaways: string[];
  openQuestions: string[];
  sourceIds: string[];
  evidenceNotice?: string;
  isMock?: boolean;
}

export type SimulatedFault =
  | 'none'
  | 'no_new_knowledge'
  | 'empty_result'
  | 'timeout'
  | 'rate_limited'
  | 'upstream_unavailable';
