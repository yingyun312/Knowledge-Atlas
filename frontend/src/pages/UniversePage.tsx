import { useMemo, useState } from 'react';
import { ArrowRight, Compass, Download, Search, Sparkles, Trash2 } from 'lucide-react';
import type { Star } from '../types/atlas';
import { sanitizeDisplayText } from '../lib/textUtils';
import { computeStarLinks } from '../lib/starConstellation';

interface UniversePageProps {
  stars: Star[];
  onOpenStar: (explorationId: string) => void;
  onExportStar?: (explorationId: string) => void;
  onDeleteStar?: (explorationId: string) => void;
  onGoDiscover: () => void;
}

function deterministicCoord(id: string, index: number): { cx: number; cy: number } {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 33 + id.charCodeAt(i)) % 9973;
  }
  const cx = 95 + ((hash * 41 + index * 155) % 710);
  const cy = 58 + ((hash * 29 + index * 67) % 190);
  return { cx, cy };
}

export function UniversePage({
  stars,
  onOpenStar,
  onExportStar,
  onDeleteStar,
  onGoDiscover,
}: UniversePageProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<string>('全部');

  const totalSources = stars.reduce((sum, s) => sum + (s.sourceCount || 0), 0);

  const uniqueDomains = useMemo(() => {
    const set = new Set<string>();
    stars.forEach((s) => s.domains.forEach((d) => set.add(d)));
    return Array.from(set);
  }, [stars]);

  const effectiveDomain =
    selectedDomain === '全部' || uniqueDomains.includes(selectedDomain) ? selectedDomain : '全部';

  const filteredStars = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stars.filter((star) => {
      if (effectiveDomain !== '全部' && !star.domains.includes(effectiveDomain)) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        sanitizeDisplayText(star.title),
        sanitizeDisplayText(star.summary),
        ...star.domains,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [stars, searchTerm, effectiveDomain]);

  const matchingStarIds = useMemo(
    () => new Set(filteredStars.map((s) => s.id)),
    [filteredStars],
  );

  const hoveredStar = useMemo(
    () => stars.find((s) => s.id === hoveredId) ?? null,
    [stars, hoveredId],
  );

  const starCoordMap = useMemo(() => {
    const map = new Map<string, { cx: number; cy: number; star: Star }>();
    stars.forEach((star, index) => {
      const coord = deterministicCoord(star.explorationId, index);
      map.set(star.id, { ...coord, star });
    });
    return map;
  }, [stars]);

  const constellationLinks = useMemo(() => computeStarLinks(stars), [stars]);

  const hoveredLink = useMemo(
    () => constellationLinks.find((l) => l.id === hoveredLinkId) ?? null,
    [constellationLinks, hoveredLinkId],
  );

  const hasActiveFilter = Boolean(searchTerm.trim()) || effectiveDomain !== '全部';

  const handleConfirmDelete = (star: Star) => {
    if (!onDeleteStar) return;
    const cleanTitle = sanitizeDisplayText(star.title);
    if (window.confirm(`确定从我的星空中移除「${cleanTitle}」吗？该操作将清除该主题的本地保存记录。`)) {
      onDeleteStar(star.explorationId);
    }
  };

  return (
    <main className="universe-page">
      <div className="universe-inner">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <h1 style={{ margin: '0 0 6px', fontSize: 26 }}>我的知识星空</h1>
            <p style={{ margin: 0, color: 'var(--sky-text-secondary)', fontSize: 14 }}>
              一颗星代表一次完成并由你确认保存的主题探索（保存在当前浏览器本地，点击即可恢复完整图谱）。
            </p>
          </div>
          <div style={{ fontSize: 13, color: 'var(--star-gold)', fontWeight: 600 }}>
            已点亮 {stars.length} 颗星 · 累计保存 {totalSources} 条来源
          </div>
        </div>

        <section className="sky-stage" aria-label="个人知识星空 2D 画布">
          {stars.length === 0 ? (
            <div
              style={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: 24,
              }}
            >
              <Sparkles size={32} color="#F5C451" style={{ opacity: 0.65, marginBottom: 10 }} />
              <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 6 }}>
                开启第一次探索，点亮你的第一颗星
              </div>
              <div
                style={{
                  fontSize: 13,
                  color: 'var(--sky-text-secondary)',
                  maxWidth: 420,
                  marginBottom: 16,
                }}
              >
                知脉不会在这里展示虚假历史。当你围绕一个问题读完有效节点、回到原题并确认保存总结后，星星会真实出现在这片星空里。
              </div>
              <button type="button" className="btn btn-primary" onClick={onGoDiscover}>
                <Compass size={15} /> 开启第一次探索
              </button>
            </div>
          ) : (
            <>
              <svg viewBox="0 0 900 300" width="100%" height="100%">
                {/* Subtle ambient background dots */}
                {[
                  [70, 40], [210, 250], [340, 38], [520, 265], [760, 48], [840, 210], [450, 150],
                ].map(([x, y], i) => (
                  <circle key={i} cx={x} cy={y} r={1.4} fill="rgba(255,255,255,0.28)" />
                ))}

                {/* Explainable constellation links between stars sharing real non-generic domains */}
                {constellationLinks.map((link) => {
                  const fromEntry = starCoordMap.get(link.fromId);
                  const toEntry = starCoordMap.get(link.toId);
                  if (!fromEntry || !toEntry) return null;
                  const endpointsVisible =
                    matchingStarIds.has(link.fromId) && matchingStarIds.has(link.toId);
                  const isActive =
                    hoveredLinkId === link.id ||
                    hoveredId === link.fromId ||
                    hoveredId === link.toId;

                  return (
                    <g
                      key={link.id}
                      style={{
                        opacity: endpointsVisible ? 1 : 0.14,
                        transition: 'opacity 0.15s ease',
                      }}
                    >
                      <line
                        x1={fromEntry.cx}
                        y1={fromEntry.cy}
                        x2={toEntry.cx}
                        y2={toEntry.cy}
                        stroke={isActive ? 'rgba(245, 196, 81, 0.72)' : 'rgba(169, 178, 199, 0.34)'}
                        strokeWidth={isActive ? 2 : 1.2}
                        strokeDasharray="4 4"
                      />
                      <line
                        x1={fromEntry.cx}
                        y1={fromEntry.cy}
                        x2={toEntry.cx}
                        y2={toEntry.cy}
                        stroke="transparent"
                        strokeWidth={14}
                        style={{ cursor: 'help' }}
                        tabIndex={endpointsVisible ? 0 : -1}
                        aria-label={`星群关联：${link.reason}`}
                        onMouseEnter={() => setHoveredLinkId(link.id)}
                        onMouseLeave={() => setHoveredLinkId(null)}
                        onFocus={() => setHoveredLinkId(link.id)}
                        onBlur={() => setHoveredLinkId(null)}
                      />
                    </g>
                  );
                })}

                {stars.map((star) => {
                  const entry = starCoordMap.get(star.id);
                  if (!entry) return null;
                  const { cx, cy } = entry;
                  const isMatch = matchingStarIds.has(star.id);
                  const isHover = hoveredId === star.id;
                  const cleanTitle = sanitizeDisplayText(star.title);
                  const shortTitle =
                    cleanTitle.length > 14 ? `${cleanTitle.slice(0, 14)}…` : cleanTitle;

                  return (
                    <g
                      key={star.id}
                      role="button"
                      tabIndex={isMatch ? 0 : -1}
                      aria-label={`恢复探索：${cleanTitle}`}
                      style={{
                        cursor: isMatch ? 'pointer' : 'default',
                        opacity: isMatch ? 1 : 0.22,
                        transition: 'opacity 0.15s ease',
                      }}
                      onMouseEnter={() => setHoveredId(star.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onFocus={() => setHoveredId(star.id)}
                      onBlur={() => setHoveredId(null)}
                      onClick={() => {
                        if (isMatch) onOpenStar(star.explorationId);
                      }}
                      onKeyDown={(e) => {
                        if (isMatch && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          onOpenStar(star.explorationId);
                        }
                      }}
                    >
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isHover ? 24 : 16}
                        fill="rgba(245, 196, 81, 0.22)"
                      />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isHover ? 7.5 : 5.5}
                        fill="#F5C451"
                      />
                      <text
                        x={cx}
                        y={cy + 28}
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight={isHover ? '700' : '500'}
                        fill="#F3F5FA"
                      >
                        {shortTitle}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {hoveredStar ? (
                <div className="sky-hover-bar" role="status">
                  <span style={{ color: 'var(--star-gold)', fontWeight: 600 }}>
                    ★ {sanitizeDisplayText(hoveredStar.title)}
                  </span>
                  <span style={{ color: 'var(--sky-text-secondary)' }}>
                    {hoveredStar.domains.join(' · ')} · {hoveredStar.nodeCount} 节点 ·{' '}
                    {hoveredStar.sourceCount} 来源
                  </span>
                </div>
              ) : hoveredLink ? (
                <div className="sky-hover-bar" role="status">
                  <span style={{ color: 'var(--star-gold)', fontWeight: 600 }}>
                    星群关联 · {hoveredLink.reason}
                  </span>
                  <span style={{ color: 'var(--sky-text-secondary)' }}>
                    {sanitizeDisplayText(starCoordMap.get(hoveredLink.fromId)?.star.title)} ↔{' '}
                    {sanitizeDisplayText(starCoordMap.get(hoveredLink.toId)?.star.title)}
                  </span>
                </div>
              ) : null}
            </>
          )}
        </section>

        {stars.length > 0 && (
          <section aria-label="已保存探索历史列表">
            <div className="universe-filter-bar">
              <div className="universe-search-box">
                <Search size={14} color="var(--sky-text-secondary)" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="搜索已保存的主题、摘要或领域…"
                  aria-label="搜索已保存的星空记录"
                />
              </div>

              <div className="universe-domain-pills" role="group" aria-label="按领域筛选">
                {['全部', ...uniqueDomains].map((domain) => (
                  <button
                    key={domain}
                    type="button"
                    className={`universe-pill ${effectiveDomain === domain ? 'active' : ''}`}
                    onClick={() => setSelectedDomain(domain)}
                  >
                    {domain}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="section-label"
              style={{ color: 'var(--sky-text-secondary)', marginBottom: 12 }}
            >
              已保存的探索记录（{filteredStars.length}/{stars.length}）
            </div>

            {filteredStars.length === 0 ? (
              <div className="star-history-card" style={{ alignItems: 'flex-start' }}>
                <div style={{ fontSize: 14 }}>没有匹配的星星记录。</div>
                {hasActiveFilter && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setSearchTerm('');
                      setSelectedDomain('全部');
                    }}
                  >
                    清除筛选查看全部
                  </button>
                )}
              </div>
            ) : (
              <div className="history-grid">
                {filteredStars.map((star) => {
                  const cleanTitle = sanitizeDisplayText(star.title);
                  const cleanSummary = sanitizeDisplayText(star.summary);
                  return (
                    <article key={star.id} className="star-history-card">
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 10,
                        }}
                      >
                        <strong style={{ fontSize: 16, lineHeight: 1.4 }}>★ {cleanTitle}</strong>
                        <span
                          style={{
                            fontSize: 11,
                            color: 'var(--sky-text-secondary)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {new Date(star.savedAt).toLocaleString('zh-CN')}
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {star.domains.map((d) => (
                          <span
                            key={d}
                            className="badge"
                            style={{ background: 'rgba(255,255,255,0.1)', color: '#E2E8F0' }}
                          >
                            {d}
                          </span>
                        ))}
                        <span
                          className="badge"
                          style={{ background: 'rgba(245,196,81,0.15)', color: '#FCD34D' }}
                        >
                          {star.nodeCount} 节点 · {star.sourceCount} 来源
                        </span>
                      </div>

                      {cleanSummary && (
                        <p
                          style={{
                            margin: 0,
                            fontSize: 13,
                            color: 'var(--sky-text-secondary)',
                            lineHeight: 1.6,
                          }}
                        >
                          {cleanSummary}
                        </p>
                      )}

                      <div
                        style={{
                          marginTop: 'auto',
                          paddingTop: 8,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => onOpenStar(star.explorationId)}
                        >
                          重新打开图谱继续探索 <ArrowRight size={13} />
                        </button>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {onExportStar && (
                            <button
                              type="button"
                              className="universe-action-btn"
                              onClick={() => onExportStar(star.explorationId)}
                              aria-label={`导出路线卡：${cleanTitle}`}
                            >
                              <Download size={13} /> 导出 .md
                            </button>
                          )}
                          {onDeleteStar && (
                            <button
                              type="button"
                              className="universe-delete-btn"
                              onClick={() => handleConfirmDelete(star)}
                              aria-label={`移除探索：${cleanTitle}`}
                            >
                              <Trash2 size={13} /> 移除
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
