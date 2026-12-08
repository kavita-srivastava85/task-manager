/**
 * Practical email format check for account create/update.
 * Rejects clearly invalid addresses while staying lenient enough for real mailboxes.
 */
export function isValidEmail(value) {
  const email = String(value || '').trim();
  if (!email || email.length > 254) return false;
  if (/\s/.test(email)) return false;
  // local@domain.tld — local and domain labels, at least one dot in domain
  const match = email.match(
    /^([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+)@([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+)$/,
  );
  if (!match) return false;
  const local = match[1];
  if (!local || local.length > 64) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return false;
  }
  return true;
}

export function normalizeEmail(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}
