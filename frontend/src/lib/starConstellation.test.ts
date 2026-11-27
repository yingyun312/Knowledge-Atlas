import { describe, expect, it } from 'vitest';
import { computeStarLinks } from './starConstellation';
import type { Star } from '../types/atlas';

function makeStar(id: string, title: string, domains: string[]): Star {
  return {
    id,
    explorationId: `exp_${id}`,
    title,
    domains,
    nodeCount: 4,
    sourceCount: 2,
    savedAt: '2026-11-27T11:00:00Z',
  };
}

describe('computeStarLinks', () => {
  it('connects stars sharing meaningful domains with an explicit reason', () => {
    const stars = [
      makeStar('s1', 'AI 编程能否显著提效', ['软件工程', '经济学']),
      makeStar('s2', '远程办公对新人成长的影响', ['组织行为', '软件工程']),
      makeStar('s3', '周末补觉能还清睡眠债吗', ['健康', '认知科学']),
    ];

    const links = computeStarLinks(stars);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      fromId: 's1',
      toId: 's2',
      sharedDomains: ['软件工程'],
      reason: '共享领域：软件工程',
    });
  });

  it('ignores generic placeholder domains and avoids arbitrary links', () => {
    const stars = [
      makeStar('s1', '主题 A', ['主题探索', '核心主题']),
      makeStar('s2', '主题 B', ['主题探索', '知乎热榜']),
    ];

    expect(computeStarLinks(stars)).toEqual([]);
  });
});
