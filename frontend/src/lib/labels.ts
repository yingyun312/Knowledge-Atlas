import type {
  DiscoverMode,
  EvidenceState,
  NodeType,
  RelationType,
  SourceAccess,
} from '../types/atlas';

export const EVIDENCE_STATE_META: Record<
  EvidenceState,
  { label: string; symbol: string; badgeClass: string }
> = {
  supported: { label: '有资料支撑', symbol: '✓', badgeClass: 'badge-supported' },
  limited: { label: '依据有限', symbol: '△', badgeClass: 'badge-limited' },
  disputed: { label: '存在争议', symbol: '⇄', badgeClass: 'badge-disputed' },
  hypothesis: { label: '待验证联系', symbol: '?', badgeClass: 'badge-hypothesis' },
};

export function getEvidenceBadge(
  item: { state: EvidenceState; sourceIds: readonly string[] },
  contentSourceIds: ReadonlySet<string>,
) {
  // Summary coverage is shown on the source itself, rather than as a warning on every node.
  if (item.state === 'limited' && item.sourceIds.some((id) => contentSourceIds.has(id))) return null;
  return EVIDENCE_STATE_META[item.state];
}

export const RELATION_LABELS: Record<RelationType, string> = {
  related: '相关',
  prerequisite: '前置知识',
  explains: '有助解释',
  supports: '支持',
  challenges: '限制/反驳',
  depends_on: '条件依赖',
};

export const NODE_TYPE_LABELS: Record<NodeType, string> = {
  question: '问题',
  concept: '概念',
  claim: '主张',
  evidence: '证据',
};

export const SOURCE_ACCESS_LABELS: Record<SourceAccess, string> = {
  summary: '基于搜索摘要，未核读全文',
  full: '已核读正文',
  metadata: '仅元信息',
};

export const DISCOVER_MODE_LABELS: Record<DiscoverMode, string> = {
  live: '实时热点发现',
  curated: '已预审真实来源',
  cached: '缓存内容',
};
