import { createTransport, type TransportOptions } from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import type { SmtpSettings } from '@roast/protocol';
import type { MailMessage } from './compose.js';

/** The whole send, connection to final reply, may take this long; the per-step timeouts below do not bound it. */
const SEND_DEADLINE_MS = 120_000;

/**
 * The nodemailer options for these settings. With a user name and no implicit TLS (not port 465), STARTTLS is
 * mandatory on any port: nodemailer then fails with `ETLS` instead of sending the password over a plain connection.
 */
export function transportOptions(smtp: SmtpSettings & { password?: string }): SMTPTransport.Options {
  return {
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    requireTLS: !smtp.secure && !!smtp.user,
    auth: smtp.user ? { user: smtp.user, pass: smtp.password ?? '' } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  };
}

/**
 * Sends one message over SMTP. A transport is opened for each message and closed after it, so a dead connection
 * never lingers between sends. When the whole send passes `deadlineMs` the SMTP session is aborted (its connection
 * closed), so a slow session cannot finish after the outbox has recorded the failure and deliver the mail twice;
 * the error is then `ETIMEDOUT`, which retries. Other errors are nodemailer's own: they carry `code` and
 * `responseCode`, which the outbox reads, and the caller redacts the message before it is stored or logged.
 */
export function smtpTransport(
  smtp: SmtpSettings & { password?: string },
  deadlineMs = SEND_DEADLINE_MS,
): (m: MailMessage) => Promise<void> {
  return async (m) => {
    const transport = createTransport(transportOptions(smtp) as TransportOptions);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, deadlineMs);
    try {
      await transport.sendMail({
        from: m.from,
        to: m.to,
        subject: m.subject,
        text: m.text,
        html: m.html,
        attachments: m.attachments,
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) throw Object.assign(new Error('The mail server did not finish in time'), { code: 'ETIMEDOUT' });
      throw err;
    } finally {
      clearTimeout(timer);
      transport.close();
    }
  };
}
