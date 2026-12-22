import { appUrl } from './api.js';

const LAUNCH_ERROR_KEY = 'discussions-launch-error';

/** Exchange `?launch_token=` from App Zone before the SPA router runs. */
export async function consumePortalLaunchTokenFromUrl() {
  if (typeof window === 'undefined') return 'none';
  const params = new URLSearchParams(window.location.search);
  const launchToken = params.get('launch_token');
  if (!launchToken) return 'none';

  try {
    const res = await fetch(appUrl('/api/auth/launch'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ launchToken }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        body.error ||
        'Could not sign in from App Zone. Subscribe and open the app from workspace.';
      sessionStorage.setItem(
        LAUNCH_ERROR_KEY,
        JSON.stringify({
          message: msg,
          code: body.code,
          upgradeUrl: body.upgradeUrl,
          isPrimary: body.isPrimary,
        }),
      );
      return 'failed';
    }
    sessionStorage.removeItem(LAUNCH_ERROR_KEY);
    params.delete('launch_token');
    const q = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${q ? `?${q}` : ''}`,
    );
    return { ok: true, ...body };
  } catch {
    sessionStorage.setItem(
      LAUNCH_ERROR_KEY,
      JSON.stringify({
        message: 'Could not reach the Discussions API. Try again from App Zone.',
      }),
    );
    return 'failed';
  }
}

export function takePortalLaunchError() {
  if (typeof window === 'undefined') return null;
  const raw = sessionStorage.getItem(LAUNCH_ERROR_KEY);
  if (!raw) return null;
  sessionStorage.removeItem(LAUNCH_ERROR_KEY);
  try {
    return JSON.parse(raw);
  } catch {
    return { message: raw };
  }
}