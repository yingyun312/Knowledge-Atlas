/**
 * 知脉 Knowledge Atlas — V1 共享前端 TypeScript 类型定义（B 侧草案 · 待 11/26 与 A 共同冻结）
 * 后端 Python / Pydantic 模型应与本文件字段及枚举保持严格一致。
 */

export type SourceKind = 'zhihu' | 'external';
export type SourceAccess = 'summary' | 'full' | 'metadata';

export interface Source {
  id: string;
  url: string;
  title: string;
  author: string | null; // 缺失时置 null，前端规范展示“作者信息未提供”
  kind: SourceKind;
  access: SourceAccess;
  snippet?: string;
  retrievedAt: string; // ISO-8601
  available?: boolean; // 可选：链接失效检测标记，默认视为 true
}

export type NodeType = 'question' | 'concept' | 'claim' | 'evidence';
export type EvidenceState = 'supported' | 'limited' | 'disputed' | 'hypothesis';

export interface KnowledgeNode {
  id: string; // 稳定 ID，用于跨扩展去重复用
  type: NodeType;
  title: string;
  summary: string;
  domains: string[];
  sourceIds: string[];
  state: EvidenceState;
  blindSpot?: string; // 有依据的认知盲区或待核查条件，非评分
  conditions?: string[]; // 可选：主张成立的关键适用条件
}

export type RelationType =
  | 'related'
  | 'prerequisite'
  | 'explains'
  | 'supports'
  | 'challenges'
  | 'depends_on';

export interface KnowledgeEdge {
  id: string; // 稳定 ID
  from: string;
  to: string;
  relation: RelationType;
  parentReason: string; // 与父节点的直接联系
  rootReason: string; // 如何帮助解释原始主题
  novelty: string; // 相对已有图谱的新增认知
  sourceIds: string[];
  state: EvidenceState;
}

export interface Graph {
  rootId: string;
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  sources: Source[];
}

export interface ExplorationCompletion {
  summary: string;
  keyTakeaways?: string[];
  openQuestions?: string[];
  sourceIds: string[];
  evidenceNotice?: string;
  savedAt: string; // ISO-8601
}

export interface Exploration {
  id: string;
  version: 1;
  graph: Graph;
  activeNodeId: string;
  visitedNodeIds: string[];
  pathNodeIds: string[];
  status: 'in_progress' | 'completed';
  createdAt: string;
  updatedAt: string;
  completion?: ExplorationCompletion;
}

export interface Star {
  id: string; // 与 explorationId 1:1 稳定绑定，如 `star_${explorationId}`
  explorationId: string;
  title: string;
  domains: string[];
  summary?: string;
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

/* ==================== API 统一信封与错误码 ==================== */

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

/* ==================== API 请求 / 响应 DTO ==================== */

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
  isMock?: boolean; // 仅开发示例存在，正式接口不包含或为 false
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
