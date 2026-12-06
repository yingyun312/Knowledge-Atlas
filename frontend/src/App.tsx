import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Network, Sparkles } from 'lucide-react';
import type {
  DiscoverCard,
  Exploration,
  SimulatedFault,
  Star,
} from './types/atlas';
import {
  apiHealth,
  apiStartExploration,
  getApiMode,
  getSimulatedFault,
  setApiMode,
  setSimulatedFault,
  type ApiMode,
} from './lib/apiClient';
import { computeInitialLayout } from './lib/graphEngine';
import { buildRouteCardMarkdown, downloadMarkdownFile } from './lib/exportRoute';
import { sanitizeDisplayText } from './lib/textUtils';
import {
  clearAllStorage,
  clearDraftExploration,
  deleteExplorationAndStar,
  getDraftExploration,
  getExploration,
  getUiValue,
  listStars,
  saveDraftExploration,
  setUiValue,
} from './lib/storage';
import { DiscoverPage } from './pages/DiscoverPage';
import { ExplorePage } from './pages/ExplorePage';
import { UniversePage } from './pages/UniversePage';

type PageTab = 'discover' | 'explore' | 'universe';
const HEALTH_RETRY_DELAYS_MS = [1500, 4000, 8000, 15000, 20000, 20000];

export function App() {
  const [page, setPage] = useState<PageTab>('discover');
  const [stars, setStars] = useState<Star[]>([]);
  const [activeExploration, setActiveExploration] = useState<Exploration | null>(null);
  const [draftExploration, setDraftExploration] = useState<Exploration | null>(null);
  const [startingTopic, setStartingTopic] = useState(false);
  const [startError, setStartError] = useState<{ message: string; retry?: () => void } | null>(null);
  const latestExploration = useRef<Exploration | null>(null);
  const navigationIntent = useRef(0);

  const [mode, setModeState] = useState<ApiMode>(getApiMode());
  const [fault, setFaultState] = useState<SimulatedFault>(getSimulatedFault());
  const [discoverRefreshKey, setDiscoverRefreshKey] = useState(0);
  const [showDevBar, setShowDevBar] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === '1';
  });
  const [liveHealth, setLiveHealth] = useState<'checking' | 'retrying' | 'ok' | 'offline'>('checking');
  const [healthCheckKey, setHealthCheckKey] = useState(0);
  const refreshDiscoverOnRecovery = useRef(false);

  const starredExplorationIds = useMemo(
    () => new Set(stars.map((s) => s.explorationId)),
    [stars],
  );

  const replaceExploration = useCallback((next: Exploration | null) => {
    // Async responses and pointer events can arrive before React commits a render.
    latestExploration.current = next;
    setActiveExploration(next);
    if (next && next.status === 'in_progress') {
      setDraftExploration(next);
      void saveDraftExploration(next);
    }
  }, []);

  const getActiveExploration = useCallback(() => latestExploration.current, []);

  const updateActiveExploration = useCallback((next: Exploration) => {
    if (latestExploration.current?.id === next.id) replaceExploration(next);
  }, [replaceExploration]);

  const cancelTopicOpening = () => {
    const intent = ++navigationIntent.current;
    setStartingTopic(false);
    setStartError(null);
    return intent;
  };

  // Hydrate saved stars and any in-progress draft from IndexedDB on load
  useEffect(() => {
    void (async () => {
      const [loadedStars, loadedDraft] = await Promise.all([
        listStars(),
        getDraftExploration(),
      ]);
      setStars(loadedStars);
      if (loadedDraft) {
        setDraftExploration(loadedDraft);
      }
    })();
  }, []);

  useEffect(() => {
    if (mode !== 'live') return;
    const controller = new AbortController();
    let retryTimer: number | undefined;
    setLiveHealth('checking');

    async function check(attempt: number) {
      const res = await apiHealth(controller.signal);
      if (controller.signal.aborted) return;

      if (res.ok && res.data?.status === 'ok') {
        setLiveHealth('ok');
        if (refreshDiscoverOnRecovery.current) {
          refreshDiscoverOnRecovery.current = false;
          setDiscoverRefreshKey((key) => key + 1);
        }
        return;
      }

      refreshDiscoverOnRecovery.current = true;
      const delay = HEALTH_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || (!res.ok && !res.error.retryable)) {
        setLiveHealth('offline');
        return;
      }
      setLiveHealth('retrying');
      retryTimer = window.setTimeout(() => void check(attempt + 1), delay);
    }

    void check(0);
    return () => {
      controller.abort();
      window.clearTimeout(retryTimer);
    };
  }, [mode, healthCheckKey]);

  const navigateTo = async (next: PageTab) => {
    const intent = cancelTopicOpening();
    if (page === 'discover' && next !== 'discover') {
      await setUiValue('discoverScrollY', window.scrollY);
    }
    if (intent !== navigationIntent.current) return;
    setPage(next);
    if (next === 'discover') {
      const savedY = await getUiValue<number>('discoverScrollY', 0);
      requestAnimationFrame(() => {
        if (intent === navigationIntent.current) {
          window.scrollTo({ top: savedY, behavior: 'instant' });
        }
      });
    }
  };

  const launchExploration = async (
    topic: string,
    entry: 'card' | 'search' | 'weak_suggestion' | 'new_topic',
    card?: DiscoverCard,
  ) => {
    const intent = ++navigationIntent.current;
    setStartingTopic(true);
    setStartError(null);

    const res = await apiStartExploration({
      topic,
      entry,
      seedCardId: card?.id ?? null,
      seedSourceIds: card?.sourceIds ?? [],
    });

    if (intent !== navigationIntent.current) return;

    if (!res.ok) {
      setStartingTopic(false);
      setStartError({
        message: res.error.message,
        retry: res.error.retryable ? () => void launchExploration(topic, entry, card) : undefined,
      });
      return;
    }

    const now = new Date().toISOString();
    const graph = res.data.graph;
    const newExp: Exploration = {
      id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      version: 1,
      graph,
      nodePositions: computeInitialLayout(graph),
      activeNodeId: graph.rootId,
      visitedNodeIds: [graph.rootId],
      pathNodeIds: [graph.rootId],
      weakSuggestions: [],
      generation: res.data.meta.generation,
      status: 'in_progress',
      createdAt: now,
      updatedAt: now,
    };

    if (page === 'discover') {
      await setUiValue('discoverScrollY', window.scrollY);
    }
    if (intent !== navigationIntent.current) return;
    setStartingTopic(false);
    replaceExploration(newExp);
    setPage('explore');
  };

  const handleOpenSavedStar = async (explorationId: string) => {
    const intent = cancelTopicOpening();
    const restored = await getExploration(explorationId);
    if (!restored || intent !== navigationIntent.current) return;
    replaceExploration(restored);
    setPage('explore');
  };

  const handleStarSaved = async (updated: Exploration) => {
    const current = getActiveExploration();
    if (current?.id === updated.id) {
      updateActiveExploration({
        ...current,
        status: updated.status,
        updatedAt: updated.updatedAt,
        completion: updated.completion,
      });
    }
    if (draftExploration?.id === updated.id) {
      setDraftExploration(null);
      await clearDraftExploration();
    }
    const refreshed = await listStars();
    setStars(refreshed);
  };

  const handleDeleteStar = async (explorationId: string) => {
    await deleteExplorationAndStar(explorationId);
    if (getActiveExploration()?.id === explorationId) {
      replaceExploration(null);
    }
    if (draftExploration?.id === explorationId) {
      setDraftExploration(null);
      await clearDraftExploration();
    }
    const refreshed = await listStars();
    setStars(refreshed);
  };

  const handleResumeDraft = () => {
    if (!draftExploration) return;
    cancelTopicOpening();
    replaceExploration(draftExploration);
    setPage('explore');
  };

  const handleDiscardDraft = async () => {
    setDraftExploration(null);
    await clearDraftExploration();
  };

  const handleExportStar = async (explorationId: string) => {
    const exp = await getExploration(explorationId);
    if (!exp) return;
    const rootNode = exp.graph.nodes.find((n) => n.id === exp.graph.rootId);
    const baseName = sanitizeDisplayText(rootNode?.title || '知脉探索')
      .replace(/[\\/:*?"<>|]/g, '_')
      .slice(0, 32);
    downloadMarkdownFile(`知脉路线卡-${baseName}.md`, buildRouteCardMarkdown(exp));
  };

  const handleModeChange = (nextMode: ApiMode) => {
    cancelTopicOpening();
    refreshDiscoverOnRecovery.current = false;
    setApiMode(nextMode);
    setModeState(nextMode);
    setDiscoverRefreshKey((k) => k + 1);
    if (nextMode === 'live') {
      const isDebug =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('debug') === '1';
      setShowDevBar(isDebug);
    }
  };

  const handleFaultChange = (nextFault: SimulatedFault) => {
    setSimulatedFault(nextFault);
    setFaultState(nextFault);
  };

  const handleResetLocal = async () => {
    const intent = cancelTopicOpening();
    await clearAllStorage();
    setStars([]);
    setDraftExploration(null);
    if (intent === navigationIntent.current) {
      replaceExploration(null);
      setPage('discover');
    }
  };

  const startErrorNotice = startError && (
    <div className="search-error" role="alert">
      <span>{startError.message}</span>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        {startError.retry && (
          <button type="button" className="btn btn-sm" onClick={startError.retry}>
            重试
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setStartError(null)}
          aria-label="关闭错误提示"
        >
          关闭
        </button>
      </div>
    </div>
  );

  const showModeStrip = mode === 'mock' || showDevBar;
  const liveStatusLabel = {
    ok: 'Live · 已连接',
    offline: 'Live · 点击重试',
    retrying: 'Live · 正在重连',
    checking: 'Live · 检测中',
  }[liveHealth];
  const canRetryHealth = liveHealth === 'offline' || liveHealth === 'retrying';

  return (
    <div className={`app-shell${page === 'explore' && activeExploration ? ' app-shell--workbench' : ''}`}>
      {/* Transparent Data-Source & QA Strip (shown in mock mode or when toggled) */}
      {showModeStrip && (
        <div className="mode-strip">
          <div className="mode-strip-left">
            <span>
              数据接入模式：
              <strong style={{ color: mode === 'mock' ? '#FCD34D' : '#6EE7B7', marginLeft: 4 }}>
                {mode === 'mock' ? 'Mock 联调模式（非真实知乎 API）' : 'Live 真实后端 API 模式'}
              </strong>
            </span>
          </div>
          <div className="mode-strip-controls">
            <label htmlFor="apiModeSelect">接口模式</label>
            <select
              id="apiModeSelect"
              className="mode-select"
              value={mode}
              onChange={(e) => handleModeChange(e.target.value as ApiMode)}
            >
              <option value="mock">Mock 联调模式</option>
              <option value="live">Live 真实后端 (/api)</option>
            </select>

            {mode === 'mock' && (
              <>
                <label htmlFor="faultSelect">异常模拟</label>
                <select
                  id="faultSelect"
                  className="mode-select"
                  value={fault}
                  onChange={(e) => handleFaultChange(e.target.value as SimulatedFault)}
                >
                  <option value="none">正常返回</option>
                  <option value="no_new_knowledge">无新增知识</option>
                  <option value="empty_result">搜索空结果</option>
                  <option value="timeout">接口超时</option>
                  <option value="rate_limited">额度受限</option>
                  <option value="upstream_unavailable">上游不可用</option>
                </select>
              </>
            )}

            <button
              type="button"
              className="mode-select"
              onClick={() => void handleResetLocal()}
            >
              清空本地星空
            </button>
          </div>
        </div>
      )}

      {/* Global Top Navigation (Discover / Explore / My Universe) */}
      <header className="topnav">
        <button
          type="button"
          className="brand-btn"
          onClick={() => void navigateTo('discover')}
        >
          <span className="brand-mark">脉</span>
          <span>知脉 Knowledge Atlas</span>
        </button>

        <nav className="nav-tabs" aria-label="主导航">
          <button
            type="button"
            className={`nav-tab ${page === 'discover' ? 'active' : ''}`}
            onClick={() => void navigateTo('discover')}
          >
            <Compass size={15} /> 发现
          </button>
          <button
            type="button"
            className={`nav-tab ${page === 'explore' ? 'active' : ''}`}
            onClick={() => void navigateTo('explore')}
          >
            <Network size={15} /> 探索
          </button>
          <button
            type="button"
            className={`nav-tab ${page === 'universe' ? 'active' : ''}`}
            onClick={() => void navigateTo('universe')}
          >
            <Sparkles size={15} /> 我的星空
          </button>
        </nav>

        <div className="topnav-status">
          {mode === 'live' && (
            <button
              type="button"
              className={`live-status-pill ${liveHealth}`}
              onClick={() => {
                if (canRetryHealth) setHealthCheckKey((key) => key + 1);
                else setShowDevBar((v) => !v);
              }}
              title={canRetryHealth ? '点击重新检测后端连接' : '点击展开或收起调试模式切换栏'}
            >
              <span className="live-dot" aria-hidden="true" />
              <span aria-live="polite">{liveStatusLabel}</span>
            </button>
          )}
          <button
            type="button"
            className="star-counter-btn"
            onClick={() => void navigateTo('universe')}
          >
            ★ {stars.length} 颗星
          </button>
        </div>
      </header>

      {page === 'discover' && (
        <DiscoverPage
          startingTopic={startingTopic}
          startError={startErrorNotice}
          onClearStartError={() => setStartError(null)}
          onStartFromSearch={(topic) => void launchExploration(topic, 'search')}
          onStartFromCard={(card) => void launchExploration(card.topic, 'card', card)}
          refreshSignal={discoverRefreshKey}
          draftExploration={draftExploration}
          onResumeDraft={handleResumeDraft}
          onDiscardDraft={() => void handleDiscardDraft()}
        />
      )}

      {page === 'explore' && startErrorNotice && (
        <div className="wb-error-banner">{startErrorNotice}</div>
      )}
      {page === 'explore' && (
        <ExplorePage
          key={`${mode}:${activeExploration?.id ?? 'empty'}`}
          exploration={activeExploration}
          draftExploration={draftExploration}
          starredIds={starredExplorationIds}
          getActiveExploration={getActiveExploration}
          onUpdateExploration={updateActiveExploration}
          onBackToDiscover={() => void navigateTo('discover')}
          onStartNewTopic={(topic, entry) => void launchExploration(topic, entry)}
          onResumeDraft={handleResumeDraft}
          onDiscardDraft={() => void handleDiscardDraft()}
          onStarSaved={(updated) => void handleStarSaved(updated)}
          onGoUniverse={() => void navigateTo('universe')}
        />
      )}

      {page === 'universe' && (
        <UniversePage
          stars={stars}
          onOpenStar={(id) => void handleOpenSavedStar(id)}
          onExportStar={(id) => void handleExportStar(id)}
          onDeleteStar={(id) => void handleDeleteStar(id)}
          onGoDiscover={() => void navigateTo('discover')}
        />
      )}
    </div>
  );
}

export default App;
