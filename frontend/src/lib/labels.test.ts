import { describe, expect, it } from 'vitest';
import { getEvidenceBadge } from './labels';

describe('getEvidenceBadge', () => {
  const contentSourceIds = new Set(['summary-source']);

  it('omits the limited label when the node has a matching content source', () => {
    expect(getEvidenceBadge({ state: 'limited', sourceIds: ['summary-source'] }, contentSourceIds)).toBeNull();
  });

  it('keeps the warning when references cannot provide any source content', () => {
    expect(getEvidenceBadge({ state: 'limited', sourceIds: ['metadata-only'] }, contentSourceIds)?.label).toBe('依据有限');
  });

  it('keeps specific evidence states even with a linked source', () => {
    expect(getEvidenceBadge({ state: 'disputed', sourceIds: ['summary-source'] }, contentSourceIds)?.label).toBe('存在争议');
    expect(getEvidenceBadge({ state: 'hypothesis', sourceIds: ['summary-source'] }, contentSourceIds)?.label).toBe('待验证联系');
  });
});
