const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const BLOCK_TAGS = new Set(['p', 'div', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const DISPLAY_TAGS = new Set([
  ...BLOCK_TAGS, 'a', 'b', 'br', 'code', 'em', 'i', 'img', 'mark', 'ol', 'pre', 's',
  'small', 'span', 'strong', 'sub', 'sup', 'u', 'ul',
]);

/**
 * Clean common HTML formatting from source text and decode supported entities for display.
 */
export function sanitizeDisplayText(raw: string | null | undefined): string {
  if (!raw) return '';

  const stripped = raw.replace(
    /<(\/?)([a-z][a-z0-9-]*)(?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))*\s*\/?>/gi,
    (markup, closing: string, name: string) => {
      const tag = name.toLowerCase();
      if (!DISPLAY_TAGS.has(tag)) return markup;
      return tag === 'br' || (closing && BLOCK_TAGS.has(tag)) ? ' ' : '';
    },
  );

  const decoded = stripped.replace(
    /&(#(?:[xX][0-9a-fA-F]+|\d+)|amp|lt|gt|quot|apos|nbsp);/g,
    (full, entity: string) => {
      const lower = entity.toLowerCase();
      if (lower in NAMED_ENTITIES) {
        return NAMED_ENTITIES[lower];
      }
      const isHex = lower.startsWith('#x');
      const code = Number.parseInt(lower.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isInteger(code) || code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        return full;
      }
      return String.fromCodePoint(code);
    },
  );

  return decoded.replace(/\s+/g, ' ').trim();
}

/**
 * Validate external URLs for safe rendering in links and exported Markdown.
 * Accepts only http:// and https:// URLs; returns normalized href or null.
 */
export function getSafeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}
