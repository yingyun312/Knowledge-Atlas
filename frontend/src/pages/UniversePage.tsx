import { useState } from 'react';
import { ArrowRight, Compass, Sparkles } from 'lucide-react';
import type { Star } from '../types/atlas';

interface UniversePageProps {
  stars: Star[];
  onOpenStar: (explorationId: string) => void;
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

export function UniversePage({ stars, onOpenStar, onGoDiscover }: UniversePageProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const totalSources = stars.reduce((sum, s) => sum + (s.sourceCount || 0), 0);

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
            <svg viewBox="0 0 900 300" width="100%" height="100%">
              {/* Subtle ambient background dots */}
              {[
                [70, 40], [210, 250], [340, 38], [520, 265], [760, 48], [840, 210], [450, 150],
              ].map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={1.4} fill="rgba(255,255,255,0.28)" />
              ))}

              {stars.map((star, index) => {
                const { cx, cy } = deterministicCoord(star.explorationId, index);
                const isHover = hoveredId === star.id;
                const shortTitle =
                  star.title.length > 14 ? `${star.title.slice(0, 14)}…` : star.title;

                return (
                  <g
                    key={star.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`恢复探索：${star.title}`}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setHoveredId(star.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onFocus={() => setHoveredId(star.id)}
                    onBlur={() => setHoveredId(null)}
                    onClick={() => onOpenStar(star.explorationId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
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
          )}
        </section>

        {stars.length > 0 && (
          <section aria-label="已保存探索历史列表">
            <div
              className="section-label"
              style={{ color: 'var(--sky-text-secondary)', marginBottom: 12 }}
            >
              已保存的探索记录（按最近保存排序）
            </div>
            <div className="history-grid">
              {stars.map((star) => (
                <article key={star.id} className="star-history-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 10,
                    }}
                  >
                    <strong style={{ fontSize: 16, lineHeight: 1.4 }}>★ {star.title}</strong>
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

                  {star.summary && (
                    <p
                      style={{
                        margin: 0,
                        fontSize: 13,
                        color: 'var(--sky-text-secondary)',
                        lineHeight: 1.6,
                      }}
                    >
                      {star.summary}
                    </p>
                  )}

                  <div style={{ marginTop: 'auto', paddingTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onOpenStar(star.explorationId)}
                    >
                      重新打开图谱继续探索 <ArrowRight size={13} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
