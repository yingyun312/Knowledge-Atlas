import { ExternalLink, AlertTriangle } from 'lucide-react';
import type { Source } from '../types/atlas';
import { SOURCE_ACCESS_LABELS } from '../lib/labels';
import { sanitizeDisplayText } from '../lib/textUtils';

interface SourceListProps {
  sources: Source[];
  emptyText?: string;
}

export function SourceList({
  sources,
  emptyText = '当前节点依据有限，未匹配到独立原文来源。',
}: SourceListProps) {
  if (sources.length === 0) {
    return (
      <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>
        {emptyText}
      </div>
    );
  }

  return (
    <div>
      {sources.map((src) => (
        <div key={src.id} className="source-item">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'flex-start' }}>
            <a
              className="source-link"
              href={src.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{sanitizeDisplayText(src.title)}</span>
              <ExternalLink size={12} style={{ flexShrink: 0 }} />
            </a>
          </div>

          <div
            style={{
              fontSize: 11,
              color: 'var(--text-muted)',
              margin: '4px 0',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 6,
            }}
          >
            <span>{src.author ? src.author : '作者信息未提供'}</span>
            <span>·</span>
            <strong style={{ color: 'var(--text-secondary)' }}>
              {SOURCE_ACCESS_LABELS[src.access]}
            </strong>
            {src.available === false && (
              <span style={{ color: '#B91C1C', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <AlertTriangle size={11} /> 原链接可能已失效
              </span>
            )}
          </div>

          {src.snippet && (
            <div style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {sanitizeDisplayText(src.snippet)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
