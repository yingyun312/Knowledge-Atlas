const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Safely strip HTML markup (such as Zhihu search `<em>` highlights or `<br>`),
 * decode common HTML/numeric entities without DOM injection, and collapse whitespace.
 */
export function sanitizeDisplayText(raw: string | null | undefined): string {
  if (!raw) return '';

  const withBreaks = raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote)>/gi, ' ');

  const stripped = withBreaks.replace(/<[^>]+>/g, '');

  const decoded = stripped.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/g,
    (full, entity: string) => {
      const lower = entity.toLowerCase();
      if (lower in NAMED_ENTITIES) {
        return NAMED_ENTITIES[lower];
      }
      if (lower.startsWith('#x')) {
        const code = Number.parseInt(lower.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : full;
      }
      if (lower.startsWith('#')) {
        const code = Number.parseInt(lower.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : full;
      }
      return full;
    },
  );

  return decoded.replace(/\s+/g, ' ').trim();
}
