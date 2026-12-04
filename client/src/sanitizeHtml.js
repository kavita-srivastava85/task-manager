const ALLOWED_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'mark',
  'br',
  'p',
  'span',
  'div',
]);

function stripDangerous(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

function sanitizeStyle(style) {
  const raw = String(style || '');
  const kept = [];
  const size = raw.match(/font-size\s*:\s*([0-9.]+(?:px|rem|em|%))/i);
  if (size) kept.push(`font-size: ${size[1]}`);
  if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(raw)) kept.push('font-weight: bold');
  if (/font-style\s*:\s*italic/i.test(raw)) kept.push('font-style: italic');
  if (/text-decoration\s*:[^;]*underline/i.test(raw)) {
    kept.push('text-decoration: underline');
  }
  const bg = raw.match(
    /background(?:-color)?\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]+\)|[a-z]+)/i,
  );
  if (bg) kept.push(`background-color: ${bg[1]}`);
  return kept.join('; ');
}

function normalizeEditorHtml(input) {
  return String(input || '')
    .replace(/<\/?font\b[^>]*>/gi, (full) => {
      if (full.startsWith('</')) return '</span>';
      const size = full.match(/size\s*=\s*["']?(\d+)/i);
      const map = { 1: '10px', 2: '13px', 3: '16px', 4: '18px', 5: '24px', 6: '32px', 7: '48px' };
      if (size && map[size[1]]) {
        return `<span style="font-size: ${map[size[1]]}">`;
      }
      return '<span>';
    })
    .replace(/<span([^>]*)style\s*=\s*("([^"]*)"|'([^']*)')([^>]*)>/gi, (full, pre, _q, a, b, post) => {
      const style = sanitizeStyle(a || b || '');
      return style ? `<span${pre || ''} style="${style}"${post || ''}>` : `<span${pre || ''}${post || ''}>`;
    });
}

export function sanitizeHtml(input) {
  const cleaned = stripDangerous(normalizeEditorHtml(input));
  return cleaned.replace(
    /<\/?([a-z0-9]+)(\s[^>]*)?>/gi,
    (full, tag, attrs = '') => {
      const name = tag.toLowerCase();
      const closing = full.startsWith('</');
      if (!ALLOWED_TAGS.has(name)) return '';
      if (closing) return `</${name}>`;
      if (name === 'br') return '<br>';
      if (name === 'span') {
        const styleMatch = attrs.match(/style\s*=\s*("([^"]*)"|'([^']*)')/i);
        const style = sanitizeStyle(styleMatch?.[2] || styleMatch?.[3] || '');
        return style ? `<span style="${style}">` : '<span>';
      }
      return `<${name}>`;
    },
  );
}

export function plainTextFromHtml(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();
}

export function looksLikeHtml(text) {
  return /<\/?[a-z][\s\S]*>/i.test(String(text || ''));
}
