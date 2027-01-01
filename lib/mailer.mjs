// mailer.mjs — how the site sends a mail: the link that resets a forgotten password, and nothing else so far.
//
// A mailer is { kind, send({ to, subject, text, html }) }; send resolves once the mail is handed over and rejects
// when it was not. The site's is Resend (resend.com), over its HTTP API, so nothing is installed for it:
//   RESEND_API_KEY   the key of a Resend account
//   MAIL_FROM        who the mail is from, e.g. "7tics <play@7tics.com>", at a domain that account has verified
// Without both the site sends no mail, and the page does not offer a reset.

// `key`, `from` as above. `fetch`: for the tests.
export function resendMailer({ key, from, fetch = globalThis.fetch, timeoutMs = 10000 }) {
  return {
    kind: 'resend',
    async send({ to, subject, text, html }) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) throw new Error(`the mail service answered ${r.status}`);   // never the address, never the mail
    },
  };
}

// Keeps what it is given instead of sending it: for the tests.
export function memoryMailer() {
  const sent = [];
  return {
    kind: 'memory', sent,
    async send(mail) {
      sent.push({ ...mail });
    },
  };
}

// Prints the mail instead of sending it: for trying the site on a laptop, never for the site itself, since whoever
// reads the log could use the link.
export function logMailer(print = console.log) {
  return {
    kind: 'log',
    async send({ to, subject, text }) {
      print(`[7tics] mail, not sent (PLAY_MAIL=log)\n  to: ${to}\n  subject: ${subject}\n${text.split('\n').map((l) => `  | ${l}`).join('\n')}`);
    },
  };
}

// The mailer the site runs on, or null: then no reset is offered.
export function mailerFromEnv(env = process.env) {
  if (env.RESEND_API_KEY && env.MAIL_FROM) return resendMailer({ key: env.RESEND_API_KEY, from: env.MAIL_FROM });
  return env.PLAY_MAIL === 'log' ? logMailer() : null;
}
