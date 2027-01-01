/**
 * Validate and return a safe HTTP/HTTPS URL, or empty string if invalid/unsafe
 * (prevents javascript:, data:, or vbscript: URI injection in external links).
 */
export function getSafeHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
    return '';
  } catch {
    return '';
  }
}
