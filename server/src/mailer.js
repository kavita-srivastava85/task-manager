import nodemailer from 'nodemailer';

/**
 * Mail delivery for password reset codes.
 *
 * Production: set SMTP_HOST (and usually SMTP_USER / SMTP_PASS / SMTP_FROM).
 * Optional: SMTP_PORT (default 587), SMTP_SECURE ("true" for 465).
 * On Render / NODE_ENV=production, SMTP_HOST is required — forgot-password
 * returns 503 instead of stubbing or exposing a code.
 *
 * Dev: when SMTP_HOST is unset, sendMail stubs (logs to console) and
 * returns { stubbed: true } so the API can expose the code only locally.
 */

function smtpConfigured() {
  return Boolean(String(process.env.SMTP_HOST || '').trim());
}

/** True on Render or when NODE_ENV is production. */
export function isProductionRuntime() {
  return (
    process.env.NODE_ENV === 'production' ||
    Boolean(String(process.env.RENDER || '').trim())
  );
}

function buildTransport() {
  if (!smtpConfigured()) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure =
    String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' ||
    port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '');
  return nodemailer.createTransport({
    host: String(process.env.SMTP_HOST).trim(),
    port,
    secure,
    auth: user ? { user, pass } : undefined,
  });
}

let cachedTransport = undefined;

function getTransport() {
  if (cachedTransport === undefined) {
    cachedTransport = buildTransport();
  }
  return cachedTransport;
}

export function isMailConfigured() {
  return smtpConfigured();
}

/**
 * @param {{ to: string, subject: string, text: string, html?: string }} options
 * @returns {Promise<{ stubbed: boolean, messageId?: string }>}
 */
export async function sendMail({ to, subject, text, html }) {
  const from =
    String(process.env.SMTP_FROM || process.env.SMTP_USER || '').trim() ||
    'noreply@discussions.local';

  const transport = getTransport();
  if (!transport) {
    console.log(
      `[mailer:stub] To: ${to}\nSubject: ${subject}\n${text}\n---`,
    );
    return { stubbed: true };
  }

  const info = await transport.sendMail({
    from,
    to,
    subject,
    text,
    html: html || undefined,
  });
  return { stubbed: false, messageId: info.messageId };
}

export async function sendPasswordResetCode({ to, code, resetUrl }) {
  const subject = 'Discussions App password reset code';
  const text = [
    'You requested a password reset for Discussions App.',
    '',
    `Your verification code is: ${code}`,
    '',
    'This code expires in 1 hour. If you did not request a reset, you can ignore this email.',
    resetUrl ? `Or open this link: ${resetUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <p>You requested a password reset for <strong>Discussions App</strong>.</p>
    <p>Your verification code is:</p>
    <p style="font-size:24px;font-weight:bold;letter-spacing:0.12em">${code}</p>
    <p>This code expires in 1 hour. If you did not request a reset, you can ignore this email.</p>
    ${
      resetUrl
        ? `<p>Or <a href="${resetUrl}">open this reset link</a>.</p>`
        : ''
    }
  `;

  return sendMail({ to, subject, text, html });
}
