import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  History,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { DiscoverCard, DiscoverResponseData, Exploration } from '../types/atlas';
import { apiDiscover } from '../lib/apiClient';
import { DISCOVER_MODE_LABELS, SOURCE_ACCESS_LABELS } from '../lib/labels';
import { getSafeExternalUrl, sanitizeDisplayText } from '../lib/textUtils';

const MAX_TOPIC_LENGTH = 200;

interface DiscoverPageProps {
  startingTopic: boolean;
  startError: React.ReactNode;
  onClearStartError: () => void;
  onStartFromSearch: (topic: string) => void;
  onStartFromCard: (card: DiscoverCard) => void;
  refreshSignal: number;
  draftExploration?: Exploration | null;
  onResumeDraft?: () => void;
  onDiscardDraft?: () => void;
}

export function DiscoverPage({
  startingTopic,
  startError,
  onClearStartError,
  onStartFromSearch,
  onStartFromCard,
  refreshSignal,
  draftExploration,
  onResumeDraft,
  onDiscardDraft,
}: DiscoverPageProps) {
  const [query, setQuery] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<DiscoverResponseData | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('全部');
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const cardsRequest = useRef<AbortController | null>(null);

  const fetchCards = useCallback(async () => {
    cardsRequest.current?.abort();
    const controller = new AbortController();
    cardsRequest.current = controller;
    setLoading(true);
    setLoadError(null);
    const res = await apiDiscover(undefined, controller.signal);
    if (controller.signal.aborted) return;
    cardsRequest.current = null;
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.error.message);
      return;
    }
    setData(res.data);
  }, []);

  useEffect(() => {
    void fetchCards();
    return () => cardsRequest.current?.abort();
  }, [fetchCards, refreshSignal]);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const card of data?.cards ?? []) {
      const cat = sanitizeDisplayText(card.category).trim();
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        list.push(cat);
      }
    }
    return list;
  }, [data]);

  const effectiveCategory =
    selectedCategory === '全部' || categories.includes(selectedCategory)
      ? selectedCategory
      : '全部';

  const visibleCards = useMemo(() => {
    const cards = data?.cards ?? [];
    if (effectiveCategory === '全部') return cards;
    return cards.filter(
      (card) => sanitizeDisplayText(card.category).trim() === effectiveCategory,
    );
  }, [data, effectiveCategory]);

  const draftRootTitle = useMemo(() => {
    if (!draftExploration) return '';
    const rootNode = draftExploration.graph.nodes.find(
      (n) => n.id === draftExploration.graph.rootId,
    );
    return sanitizeDisplayText(rootNode?.title || '未命名探索');
  }, [draftExploration]);

  const toggleQuickPreview = (cardId: string) => {
    setExpandedCardIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setInputError('请输入你想探索的问题或关键词，不能提交空白内容。');
      return;
    }
    if (Array.from(trimmed).length > MAX_TOPIC_LENGTH) {
      setInputError(`探索主题最多 ${MAX_TOPIC_LENGTH} 个字符。`);
      return;
    }
    setInputError(null);
    onClearStartError();
    onStartFromSearch(trimmed);
  };

  return (
    <main className="discover-container">
      <section className="discover-hero">
        <h1>从一次好奇，走向更完整的理解</h1>
        <p>
          浏览来自知乎真实讨论的认知卡片，或直接输入一个复杂问题，进入可解释、可溯源的动态知识网络。
        </p>

        <form className="search-form" onSubmit={handleSubmit}>
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (inputError) setInputError(null);
              if (startError) onClearStartError();
            }}
            placeholder="例如：AI 编程能否显著提效？"
            aria-label="输入探索问题或关键词"
            disabled={startingTopic}
          />
          <button type="submit" className="btn btn-primary" disabled={startingTopic}>
            {startingTopic ? (
              <>
                <Loader2 size={15} className="spin" /> 正在检索…
              </>
            ) : (
              <>
                <Search size={15} /> 开始探索
              </>
            )}
          </button>
        </form>

        {inputError && <div className="search-error">{inputError}</div>}
        {startError}
      </section>

      {draftExploration && onResumeDraft && (
        <section className="discover-draft-bar" aria-label="本地未完成探索草稿">
          <div className="discover-draft-info">
            <span className="badge badge-limited">
              <History size={11} /> 本地草稿 · 未点亮星星
            </span>
            <div className="discover-draft-title">
              上次正在探索：{draftRootTitle}
            </div>
            <div className="discover-draft-meta">
              已阅读 {draftExploration.visitedNodeIds.length}/{draftExploration.graph.nodes.length} 个节点
            </div>
          </div>
          <div className="discover-draft-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onResumeDraft}
            >
              继续未完成的探索
            </button>
            {onDiscardDraft && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onDiscardDraft}
              >
                丢弃草稿
              </button>
            )}
          </div>
        </section>
      )}

      <div className="discover-meta-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>内容来源模式：</span>
          {data?.isMock ? (
            <span className="badge badge-mock">开发示例 Mock（非实时知乎数据）</span>
          ) : data ? (
            <span className="badge badge-live">{DISCOVER_MODE_LABELS[data.mode]}</span>
          ) : null}
          {data?.notice && <span>{sanitizeDisplayText(data.notice)}</span>}
        </div>
        <button type="button" className="btn btn-sm" onClick={fetchCards} disabled={loading}>
          <RefreshCw size={12} /> 刷新卡片
        </button>
      </div>

      {!loading && !loadError && categories.length >= 2 && (
        <div className="discover-filter-row" role="group" aria-label="按主题领域筛选认知卡片">
          <button
            type="button"
            className={`discover-filter-chip ${effectiveCategory === '全部' ? 'active' : ''}`}
            aria-pressed={effectiveCategory === '全部'}
            onClick={() => setSelectedCategory('全部')}
          >
            全部（{data?.cards.length ?? 0}）
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`discover-filter-chip ${effectiveCategory === cat ? 'active' : ''}`}
              aria-pressed={effectiveCategory === cat}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="detail-card" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Loader2 size={16} className="spin" /> 正在加载轻漫游认知卡片…
        </div>
      )}

      {!loading && loadError && (
        <div className="search-error">
          <span>{loadError}</span>
          <button type="button" className="btn btn-sm" onClick={fetchCards}>
            重试加载
          </button>
        </div>
      )}

      {!loading && !loadError && data && data.cards.length === 0 && (
        <div className="detail-card">
          暂未获取到可展示的漫游卡片，你可以直接在上方搜索框输入任意问题开始探索。
        </div>
      )}

      {!loading && !loadError && data && visibleCards.length > 0 && (
        <section className="card-grid" aria-label="轻漫游认知卡片列表">
          {visibleCards.map((card) => {
            const firstSrc = card.sources[0];
            const cleanCategory = sanitizeDisplayText(card.category);
            const cleanBoundary = card.boundary ? sanitizeDisplayText(card.boundary) : '';
            const cleanDirection = card.suggestedDirection
              ? sanitizeDisplayText(card.suggestedDirection)
              : '';
            const cleanFirstSnippet = firstSrc?.snippet
              ? sanitizeDisplayText(firstSrc.snippet)
              : '';
            const extraSources = card.sources.slice(1);
            const hasQuickPreview =
              Boolean(cleanDirection) || Boolean(cleanFirstSnippet) || extraSources.length > 0;
            const isExpanded = Boolean(expandedCardIds[card.id]);

            return (
              <article key={card.id} className="discover-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="badge badge-domain">{cleanCategory}</span>
                  {data.isMock && <span className="badge badge-mock">Mock 示例</span>}
                </div>

                <h3>{sanitizeDisplayText(card.topic)}</h3>
                <p className="discover-card-summary">{sanitizeDisplayText(card.summary)}</p>

                {cleanBoundary && (
                  <div className="discover-card-boundary">{cleanBoundary}</div>
                )}

                {hasQuickPreview && isExpanded && (
                  <div className="discover-quick-preview" aria-label="快速拆解预览">
                    {cleanDirection && (
                      <div className="discover-quick-block">
                        <span className="discover-quick-label">建议切入方向</span>
                        <div>{cleanDirection}</div>
                      </div>
                    )}
                    {cleanFirstSnippet && (
                      <div className="discover-quick-block">
                        <span className="discover-quick-label">来源摘要摘录</span>
                        <div>{cleanFirstSnippet}</div>
                      </div>
                    )}
                    {extraSources.length > 0 && (
                      <div className="discover-quick-block">
                        <span className="discover-quick-label">补充参考来源</span>
                        <ul className="discover-quick-sources">
                          {extraSources.map((src) => {
                            const safeExtraUrl = getSafeExternalUrl(src.url);
                            const cleanExtraTitle = sanitizeDisplayText(src.title);
                            return (
                              <li key={src.id}>
                                {safeExtraUrl ? (
                                  <a
                                    className="source-link"
                                    href={safeExtraUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{ fontSize: 12 }}
                                  >
                                    <span>{cleanExtraTitle}</span>
                                    <ExternalLink size={11} style={{ flexShrink: 0 }} />
                                  </a>
                                ) : (
                                  <span style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 500 }}>
                                    {cleanExtraTitle}（链接格式不可用）
                                  </span>
                                )}
                                <div className="discover-quick-source-meta">
                                  {src.author ? sanitizeDisplayText(src.author) : '作者信息未提供'} ·{' '}
                                  {SOURCE_ACCESS_LABELS[src.access]}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                <div className="discover-card-footer">
                  <div style={{ flex: 1, minWidth: 160 }}>
                    {firstSrc ? (
                      <>
                        {(() => {
                          const safeFirstUrl = getSafeExternalUrl(firstSrc.url);
                          const cleanFirstTitle = sanitizeDisplayText(firstSrc.title);
                          return safeFirstUrl ? (
                            <a
                              className="source-link"
                              href={safeFirstUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ fontSize: 12 }}
                            >
                              <span>{cleanFirstTitle}</span>
                              <ExternalLink size={12} style={{ flexShrink: 0 }} />
                            </a>
                          ) : (
                            <span style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 500 }}>
                              {cleanFirstTitle}（链接格式不可用）
                            </span>
                          );
                        })()}
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          {firstSrc.author ? sanitizeDisplayText(firstSrc.author) : '作者信息未提供'} ·{' '}
                          {SOURCE_ACCESS_LABELS[firstSrc.access]}
                        </div>
                      </>
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        暂无直接来源，进入探索后检索
                      </span>
                    )}
                  </div>

                  <div className="discover-card-actions">
                    {hasQuickPreview && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-expanded={isExpanded}
                        onClick={() => toggleQuickPreview(card.id)}
                      >
                        {isExpanded ? (
                          <>
                            收起拆解 <ChevronUp size={13} />
                          </>
                        ) : (
                          <>
                            快速拆解 <ChevronDown size={13} />
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={startingTopic}
                      onClick={() => onStartFromCard(card)}
                    >
                      开始探索 <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
