import { describe, expect, it } from 'vitest';
import { sanitizeDisplayText } from './textUtils';

describe('sanitizeDisplayText', () => {
  it('strips Zhihu search highlight tags and breaks cleanly', () => {
    const raw = '<em>AI 编程</em>工具真的能<br/>提高开发<em>效率</em>吗？';
    expect(sanitizeDisplayText(raw)).toBe('AI 编程工具真的能 提高开发效率吗？');
  });

  it('decodes named and numeric HTML entities without DOM', () => {
    const raw = 'A &amp; B &lt;test&gt; &quot;quoted&quot; it&#39;s &#x2605;&nbsp;end';
    expect(sanitizeDisplayText(raw)).toBe('A & B <test> "quoted" it\'s ★ end');
  });

  it('handles null, undefined, and excess whitespace', () => {
    expect(sanitizeDisplayText(null)).toBe('');
    expect(sanitizeDisplayText(undefined)).toBe('');
    expect(sanitizeDisplayText('  <p>第一段</p>   <p>第二段</p>  ')).toBe('第一段 第二段');
  });
});
