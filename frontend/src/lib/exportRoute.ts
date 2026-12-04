import type { Exploration } from '../types/atlas';
import { getEvidenceBadge, NODE_TYPE_LABELS, RELATION_LABELS, SOURCE_ACCESS_LABELS } from './labels';
import { getSafeExternalUrl, sanitizeDisplayText } from './textUtils';

/**
 * Build a portable Markdown route card strictly from visited nodes & their referenced sources.
 * Never includes unvisited nodes or unreferenced sources.
 */
export function buildRouteCardMarkdown(exploration: Exploration): string {
  const { rootId, nodes, edges, sources } = exploration.graph;
  const visitedSet = new Set(exploration.visitedNodeIds);
  const rootNode = nodes.find((n) => n.id === rootId);
  const rootTitle = sanitizeDisplayText(rootNode?.title) || '未命名探索';

  const visitedNodes = nodes.filter((n) => visitedSet.has(n.id));
  const visitedEdges = edges.filter((e) => visitedSet.has(e.from) && visitedSet.has(e.to));
  const nodeTitleMap = new Map(nodes.map((n) => [n.id, sanitizeDisplayText(n.title)]));

  const referencedSourceIds = new Set<string>();
  visitedNodes.forEach((n) => n.sourceIds.forEach((id) => referencedSourceIds.add(id)));
  visitedEdges.forEach((e) => e.sourceIds.forEach((id) => referencedSourceIds.add(id)));
  const usedSources = sources.filter((s) => referencedSourceIds.has(s.id));
  const contentSourceIds = new Set(usedSources.filter((s) => s.access !== 'metadata').map((s) => s.id));

  const lines: string[] = [
    `# 知脉探索路线卡：${rootTitle}`,
    '',
    `- **探索状态**：${exploration.status === 'completed' ? '已完成并点亮星空 ★' : '进行中草稿'}`,
    `- **更新时间**：${exploration.updatedAt}`,
    `- **已访问节点**：${visitedNodes.length} 个 · **已连接关系**：${visitedEdges.length} 条 · **关联来源**：${usedSources.length} 条`,
    '',
  ];

  if (exploration.completion?.summary) {
    lines.push('## 一、回归原题总结', '', sanitizeDisplayText(exploration.completion.summary), '');
    if (exploration.completion.keyTakeaways && exploration.completion.keyTakeaways.length > 0) {
      lines.push('### 关键收获');
      exploration.completion.keyTakeaways.forEach((t) => {
        lines.push(`- ${sanitizeDisplayText(t)}`);
      });
      lines.push('');
    }
    if (exploration.completion.openQuestions && exploration.completion.openQuestions.length > 0) {
      lines.push('### 仍待核实的开放问题');
      exploration.completion.openQuestions.forEach((q) => {
        lines.push(`- ${sanitizeDisplayText(q)}`);
      });
      lines.push('');
    }
    if (exploration.completion.evidenceNotice) {
      lines.push(`> **证据范围说明**：${sanitizeDisplayText(exploration.completion.evidenceNotice)}`, '');
    }
  }

  lines.push('## 二、已访问知识节点');
  visitedNodes.forEach((node, idx) => {
    const label = node.id === rootId ? '根问题' : NODE_TYPE_LABELS[node.type];
    const tags = [getEvidenceBadge(node, contentSourceIds)?.label, node.domains.join(' / ')].filter(Boolean);
    lines.push(
      '',
      `### ${idx + 1}. [${label}] ${sanitizeDisplayText(node.title)}${tags.length ? `（${tags.join(' · ')}）` : ''}`,
      sanitizeDisplayText(node.summary),
    );
    if (node.conditions && node.conditions.length > 0) {
      lines.push(`- **适用条件**：${node.conditions.map((c) => sanitizeDisplayText(c)).join('；')}`);
    }
    if (node.blindSpot) {
      lines.push(`- **认知盲区 / 待核查前提**：${sanitizeDisplayText(node.blindSpot)}`);
    }
  });
  lines.push('');

  if (visitedEdges.length > 0) {
    lines.push('## 三、Connection 关系链路');
    visitedEdges.forEach((edge) => {
      const fromTitle = nodeTitleMap.get(edge.from) || edge.from;
      const toTitle = nodeTitleMap.get(edge.to) || edge.to;
      lines.push(
        '',
        `- **${fromTitle} —[${RELATION_LABELS[edge.relation]}]→ ${toTitle}**`,
        `  - 与父节点直接联系：${sanitizeDisplayText(edge.parentReason)}`,
        `  - 对原始主题价值：${sanitizeDisplayText(edge.rootReason)}`,
      );
      if (edge.novelty) {
        lines.push(`  - 本次新增认知：${sanitizeDisplayText(edge.novelty)}`);
      }
    });
    lines.push('');
  }

  lines.push('## 四、可溯源原文列表');
  if (usedSources.length === 0) {
    lines.push('', '- 暂无可导出的原文来源。');
  } else {
    lines.push('');
    usedSources.forEach((src, i) => {
      const cleanTitle = sanitizeDisplayText(src.title);
      const safeUrl = getSafeExternalUrl(src.url);
      const author = src.author ? sanitizeDisplayText(src.author) : '作者信息未提供';
      const access = SOURCE_ACCESS_LABELS[src.access];
      const titlePart = safeUrl ? `[${cleanTitle}](${safeUrl})` : `${cleanTitle}（链接格式不可用）`;
      lines.push(`${i + 1}. ${titlePart} — ${author}（${access}）`);
    });
  }

  return lines.join('\n').trim() + '\n';
}

export function downloadMarkdownFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
