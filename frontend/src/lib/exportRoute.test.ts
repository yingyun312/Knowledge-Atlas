import { describe, expect, it } from 'vitest';
import { buildRouteCardMarkdown } from './exportRoute';
import type { Exploration } from '../types/atlas';

describe('buildRouteCardMarkdown', () => {
  it('includes visited nodes, connection reasons, completion, and sources while excluding unvisited branches', () => {
    const exp: Exploration = {
      id: 'exp_export_1',
      version: 1,
      graph: {
        rootId: 'n_root',
        nodes: [
          {
            id: 'n_root',
            type: 'question',
            title: '<em>AI 编程</em>能否显著提效',
            summary: '区分局部产出与团队交付效率。',
            domains: ['软件工程'],
            sourceIds: ['s1'],
            state: 'disputed',
          },
          {
            id: 'n_solow',
            type: 'concept',
            title: '索洛生产率悖论',
            summary: '配套流程重构滞后会导致整体生产率延迟显现。',
            domains: ['经济学'],
            sourceIds: ['s2'],
            state: 'limited',
            conditions: ['代码评审自动化未跟上生成速度'],
            blindSpot: '缺少中大型团队长期跟踪数据。',
          },
          {
            id: 'n_unvisited',
            type: 'claim',
            title: '绝不应出现在路线卡中的未访问分支',
            summary: '未读节点内容',
            domains: ['质量保障'],
            sourceIds: ['s_secret_unvisited'],
            state: 'limited',
          },
        ],
        edges: [
          {
            id: 'e1',
            from: 'n_root',
            to: 'n_solow',
            relation: 'explains',
            parentReason: '经济学历史类比',
            rootReason: '解释为何工具提速未立刻体现在整体交付指标上',
            novelty: '引入配套流程重构期概念',
            sourceIds: ['s2'],
            state: 'supported',
          },
          {
            id: 'e_unvisited',
            from: 'n_root',
            to: 'n_unvisited',
            relation: 'challenges',
            parentReason: '不应导出',
            rootReason: '不应导出',
            novelty: '不应导出',
            sourceIds: ['s_secret_unvisited'],
            state: 'limited',
          },
        ],
        sources: [
          {
            id: 's1',
            url: 'https://www.zhihu.com/question/1',
            title: '研发交付效率讨论',
            author: null,
            kind: 'zhihu',
            access: 'summary',
            retrievedAt: '2026-11-27T11:00:00Z',
          },
          {
            id: 's2',
            url: 'https://zhuanlan.zhihu.com/p/2',
            title: '索洛悖论与工程组织',
            author: '作者甲',
            kind: 'zhihu',
            access: 'summary',
            retrievedAt: '2026-11-27T11:00:00Z',
          },
          {
            id: 's_secret_unvisited',
            url: 'https://www.zhihu.com/question/999',
            title: '未访问分支专属来源',
            author: '未读作者',
            kind: 'zhihu',
            access: 'summary',
            retrievedAt: '2026-11-27T11:00:00Z',
          },
        ],
      },
      nodePositions: { n_root: { x: 0, y: 0 }, n_solow: { x: 300, y: 0 }, n_unvisited: { x: 300, y: 150 } },
      activeNodeId: 'n_solow',
      visitedNodeIds: ['n_root', 'n_solow'],
      pathNodeIds: ['n_root', 'n_solow'],
      weakSuggestions: [],
      status: 'completed',
      createdAt: '2026-11-27T11:00:00Z',
      updatedAt: '2026-11-27T11:05:00Z',
      completion: {
        summary: '编码速度不等同于项目交付效率。',
        keyTakeaways: ['配套流程滞后会抵消局部提速'],
        openQuestions: ['自动化测试成熟团队的数据如何？'],
        sourceIds: ['s1', 's2'],
        evidenceNotice: '引用均为摘要级材料。',
        savedAt: '2026-11-27T11:05:00Z',
      },
    };

    const md = buildRouteCardMarkdown(exp);
    expect(md).toContain('# 知脉探索路线卡：AI 编程能否显著提效');
    expect(md).toContain('索洛生产率悖论');
    expect(md).toContain('解释为何工具提速未立刻体现在整体交付指标上');
    expect(md).toContain('引入配套流程重构期概念');
    expect(md).toContain('作者信息未提供');
    expect(md).toContain('编码速度不等同于项目交付效率。');
    expect(md).not.toContain('绝不应出现在路线卡中的未访问分支');
    expect(md).not.toContain('未访问分支专属来源');
    expect(md).toContain('索洛生产率悖论（经济学）');
    expect(md).toContain('基于搜索摘要，未核读全文');
    expect(md).not.toContain('依据有限');
  });
});
