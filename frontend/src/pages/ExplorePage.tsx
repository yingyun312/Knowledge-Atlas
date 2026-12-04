import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type Edge,
  type Node,
  type NodeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertTriangle,
  Anchor,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  BookmarkCheck,
  ChevronDown,
  ChevronRight,
  Compass,
  Download,
  List,
  Loader2,
  Map as MapIcon,
  PanelBottomOpen,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import type {
  ExpandDirection,
  Exploration,
  Star,
} from '../types/atlas';
import { apiExpandExploration } from '../lib/apiClient';
import {
  buildExpandRequest,
  countDirectDescendants,
  getHiddenSubtreeIds,
  mergeExpandPatch,
} from '../lib/graphEngine';
import { getEvidenceBadge, NODE_TYPE_LABELS, RELATION_LABELS } from '../lib/labels';
import { getOpeningViewport, MIN_GRAPH_ZOOM } from '../lib/graphViewport';
import { sanitizeDisplayText } from '../lib/textUtils';
import { buildRouteCardMarkdown, downloadMarkdownFile } from '../lib/exportRoute';
import {
  ConnectionEdge,
  KnowledgeNodeCard,
  type AtlasEdgeData,
  type AtlasNodeData,
} from '../components/GraphNodesAndEdges';
import { SourceList } from '../components/SourceList';
import { RecapModal } from '../components/RecapModal';
import { NewTopicModal } from '../components/NewTopicModal';

const nodeTypes = { atlasNode: KnowledgeNodeCard };
const edgeTypes = { connectionEdge: ConnectionEdge };
type NodeDimensions = NonNullable<Node<AtlasNodeData>['measured']>;

function FrameOpeningGraph({ rootId }: { rootId: string }) {
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  // Positions are controlled here. Read React Flow's measurements without storing them on explorations.
  const nodesMeasured = useStore(({ nodeLookup }) => nodeLookup.size > 0 &&
    Array.from(nodeLookup.values()).every(({ measured }) => Boolean(measured.width && measured.height)),
  );
  const { viewportInitialized, getNodes, getEdges, getNodesBounds, setViewport } = useReactFlow();
  const framed = useRef(false);

  useLayoutEffect(() => {
    if (framed.current || !viewportInitialized || !nodesMeasured || !width || !height) return;

    const nodes = getNodes();
    const root = nodes.find((node) => node.id === rootId) ?? nodes[0];
    if (!root) return;
    const firstLayerIds = new Set(
      getEdges().filter((edge) => edge.source === root.id).map((edge) => edge.target),
    );
    const firstLayer = nodes.filter((node) => node.id === root.id || firstLayerIds.has(node.id));

    framed.current = true;
    void setViewport(getOpeningViewport(
      getNodesBounds(nodes), getNodesBounds(firstLayer), getNodesBounds([root]), width, height,
    ));
  }, [getEdges, getNodes, getNodesBounds, height, nodesMeasured, rootId, setViewport, viewportInitialized, width]);

  return null;
}

interface ExplorePageProps {
  exploration: Exploration | null;
  draftExploration?: Exploration | null;
  starredIds: Set<string>;
  getActiveExploration: () => Exploration | null;
  onUpdateExploration: (next: Exploration) => void;
  onBackToDiscover: () => void;
  onStartNewTopic: (topic: string, entry: 'weak_suggestion' | 'new_topic') => void;
  onResumeDraft?: () => void;
  onDiscardDraft?: () => void;
  onStarSaved: (updated: Exploration, star: Star, isUpdate: boolean) => void;
  onGoUniverse: () => void;
}

