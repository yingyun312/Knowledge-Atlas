import { useEffect, useRef, useState } from 'react';
import { Compass, X } from 'lucide-react';

const MAX_TOPIC_LENGTH = 200;

const QUICK_TOPICS = [
  '为什么很多城市地铁运营亏损却仍然大力修建？',
  '计算机本科毕业应该直接工作还是读研？',
  '远程办公会削弱职场新人的长期成长吗？',
];

interface NewTopicModalProps {
  onClose: () => void;
  onConfirm: (topic: string) => void;
}

export function NewTopicModal({ onClose, onConfirm }: NewTopicModalProps) {
  const [topic, setTopic] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = topic.trim();
    if (!trimmed) {
      setError('请输入探索主题。');
      return;
    }
    if (Array.from(trimmed).length > MAX_TOPIC_LENGTH) {
      setError(`探索主题最多 ${MAX_TOPIC_LENGTH} 个字符。`);
      return;
    }
    onConfirm(trimmed);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="newTopicModalTitle"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
          }}
        >
          <h2 id="newTopicModalTitle" style={{ margin: 0, fontSize: 18 }}>
            开启独立新主题探索
          </h2>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            aria-label="关闭弹窗"
          >
            <X size={14} />
          </button>
        </div>

        <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-secondary)' }}>
          想保留当前探索时，请先保存到星空，再开始新主题。
        </p>

        <form onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            type="text"
            value={topic}
            onChange={(e) => {
              setTopic(e.target.value);
              if (error) setError(null);
            }}
            placeholder="输入想探究的问题或跨学科主题…"
            aria-label="新主题名称"
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: 8,
              border: '1px solid var(--border-strong)',
              fontSize: 14,
              outline: 'none',
            }}
          />

          {error && (
            <div role="alert" style={{ color: '#B91C1C', fontSize: 12, marginTop: 6 }}>{error}</div>
          )}

          <div style={{ marginTop: 14 }}>
            <div className="section-label">快捷参考问题</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {QUICK_TOPICS.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="quick-chip"
                  onClick={() => {
                    setTopic(item);
                    setError(null);
                    inputRef.current?.focus();
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              <Compass size={14} /> 开始新探索
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
