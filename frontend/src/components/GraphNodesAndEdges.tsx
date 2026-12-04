import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  Position,
  getBezierPath,
  type EdgeProps,
  type NodeProps,
} from '@xyflow/react';
import { Anchor, CheckCircle2 } from 'lucide-react';
import type { KnowledgeEdge, KnowledgeNode } from '../types/atlas';
import { NODE_TYPE_LABELS, RELATION_LABELS, type getEvidenceBadge } from '../lib/labels';
import { sanitizeDisplayText } from '../lib/textUtils';

export interface AtlasNodeData extends Record<string, unknown> {
  node: KnowledgeNode;
  evidenceBadge: ReturnType<typeof getEvidenceBadge>;
  isRoot: boolean;
  isVisited: boolean;
  isSelected: boolean;
  collapsedChildCount?: number;
}

export function KnowledgeNodeCard({ data }: NodeProps) {
  const { node, evidenceBadge, isRoot, isVisited, isSelected, collapsedChildCount } = data as AtlasNodeData;
  const cleanTitle = sanitizeDisplayText(node.title);

  const classes = [
    'rf-node-card',
    isRoot ? 'root' : '',
    isVisited ? 'visited' : '',
    isSelected ? 'selected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <Handle type="target" position={Position.Left} style={{ background: '#0F766E' }} />

      <div className="rf-node-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 }}>
          {isRoot ? (
            <>
              <Anchor size={11} color="#0F766E" /> 根问题
            </>
          ) : (
            NODE_TYPE_LABELS[node.type]
          )}
          {isVisited && <CheckCircle2 size={11} color="#0F766E" aria-label="已访问" />}
        </span>
        {evidenceBadge && (
          <span className={`badge ${evidenceBadge.badgeClass}`}>
            {evidenceBadge.symbol} {evidenceBadge.label}
          </span>
        )}
      </div>

      <div className="rf-node-title" title={cleanTitle}>
        {cleanTitle}
      </div>

      <div className="rf-node-domains">
        {node.domains.slice(0, 2).map((d) => (
          <span key={d} className="badge badge-domain" style={{ fontSize: 10 }}>
            {d}
          </span>
        ))}
        {Boolean(collapsedChildCount && collapsedChildCount > 0) && (
          <span className="badge badge-limited" style={{ fontSize: 10 }}>
            +{collapsedChildCount} 已收起
          </span>
        )}
      </div>

      <Handle type="source" position={Position.Right} style={{ background: '#0F766E' }} />
    </div>
  );
}

export interface AtlasEdgeData extends Record<string, unknown> {
  edge: KnowledgeEdge;
  isSelected: boolean;
  onSelectEdge: (edgeId: string) => void;
}

export function ConnectionEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps) {
  const { edge, isSelected, onSelectEdge } = data as AtlasEdgeData;
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: isSelected ? '#0F766E' : '#94A3B8',
          strokeWidth: isSelected ? 2.8 : 1.7,
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
        >
          <button
            type="button"
            className={`rf-edge-pill ${isSelected ? 'selected' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelectEdge(edge.id);
            }}
            title="点击查看这条关系的 Connection 解释"
          >
            {RELATION_LABELS[edge.relation]}
          </button>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
