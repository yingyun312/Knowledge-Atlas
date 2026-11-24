import { useEffect, useState } from 'react';
import { ArrowRight, ExternalLink, Loader2, RefreshCw, Search } from 'lucide-react';
import type { DiscoverCard, DiscoverResponseData } from '../types/atlas';
import { apiDiscover } from '../lib/apiClient';
import { DISCOVER_MODE_LABELS, SOURCE_ACCESS_LABELS } from '../lib/labels';

interface DiscoverPageProps {
  startingTopic: boolean;
  startError: string | null;
  onClearStartError: () => void;
  onStartFromSearch: (topic: string) => void;
  onStartFromCard: (card: DiscoverCard) => void;
  refreshSignal: number;
}

export function DiscoverPage({
  startingTopic,
  startError,
  onClearStartError,
  onStartFromSearch,
  onStartFromCard,
  refreshSignal,
}: DiscoverPageProps) {
  const [query, setQuery] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<DiscoverResponseData | null>(null);

  const fetchCards = async () => {
    setLoading(true);
    setLoadError(null);
    const res = await apiDiscover();
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.error.message);
      return;
    }
    setData(res.data);
  };

  useEffect(() => {
    void fetchCards();
  }, [refreshSignal]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setInputError('请输入你想探索的问题或关键词，不能提交空白内容。');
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
            placeholder="例如：AI 编程工具真的能显著提高开发效率吗？"
            aria-label="输入探索问题或关键词"
            disabled={startingTopic}
          />
          <button type="submit" className="btn btn-primary" disabled={startingTopic}>
            {startingTopic ? (
              <>
                <Loader2 size={15} /> 正在检索…
              </>
            ) : (
              <>
                <Search size={15} /> 开始探索
              </>
            )}
          </button>
        </form>

        {inputError && <div className="search-error">{inputError}</div>}
        {startError && (
          <div className="search-error">
            <span>{startError}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                if (query.trim()) onStartFromSearch(query.trim());
              }}
            >
              重试
            </button>
          </div>
        )}
      </section>

      <div className="discover-meta-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>内容来源模式：</span>
          {data?.isMock ? (
            <span className="badge badge-mock">开发示例 Mock（非实时知乎数据）</span>
          ) : data ? (
            <span className="badge badge-live">{DISCOVER_MODE_LABELS[data.mode]}</span>
          ) : null}
          {data?.notice && <span>{data.notice}</span>}
        </div>
        <button type="button" className="btn btn-sm" onClick={fetchCards} disabled={loading}>
          <RefreshCw size={12} /> 刷新卡片
        </button>
      </div>

      {loading && (
        <div className="detail-card" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Loader2 size={16} /> 正在加载轻漫游认知卡片…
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

      {!loading && !loadError && data && data.cards.length > 0 && (
        <section className="card-grid" aria-label="轻漫游认知卡片列表">
          {data.cards.map((card) => {
            const firstSrc = card.sources[0];
            return (
              <article key={card.id} className="discover-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="badge badge-domain">{card.category}</span>
                  {data.isMock && <span className="badge badge-mock">Mock 示例</span>}
                </div>

                <h3>{card.topic}</h3>
                <p className="discover-card-summary">{card.summary}</p>

                {card.boundary && (
                  <div className="discover-card-boundary">{card.boundary}</div>
                )}

                <div className="discover-card-footer">
                  <div style={{ flex: 1, minWidth: 160 }}>
                    {firstSrc ? (
                      <>
                        <a
                          className="source-link"
                          href={firstSrc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontSize: 12 }}
                        >
                          <span>{firstSrc.title}</span>
                          <ExternalLink size={12} style={{ flexShrink: 0 }} />
                        </a>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          {firstSrc.author ? firstSrc.author : '作者信息未提供'} ·{' '}
                          {SOURCE_ACCESS_LABELS[firstSrc.access]}
                        </div>
                      </>
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        暂无直接来源，进入探索后检索
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={startingTopic}
                    onClick={() => onStartFromCard(card)}
                  >
                    开始探索 <ArrowRight size={13} />
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
