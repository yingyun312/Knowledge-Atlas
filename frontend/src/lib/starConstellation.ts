import type { Star } from '../types/atlas';

const GENERIC_DOMAINS = new Set(['主题探索', '核心主题', '未分类', '知乎热榜']);

export interface StarLink {
  id: string;
  fromId: string;
  toId: string;
  sharedDomains: string[];
  reason: string;
}

/**
 * Connect two saved stars ONLY when they share at least one meaningful non-generic domain.
 * Never invents arbitrary connections when domains are unrelated or generic.
 */
export function computeStarLinks(stars: Star[]): StarLink[] {
  const links: StarLink[] = [];
  for (let i = 0; i < stars.length; i += 1) {
    const a = stars[i];
    const domainsA = a.domains.filter((d) => d.trim() && !GENERIC_DOMAINS.has(d.trim()));
    if (domainsA.length === 0) continue;
    const setA = new Set(domainsA);

    for (let j = i + 1; j < stars.length; j += 1) {
      const b = stars[j];
      const shared = b.domains.filter((d) => setA.has(d.trim()));
      if (shared.length === 0) continue;
      const uniqueShared = Array.from(new Set(shared));
      links.push({
        id: `${a.id}__${b.id}`,
        fromId: a.id,
        toId: b.id,
        sharedDomains: uniqueShared,
        reason: `共享领域：${uniqueShared.join('、')}`,
      });
    }
  }
  return links;
}