function WorkbenchInner({
  exploration,
  draftExploration,
  starredIds,
  getActiveExploration,
  onUpdateExploration,
  onBackToDiscover,
  onStartNewTopic,
  onResumeDraft,
  onDiscardDraft,
  onStarSaved,
  onGoUniverse,
}: ExplorePageProps) {
  const { setCenter, fitView } = useReactFlow();

  const [selection, setSelection] = useState<{ kind: 'node' | 'edge'; id: string } | null>(
    exploration ? { kind: 'node', id: exploration.activeNodeId } : null,
  );
  const [expanding, setExpanding] = useState<ExpandDirection | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>(
    '就绪 · 点击节点阅读详情，点击连线查看 Connection 解释（点击展开按钮才发起检索）',
  );
  const [lastRetry, setLastRetry] = useState<(() => void) | null>(null);
  const [listMode, setListMode] = useState(false);
  const [nodeMeasurements, setNodeMeasurements] = useState<Record<string, NodeDimensions>>({});
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileDetailCollapsed, setMobileDetailCollapsed] = useState(true);
  const [recapOpen, setRecapOpen] = useState(false);
  const [newTopicOpen, setNewTopicOpen] = useState(false);
  const [customFocus, setCustomFocus] = useState('');
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<Set<string>>(() => new Set());
  const mounted = useRef(false);
  const expandInFlight = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    return () => { mounted.current = false; };
  }, []);

  const getCurrentExploration = useCallback(() => {
    const current = getActiveExploration();
    return current?.id === exploration?.id ? current : null;
  }, [exploration?.id, getActiveExploration]);

  const activeSelection = useMemo(() => {
    if (!exploration) return null;
    if (selection) {
      if (
        selection.kind === 'node' &&
        exploration.graph.nodes.some((n) => n.id === selection.id)
      ) {
        return selection;
      }
      if (
        selection.kind === 'edge' &&
        exploration.graph.edges.some((e) => e.id === selection.id)
      ) {
        return selection;
      }
    }
    return { kind: 'node' as const, id: exploration.activeNodeId || exploration.graph.rootId };
  }, [exploration, selection]);

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      const current = getCurrentExploration();
      if (!current) return;
      setSelection({ kind: 'node', id: nodeId });
      setCustomFocus('');
      setMobileDetailCollapsed(false);
      setMobileLeftOpen(false);

      const visited = current.visitedNodeIds.includes(nodeId)
        ? current.visitedNodeIds
        : [...current.visitedNodeIds, nodeId];
      const lastPath = current.pathNodeIds[current.pathNodeIds.length - 1];
      const path =
        lastPath === nodeId ? current.pathNodeIds : [...current.pathNodeIds, nodeId];

      onUpdateExploration({
        ...current,
        activeNodeId: nodeId,
        visitedNodeIds: visited,
        pathNodeIds: path,
      });
    },
    [getCurrentExploration, onUpdateExploration],
  );

  const handleSelectEdge = useCallback((edgeId: string) => {
    setSelection({ kind: 'edge', id: edgeId });
    setMobileDetailCollapsed(false);
  }, []);

  const handleFocusRoot = useCallback(() => {
    if (!exploration) return;
    handleSelectNode(exploration.graph.rootId);
    const pos = exploration.nodePositions[exploration.graph.rootId];
    if (pos) {
      void setCenter(pos.x + 118, pos.y + 48, { zoom: 1, duration: 350 });
    } else {
      void fitView({ duration: 350 });
    }
    setStatusMsg('已定位回原始根问题，可在右侧查看汇总与新增理解。');
  }, [exploration, handleSelectNode, setCenter, fitView]);

  const handleStepBack = useCallback(() => {
    const current = getCurrentExploration();
    if (!current || current.pathNodeIds.length <= 1) return;
    const nextPath = current.pathNodeIds.slice(0, -1);
    const prevNodeId = nextPath[nextPath.length - 1];
    setSelection({ kind: 'node', id: prevNodeId });
    setCustomFocus('');
    setMobileDetailCollapsed(false);
    setCollapsedNodeIds((prev) => {
      if (!prev.has(prevNodeId)) return prev;
      const next = new Set(prev);
      next.delete(prevNodeId);
      return next;
    });
    onUpdateExploration({
      ...current,
      activeNodeId: prevNodeId,
      pathNodeIds: nextPath,
    });
    const pos = current.nodePositions[prevNodeId];
    if (pos) {
      void setCenter(pos.x + 118, pos.y + 48, { zoom: 1, duration: 280 });
    }
    setStatusMsg('已回退到上一步节点。');
  }, [getCurrentExploration, onUpdateExploration, setCenter]);

  const toggleCollapseNode = useCallback((nodeId: string) => {
    setCollapsedNodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
        setStatusMsg('已展开该节点的下游分支。');
      } else {
        next.add(nodeId);
        setStatusMsg('已收起该节点的下游分支（可在详情栏随时恢复）。');
      }
      return next;
    });
  }, []);

  const handleExpand = useCallback(
    async (targetNodeId: string, direction: ExpandDirection, focusHint?: string) => {
      const current = getCurrentExploration();
      if (!current || expandInFlight.current) return;
      const request = buildExpandRequest(current, targetNodeId, direction, focusHint);
      if (!request) {
        setStatusMsg('当前节点已不在图谱中，请重新选择要扩展的节点。');
        return;
      }
      const dirText =
        direction === 'lateral'
          ? '横向跨领域拓展'
          : direction === 'blindspot'
            ? '沿认知盲区深入检索'
            : '纵向机制深入';

      expandInFlight.current = true;
      setExpanding(direction);
      setLastRetry(null);
      setStatusMsg(`正在执行「${dirText}」并检索真实来源…`);

      const res = await apiExpandExploration(request);
      expandInFlight.current = false;
      if (!mounted.current) return;
      const latest = getCurrentExploration();
      if (!latest) return;
      setExpanding(null);

      if (!res.ok) {
        setStatusMsg(`${dirText}失败：${res.error.message}`);
        if (res.error.retryable) {
          setLastRetry(() => () => void handleExpand(targetNodeId, direction, focusHint));
        }
        return;
      }

      if (res.data.status === 'no_new_knowledge') {
        // Still merge weak suggestions if any, without mutating nodes/edges
        if ((res.data.weakSuggestions ?? []).length > 0) {
          const merged = mergeExpandPatch(latest, targetNodeId, res.data);
          onUpdateExploration(merged.exploration);
        }
        setStatusMsg(
          res.data.message ?? '暂未找到相对已有图谱有增量价值的新关联，已完整保留原图。',
        );
        return;
      }

      const merged = mergeExpandPatch(latest, targetNodeId, res.data);
      onUpdateExploration(merged.exploration);
      setStatusMsg(
        `${dirText}完成：新增 ${merged.addedNodeCount} 个节点、${merged.addedEdgeCount} 条关系` +
          (merged.reusedNodeCount > 0 ? `（复用 ${merged.reusedNodeCount} 个已有节点）` : '') +
          (merged.addedWeakCount > 0 ? `，另有 ${merged.addedWeakCount} 条弱关联延伸灵感` : '') +
          '，旧节点位置已保留。',
      );
    },
    [getCurrentExploration, onUpdateExploration],
  );

  const hiddenNodeIds = useMemo(() => {
    if (!exploration) return new Set<string>();
    return getHiddenSubtreeIds(exploration.graph, collapsedNodeIds);
  }, [exploration, collapsedNodeIds]);

  const graphSources = exploration?.graph.sources;
  const contentSourceIds = useMemo(
    () => new Set(graphSources?.filter((source) => source.access !== 'metadata').map((source) => source.id)),
    [graphSources],
  );

  const rfNodes: Node<AtlasNodeData>[] = useMemo(() => {
    if (!exploration) return [];
    return exploration.graph.nodes
      .filter((n) => !hiddenNodeIds.has(n.id))
      .map((n) => ({
        id: n.id,
        type: 'atlasNode',
        position: exploration.nodePositions[n.id] ?? { x: 40, y: 120 },
        measured: nodeMeasurements[n.id],
        data: {
          node: n,
          evidenceBadge: getEvidenceBadge(n, contentSourceIds),
          isRoot: n.id === exploration.graph.rootId,
          isVisited: exploration.visitedNodeIds.includes(n.id),
          isSelected: activeSelection?.kind === 'node' && activeSelection.id === n.id,
          collapsedChildCount: collapsedNodeIds.has(n.id)
            ? countDirectDescendants(exploration.graph, n.id)
            : 0,
        },
      }));
  }, [exploration, activeSelection, hiddenNodeIds, collapsedNodeIds, contentSourceIds, nodeMeasurements]);

  const rfEdges: Edge<AtlasEdgeData>[] = useMemo(() => {
    if (!exploration) return [];
    return exploration.graph.edges
      .filter((e) => !hiddenNodeIds.has(e.from) && !hiddenNodeIds.has(e.to))
      .map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        type: 'connectionEdge',
        data: {
          edge: e,
          isSelected: activeSelection?.kind === 'edge' && activeSelection.id === e.id,
          onSelectEdge: handleSelectEdge,
        },
      }));
  }, [exploration, activeSelection, handleSelectEdge, hiddenNodeIds]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<Node<AtlasNodeData>>[]) => {
      const current = getCurrentExploration();
      if (!current) return;

      // MiniMap reads dimensions from the controlled nodes. Keep them local to this workbench.
      const measurements = changes.flatMap((change) =>
        change.type === 'dimensions' && change.dimensions
          ? [[change.id, change.dimensions] as const]
          : [],
      );
      if (measurements.length) {
        setNodeMeasurements((previous) => {
          const resized = measurements.some(([id, { width, height }]) =>
            previous[id]?.width !== width || previous[id]?.height !== height,
          );
          return resized ? { ...previous, ...Object.fromEntries(measurements) } : previous;
        });
      }

      const moved = changes.flatMap((change) => {
        if (change.type !== 'position' || !change.position || !current.nodePositions[change.id]) {
          return [];
        }
        return [[change.id, {
          x: Math.round(change.position.x),
          y: Math.round(change.position.y),
        }] as const];
      });
      if (moved.length) {
        onUpdateExploration({
          ...current,
          nodePositions: { ...current.nodePositions, ...Object.fromEntries(moved) },
        });
      }
    },
    [getCurrentExploration, onUpdateExploration],
  );

  if (!exploration) {
    const draftRoot = draftExploration?.graph.nodes.find(
      (n) => n.id === draftExploration.graph.rootId,
    );
    return (
      <main className="discover-container">
        <div className="detail-card" style={{ padding: 28, textAlign: 'center' }}>
          <Compass size={32} color="var(--accent-primary)" style={{ marginBottom: 10 }} />
          <h2 style={{ margin: '0 0 8px' }}>尚未开启主题探索</h2>
          <p style={{ margin: '0 0 18px', color: 'var(--text-secondary)', fontSize: 14 }}>
            请先前往「发现」页选择一张认知卡片或搜索问题，或前往「我的星空」恢复已保存的历史探索。
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={onBackToDiscover}>
              前往发现首页
            </button>
            <button type="button" className="btn" onClick={onGoUniverse}>
              查看我的星空
            </button>
          </div>
        </div>

        {draftExploration && onResumeDraft && (
          <div
            className="detail-card"
            style={{
              marginTop: 16,
              padding: 20,
              border: '1px dashed var(--accent-primary)',
              background: 'var(--bg-surface)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <span className="badge badge-limited" style={{ marginBottom: 6 }}>
                  本地草稿 · 尚未点亮星星
                </span>
                <div style={{ fontSize: 16, fontWeight: 600 }}>
                  恢复上次未完成草稿：{sanitizeDisplayText(draftRoot?.title) || '未命名探索'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  已访问 {draftExploration.visitedNodeIds.length}/{draftExploration.graph.nodes.length} 个节点 ·
                  保存时间 {new Date(draftExploration.updatedAt).toLocaleString('zh-CN')}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={onResumeDraft}>
                  恢复继续探索
                </button>
                {onDiscardDraft && (
                  <button type="button" className="btn btn-sm" onClick={onDiscardDraft}>
                    放弃草稿
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  const rootNode = exploration.graph.nodes.find((n) => n.id === exploration.graph.rootId);
  const selectedNode =
    activeSelection?.kind === 'node'
      ? exploration.graph.nodes.find((n) => n.id === activeSelection.id) ?? null
      : null;
  const selectedEdge =
    activeSelection?.kind === 'edge'
      ? exploration.graph.edges.find((e) => e.id === activeSelection.id) ?? null
      : null;
  const selectedItem = selectedEdge ?? selectedNode;
  const selectedEvidenceBadge = selectedItem && getEvidenceBadge(selectedItem, contentSourceIds);

  const nonRootVisitedNodes = exploration.graph.nodes.filter(
    (n) => n.id !== exploration.graph.rootId && exploration.visitedNodeIds.includes(n.id),
  );
  const selectedDescendantCount = selectedNode
    ? countDirectDescendants(exploration.graph, selectedNode.id)
    : 0;
  const isSelectedCollapsed = selectedNode ? collapsedNodeIds.has(selectedNode.id) : false;

  return (
    <main className="workbench">
      {/* Sticky Top Anchor Bar */}
      <div className="wb-topbar">
        <button type="button" className="btn btn-sm" onClick={onBackToDiscover}>
          <ArrowLeft size={14} /> 返回发现
        </button>

        <button
          type="button"
          className="wb-anchor"
          onClick={handleFocusRoot}
          title="点击定位根问题并查看新增理解"
        >
          <span className="wb-anchor-tag">原始主题</span>
          <span className="wb-anchor-title">{sanitizeDisplayText(rootNode?.title)}</span>
        </button>

        <div className="wb-actions">
          <button
            type="button"
            className="btn btn-sm mobile-only"
            onClick={() => setMobileLeftOpen((v) => !v)}
          >
            <PanelLeftOpen size={14} /> 路径
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={exploration.pathNodeIds.length <= 1}
            onClick={handleStepBack}
            title="回退到上一个浏览节点"
          >
            <Undo2 size={14} /> 上一步
          </button>
          <button type="button" className="btn btn-sm" onClick={handleFocusRoot}>
            <Anchor size={14} /> 回到根问题
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setNewTopicOpen(true)}>
            <Plus size={14} /> 新建主题
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              const titleSlug = sanitizeDisplayText(rootNode?.title || '知脉探索')
                .replace(/[\\/:*?"<>|]/g, '_')
                .slice(0, 32);
              downloadMarkdownFile(
                `知脉路线卡-${titleSlug}.md`,
                buildRouteCardMarkdown(exploration),
              );
              setStatusMsg('已导出当前已访问节点的 Markdown 探索路线卡。');
            }}
            title="导出当前已访问路径为 Markdown 路线卡"
          >
            <Download size={14} /> 导出路线卡
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setRecapOpen(true)}
          >
            <BookmarkCheck size={14} /> 保存 / 结束探索
          </button>
        </div>
      </div>

      {exploration.generation === 'sources' && (
        <div className="wb-fallback-banner" role="status">
          <AlertTriangle size={14} style={{ flexShrink: 0 }} />
          <span>
            初始分支来自知乎搜索摘要。可查看原文，或选中节点继续扩展。
          </span>
        </div>
      )}

      {/* Main 3-column Body */}
      <div className="wb-main">
        {/* Left Sidebar: Exploration Path & Weak Suggestions */}
        <aside className={`wb-left ${mobileLeftOpen ? 'mobile-open' : ''}`}>
          <div>
            <div className="section-label">已探索路径</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
              已读 {exploration.visitedNodeIds.length}/{exploration.graph.nodes.length} 节点 ·{' '}
              {exploration.graph.edges.length} 条关系
            </div>
            {exploration.pathNodeIds.map((nid, idx) => {
              const node = exploration.graph.nodes.find((n) => n.id === nid);
              if (!node) return null;
              const isAct = activeSelection?.kind === 'node' && activeSelection.id === nid;
              return (
                <button
                  key={`${nid}_${idx}`}
                  type="button"
                  className={`path-btn ${isAct ? 'active' : ''}`}
                  onClick={() => handleSelectNode(nid)}
                >
                  <span>{idx === 0 ? '⚓' : '↳'}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {sanitizeDisplayText(node.title)}
                  </span>
                </button>
              );
            })}
          </div>

          <div>
            <div className="section-label">延伸灵感（弱关联）</div>
            {exploration.weakSuggestions.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                弱关联方向不会硬连进当前主图，出现时会显示在这里供你另开独立新主题。
              </div>
            ) : (
              exploration.weakSuggestions.map((w) => (
                <div key={w.topic} className="weak-card">
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>{w.topic}</div>
                  <div style={{ color: 'var(--text-secondary)', marginBottom: 8 }}>{w.reason}</div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onStartNewTopic(w.topic, 'weak_suggestion')}
                  >
                    以此开启独立新探索 →
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Center: 2D React Flow Graph or Accessible List Mode */}
        <section className="wb-center">
          <div className="canvas-overlay-tools">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setListMode((v) => !v)}
            >
              {listMode ? (
                <>
                  <MapIcon size={13} /> 切换图谱视图
                </>
              ) : (
                <>
                  <List size={13} /> 列表阅读视图
                </>
              )}
            </button>
            <button
              type="button"
              className="btn btn-sm mobile-only"
              onClick={() => setMobileDetailCollapsed((v) => !v)}
            >
              <PanelBottomOpen size={13} /> {mobileDetailCollapsed ? '展开详情' : '收起详情'}
            </button>
          </div>

          {listMode ? (
            <div className="graph-list">
              <div className="section-label">全部节点（列表阅读模式）</div>
              {exploration.graph.nodes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className="source-item graph-list-button"
                  aria-pressed={activeSelection?.kind === 'node' && activeSelection.id === n.id}
                  onClick={() => handleSelectNode(n.id)}
                >
                  <strong>{sanitizeDisplayText(n.title)}</strong>
                  <span>{sanitizeDisplayText(n.summary)}</span>
                </button>
              ))}
              <div className="section-label" style={{ marginTop: 16 }}>
                全部关系边（点击查看 Connection 解释）
              </div>
              {exploration.graph.edges.map((e) => {
                const from = exploration.graph.nodes.find((n) => n.id === e.from);
                const to = exploration.graph.nodes.find((n) => n.id === e.to);
                return (
                  <button
                    key={e.id}
                    type="button"
                    className="source-item graph-list-button"
                    aria-pressed={activeSelection?.kind === 'edge' && activeSelection.id === e.id}
                    onClick={() => handleSelectEdge(e.id)}
                  >
                    <strong>
                      {sanitizeDisplayText(from?.title)} —[{RELATION_LABELS[e.relation]}]→{' '}
                      {sanitizeDisplayText(to?.title)}
                    </strong>
                    <span>对原题价值：{e.rootReason}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <ReactFlow
              nodes={rfNodes}
              edges={rfEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={handleNodesChange}
              onNodeClick={(_, node) => handleSelectNode(node.id)}
              onEdgeClick={(_, edge) => handleSelectEdge(edge.id)}
              minZoom={MIN_GRAPH_ZOOM}
              maxZoom={1.6}
            >
              <FrameOpeningGraph rootId={exploration.graph.rootId} />
              <Background gap={20} size={1} color="#DCD8CE" />
              <Controls showInteractive={false} />
              <MiniMap
                className="wb-minimap"
                ariaLabel="图谱全览"
                pannable
                zoomable
                style={{ width: 132, height: 84 }}
                bgColor="#E5EFF8"
                maskColor="rgba(37, 62, 89, 0.15)"
                maskStrokeColor="#155E75"
                maskStrokeWidth={1.5}
                nodeColor={(n) => (n.id === exploration.graph.rootId ? '#0F766E' : '#527391')}
              />
            </ReactFlow>
          )}
        </section>

        {/* Right Inspector Panel (Bottom Sheet on Mobile) */}
        <aside className={`wb-right ${mobileDetailCollapsed ? 'mobile-collapsed' : ''}`}>
          {selectedEdge ? (
            <>
              <div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span className="badge badge-domain">
                    Connection：{RELATION_LABELS[selectedEdge.relation]}
                  </span>
                  {selectedEvidenceBadge && (
                    <span className={`badge ${selectedEvidenceBadge.badgeClass}`}>
                      {selectedEvidenceBadge.symbol} {selectedEvidenceBadge.label}
                    </span>
                  )}
                </div>
                <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>
                  {sanitizeDisplayText(
                    exploration.graph.nodes.find((n) => n.id === selectedEdge.from)?.title,
                  )}{' '}
                  →{' '}
                  {sanitizeDisplayText(
                    exploration.graph.nodes.find((n) => n.id === selectedEdge.to)?.title,
                  )}
                </h3>
              </div>

              <div className="detail-card">
                <div style={{ marginBottom: 10 }}>
                  <strong>1. 与父节点的直接联系</strong>
                  <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
                    {selectedEdge.parentReason}
                  </p>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <strong>2. 如何帮助理解原始主题</strong>
                  <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
                    {selectedEdge.rootReason}
                  </p>
                </div>
                {selectedEdge.novelty && (
                  <div>
                    <strong>3. 本次新增认知（增量）</strong>
                    <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
                      {selectedEdge.novelty}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <div className="section-label">支撑该关系的来源</div>
                <SourceList
                  sources={exploration.graph.sources.filter((s) =>
                    selectedEdge.sourceIds.includes(s.id),
                  )}
                  emptyText="该关系当前标注为待验证联系，暂无直接原文支撑。"
                />
              </div>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => handleSelectNode(selectedEdge.to)}
              >
                查看目标节点详情 →
              </button>
            </>
          ) : selectedNode ? (
            <>
              <div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span className="badge badge-domain">
                    {selectedNode.id === exploration.graph.rootId
                      ? '根问题'
                      : NODE_TYPE_LABELS[selectedNode.type]}
                  </span>
                  {selectedEvidenceBadge && (
                    <span className={`badge ${selectedEvidenceBadge.badgeClass}`}>
                      {selectedEvidenceBadge.symbol} {selectedEvidenceBadge.label}
                    </span>
                  )}
                  {selectedNode.domains.map((d) => (
                    <span key={d} className="badge badge-domain">
                      {d}
                    </span>
                  ))}
                </div>
                <h3 style={{ margin: '0 0 8px', fontSize: 17, lineHeight: 1.4 }}>
                  {sanitizeDisplayText(selectedNode.title)}
                </h3>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
                  {sanitizeDisplayText(selectedNode.summary)}
                </p>
              </div>

              {selectedDescendantCount > 0 && (
                <div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => toggleCollapseNode(selectedNode.id)}
                  >
                    {isSelectedCollapsed ? (
                      <>
                        <ChevronRight size={14} /> 展开下游分支 (+{selectedDescendantCount})
                      </>
                    ) : (
                      <>
                        <ChevronDown size={14} /> 收起下游分支 ({selectedDescendantCount})
                      </>
                    )}
                  </button>
                </div>
              )}

              {selectedNode.id === exploration.graph.rootId && nonRootVisitedNodes.length > 0 && (
                <div className="detail-card">
                  <strong>本次探索对原题的新增理解（已访问路径）</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, marginBottom: 8 }}>
                    仅汇集你实际打开过的 {nonRootVisitedNodes.length} 个分支节点：
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {nonRootVisitedNodes.map((vn) => {
                      const edge = exploration.graph.edges.find((e) => e.to === vn.id);
                      return (
                        <div
                          key={vn.id}
                          style={{
                            borderLeft: '2px solid var(--accent-primary)',
                            paddingLeft: 8,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectNode(vn.id)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              color: 'var(--accent-primary)',
                              fontWeight: 600,
                              fontSize: 13,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            {sanitizeDisplayText(vn.title)} →
                          </button>
                          {edge?.rootReason && (
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {edge.rootReason}
                            </div>
                          )}
                          {edge?.novelty && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                              新增认知：{edge.novelty}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedNode.conditions && selectedNode.conditions.length > 0 && (
                <div className="detail-card">
                  <strong>关键适用条件</strong>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {selectedNode.conditions.map((c) => (
                      <li key={c}>{sanitizeDisplayText(c)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {(() => {
                const incoming = exploration.graph.edges.find((e) => e.to === selectedNode.id);
                if (!incoming) return null;
                return (
                  <div className="detail-card">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 4,
                      }}
                    >
                      <strong>与原始主题的联系</strong>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleSelectEdge(incoming.id)}
                      >
                        看完整边解释
                      </button>
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>{sanitizeDisplayText(incoming.rootReason)}</div>
                  </div>
                );
              })()}

              {selectedNode.blindSpot && (
                <div className="blindspot-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                    <AlertTriangle size={14} color="#B45309" /> 认知盲区 / 待核查前提
                  </div>
                  <p style={{ margin: '6px 0 10px', color: 'var(--text-primary)' }}>
                    {sanitizeDisplayText(selectedNode.blindSpot)}
                  </p>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={Boolean(expanding)}
                    onClick={() =>
                      void handleExpand(selectedNode.id, 'blindspot', selectedNode.blindSpot)
                    }
                  >
                    {expanding === 'blindspot' ? (
                      <>
                        <Loader2 size={13} className="spin" /> 正在检索盲区…
                      </>
                    ) : (
                      '沿此盲区继续检索'
                    )}
                  </button>
                </div>
              )}

              <div>
                <div className="section-label">按需动态扩展（点击按钮后才发请求）</div>
                <input
                  type="text"
                  className="focus-hint-input"
                  maxLength={200}
                  value={customFocus}
                  onChange={(e) => setCustomFocus(e.target.value)}
                  placeholder="可选：指定追问角度，如「中小团队成本对比」"
                  aria-label="自定义扩展关注点"
                  disabled={Boolean(expanding)}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={Boolean(expanding)}
                    onClick={() =>
                      void handleExpand(
                        selectedNode.id,
                        'lateral',
                        customFocus.trim() || undefined,
                      )
                    }
                  >
                    {expanding === 'lateral' ? (
                      <>
                        <Loader2 size={13} className="spin" /> 拓展中…
                      </>
                    ) : (
                      <>
                        <ArrowLeftRight size={13} /> 横向跨领域拓展
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={Boolean(expanding)}
                    onClick={() =>
                      void handleExpand(
                        selectedNode.id,
                        'vertical',
                        customFocus.trim() || undefined,
                      )
                    }
                  >
                    {expanding === 'vertical' ? (
                      <>
                        <Loader2 size={13} className="spin" /> 深入中…
                      </>
                    ) : (
                      <>
                        <ArrowDown size={13} /> 纵向机制深入
                      </>
                    )}
                  </button>
                </div>
                {customFocus.trim() && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ width: '100%', marginTop: 8 }}
                    disabled={Boolean(expanding)}
                    onClick={() =>
                      void handleExpand(selectedNode.id, 'blindspot', customFocus.trim())
                    }
                  >
                    {expanding === 'blindspot' ? (
                      <>
                        <Loader2 size={13} className="spin" /> 正在追查…
                      </>
                    ) : (
                      '按此关注点追查条件/盲区'
                    )}
                  </button>
                )}
              </div>

              <div>
                <div className="section-label">
                  证据与原文来源（
                  {
                    exploration.graph.sources.filter((s) =>
                      selectedNode.sourceIds.includes(s.id),
                    ).length
                  }
                  ）
                </div>
                <SourceList
                  sources={exploration.graph.sources.filter((s) =>
                    selectedNode.sourceIds.includes(s.id),
                  )}
                />
              </div>
            </>
          ) : null}
        </aside>
      </div>

      {/* Bottom Status Bar */}
      <div className="wb-statusbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {expanding && <Loader2 size={13} className="spin" />}
          <span>{statusMsg}</span>
        </div>
        {lastRetry && (
          <button type="button" className="btn btn-sm" onClick={lastRetry}>
            <RefreshCw size={12} /> 重试
          </button>
        )}
      </div>

      {recapOpen && (
        <RecapModal
          exploration={exploration}
          alreadyStarred={starredIds.has(exploration.id)}
          onClose={() => setRecapOpen(false)}
          onSaved={(updated, star, isUpdate) => {
            onStarSaved(updated, star, isUpdate);
          }}
          onGoUniverse={() => {
            setRecapOpen(false);
            onGoUniverse();
          }}
        />
      )}

      {newTopicOpen && (
        <NewTopicModal
          onClose={() => setNewTopicOpen(false)}
          onConfirm={(topic) => {
            setNewTopicOpen(false);
            onStartNewTopic(topic, 'new_topic');
          }}
        />
      )}
    </main>
  );
}

export function ExplorePage(props: ExplorePageProps) {
  return (
    <ReactFlowProvider>
      <WorkbenchInner {...props} />
    </ReactFlowProvider>
  );
}
