import jwt from 'jsonwebtoken';

const EXPECTED_APP = 'discussions-app';

function launchSecret() {
  const dedicated = String(process.env.APP_LAUNCH_JWT_SECRET || '').trim();
  if (dedicated.length >= 16) return dedicated;
  const jwtSecret = String(process.env.JWT_SECRET || '').trim();
  if (jwtSecret.length >= 32) return jwtSecret;
  return '';
}

/** @returns {{ sub: string; app: string; email?: string } | null} */
export function verifyAppLaunchToken(token) {
  const secret = launchSecret();
  if (!secret || !token) return null;
  try {
    const payload = jwt.verify(token, secret);
    if (!payload?.sub || payload.app !== EXPECTED_APP) return null;
    return {
      sub: String(payload.sub),
      app: String(payload.app),
      email: payload.email ? String(payload.email).trim().toLowerCase() : undefined,
    };
  } catch {
    return null;
  }
}

export function discussionsAppId() {
  return String(process.env.DISCUSSIONS_APP_ID || 'APP000024').trim();
}