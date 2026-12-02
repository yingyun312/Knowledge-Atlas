import { useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles, CheckCircle2, AlertCircle, Copy, Download } from 'lucide-react';
import type {
  Exploration,
  RecapExplorationResponseData,
  Star,
} from '../types/atlas';
import { buildRecapRequest, evaluateStarEligibility } from '../lib/graphEngine';
import { apiRecapExploration } from '../lib/apiClient';
import { saveExplorationAndStar } from '../lib/storage';
import { sanitizeDisplayText } from '../lib/textUtils';
import { buildRouteCardMarkdown, downloadMarkdownFile } from '../lib/exportRoute';

interface RecapModalProps {
  exploration: Exploration;
  alreadyStarred: boolean;
  onClose: () => void;
  onSaved: (updatedExploration: Exploration, star: Star, isUpdate: boolean) => void;
  onGoUniverse: () => void;
}

export function RecapModal({
  exploration,
  alreadyStarred,
  onClose,
  onSaved,
  onGoUniverse,
}: RecapModalProps) {
  const eligibility = evaluateStarEligibility(exploration);
  const rootNode = exploration.graph.nodes.find((n) => n.id === exploration.graph.rootId);

  const [loading, setLoading] = useState(false);
  const [recap, setRecap] = useState<RecapExplorationResponseData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedResult, setSavedResult] = useState<{ isUpdate: boolean; exploration: Exploration } | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const initialRecapRequested = useRef(false);

  const loadRecap = async () => {
    setLoading(true);
    setErrorMsg(null);
    const req = buildRecapRequest(exploration);
    const res = await apiRecapExploration(req);
    setLoading(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    setRecap(res.data);
  };

  useEffect(() => {
    if (eligibility.eligible && !initialRecapRequested.current) {
      initialRecapRequested.current = true;
      void loadRecap();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const handleConfirmSave = async () => {
    if (!recap) return;
    setSaving(true);
    setSaveError(null);

    const savedAt = new Date().toISOString();
    const updated: Exploration = {
      ...exploration,
      status: 'completed',
      updatedAt: savedAt,
      completion: {
        summary: recap.summary,
        keyTakeaways: recap.keyTakeaways,
        openQuestions: recap.openQuestions,
        sourceIds: recap.sourceIds,
        evidenceNotice: recap.evidenceNotice,
        savedAt,
      },
    };

    try {
      const { star, isUpdate } = await saveExplorationAndStar(updated);
      setSaving(false);
      setSavedResult({ isUpdate, exploration: updated });
      onSaved(updated, star, isUpdate);
    } catch (err) {
      setSaving(false);
      setSaveError(
        err instanceof Error
          ? `本地保存失败：${err.message}（当前图谱仍完整保留在页面中，未触发点星）`
          : '本地保存失败，当前图谱仍完整保留在页面中。',
      );
    }
  };

  const handleCopySummary = async () => {
    if (!recap?.summary || !navigator.clipboard?.writeText) {
      setCopyStatus('failed');
      setTimeout(() => setCopyStatus('idle'), 2000);
      return;
    }
    try {
      await navigator.clipboard.writeText(sanitizeDisplayText(recap.summary));
      setCopyStatus('copied');
      setTimeout(() => setCopyStatus('idle'), 1800);
    } catch {
      setCopyStatus('failed');
      setTimeout(() => setCopyStatus('idle'), 2000);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recapModalTitle"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        {!eligibility.eligible ? (
          <>
            <h2 id="recapModalTitle" style={{ margin: '0 0 8px', fontSize: 18 }}>
              尚未满足点亮星星的最小条件
            </h2>
            <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--text-secondary)' }}>
              知脉的一颗星只记录真实完成并有收获的主题探索，不以机械点击发星：
            </p>
            <ul style={{ margin: '0 0 16px', paddingLeft: 20, fontSize: 14 }}>
              <li>
                {eligibility.nonRootVisitedCount >= 1 ? '✅' : '⬜'} 至少打开并阅读 1 个非根知识节点（当前：
                {eligibility.nonRootVisitedCount}）
              </li>
              <li>
                {eligibility.meaningfulEdgeCount >= 1 ? '✅' : '⬜'} 至少形成 1 条带有原题价值与增量说明的探索关系（当前：
                {eligibility.meaningfulEdgeCount}）
              </li>
            </ul>
            {exploration.generation === 'sources' && eligibility.meaningfulEdgeCount === 0 && (
              <div className="blindspot-card" style={{ marginBottom: 16 }}>
                提示：当前为搜索资料回退图，初始资料边未计入新增认知；请先对任一节点执行一次有效扩展或重新生成方向后再点亮星星。
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                继续探索
              </button>
            </div>
          </>
        ) : savedResult ? (
          <div style={{ textAlign: 'center', padding: '16px 8px' }}>
            <div className="star-burst-icon">★</div>
            <h2 id="recapModalTitle" style={{ margin: '10px 0 8px', fontSize: 20 }}>
              {savedResult.isUpdate ? '已更新该颗星的探索记录' : '已点亮一颗新的知识星星'}
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--text-secondary)' }}>
              「{sanitizeDisplayText(rootNode?.title)}」已保存到当前浏览器（刷新页面后仍可从我的星空完整恢复图谱与路径）。
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const titleSlug = sanitizeDisplayText(rootNode?.title || '知脉探索')
                    .replace(/[\\/:*?"<>|]/g, '_')
                    .slice(0, 32);
                  downloadMarkdownFile(
                    `知脉路线卡-${titleSlug}.md`,
                    buildRouteCardMarkdown(savedResult.exploration),
                  );
                }}
              >
                <Download size={14} /> 导出路线卡 (.md)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleCopySummary()}
              >
                <Copy size={14} />{' '}
                {copyStatus === 'copied'
                  ? '已复制总结'
                  : copyStatus === 'failed'
                    ? '复制失败'
                    : '复制总结'}
              </button>
              <button type="button" className="btn" onClick={onClose}>
                留在工作台继续探索
              </button>
              <button type="button" className="btn btn-primary" onClick={onGoUniverse}>
                <Sparkles size={14} /> 前往我的星空
              </button>
            </div>
          </div>
        ) : (
          <>
            <h2 id="recapModalTitle" style={{ margin: '0 0 8px', fontSize: 18 }}>
              探索回归总结（仅基于已访问节点）
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
              原始主题：{sanitizeDisplayText(rootNode?.title)} · 已阅读 {exploration.visitedNodeIds.length} 个节点
            </div>

            {loading && (
              <div className="detail-card" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Loader2 size={16} className="spin" /> 正在依据你实际阅读的节点生成回归总结…
              </div>
            )}

            {errorMsg && (
              <div className="search-error" style={{ marginBottom: 12 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <AlertCircle size={15} /> {errorMsg}
                </span>
                <button type="button" className="btn btn-sm" onClick={loadRecap}>
                  重试
                </button>
              </div>
            )}

            {recap && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="detail-card">
                  <strong>回归原题的新增理解</strong>
                  <p style={{ margin: '6px 0 0', lineHeight: 1.6 }}>{sanitizeDisplayText(recap.summary)}</p>
                </div>

                {recap.keyTakeaways.length > 0 && (
                  <div>
                    <div className="section-label">关键收获</div>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                      {recap.keyTakeaways.map((t, i) => (
                        <li key={i} style={{ marginBottom: 4 }}>
                          {sanitizeDisplayText(t)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {recap.openQuestions.length > 0 && (
                  <div className="blindspot-card">
                    <strong>仍待核实的开放问题</strong>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13 }}>
                      {recap.openQuestions.map((q, i) => (
                        <li key={i}>{sanitizeDisplayText(q)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {recap.evidenceNotice && (
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    <strong>证据范围说明：</strong>
                    {sanitizeDisplayText(recap.evidenceNotice)}
                  </div>
                )}

                {alreadyStarred && (
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--accent-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <CheckCircle2 size={14} /> 本次探索已点亮过星星，重复保存将更新原记录且星数保持不变。
                  </div>
                )}

                {saveError && <div className="search-error" role="alert">{saveError}</div>}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button type="button" className="btn" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!recap || saving || loading}
                onClick={handleConfirmSave}
              >
                {saving
                  ? '保存中…'
                  : alreadyStarred
                    ? '更新保存记录'
                    : '确认保存并点亮一颗星 ★'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
