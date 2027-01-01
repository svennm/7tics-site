// How the site sends a mail, and when it sends none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { logMailer, mailerFromEnv, memoryMailer, resendMailer } from '../lib/mailer.mjs';
import { resetMail } from '../lib/account-api.mjs';

const MAIL = { to: 'sam@mail.example', subject: 'Reset your 7tics password', text: 'Hi Sam,\nthe link', html: '<p>Hi Sam,</p>' };

test('a mail goes to Resend as its API takes it, with the key in the header only', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ id: 'x' }) };
  };
  const mailer = resendMailer({ key: 're_test_key', from: '7tics <play@7tics.example>', fetch });
  await mailer.send(MAIL);
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(init.method, 'POST');
  assert.deepEqual(init.headers, { Authorization: 'Bearer re_test_key', 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(init.body), { from: '7tics <play@7tics.example>', to: ['sam@mail.example'], subject: MAIL.subject, text: MAIL.text, html: MAIL.html });
  assert.ok(!init.body.includes('re_test_key'));
  assert.ok(init.signal instanceof AbortSignal, 'it does not wait for ever');
});

test('a mail that was not taken is an error that names neither the address nor the key', async () => {
  for (const status of [401, 403, 422, 429, 500]) {
    const mailer = resendMailer({ key: 're_test_key', from: 'a@b.example', fetch: async () => ({ ok: false, status, json: async () => ({ message: 'no' }) }) });
    await assert.rejects(mailer.send(MAIL), (e) => e.message === `the mail service answered ${status}` && !/sam@|re_test_key/.test(e.message));
  }
  const down = resendMailer({ key: 'k', from: 'a@b.example', fetch: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.send(MAIL), /fetch failed/);
});

test('the site sends mail only when it has both a key and an address to send from', () => {
  assert.equal(mailerFromEnv({}), null);
  assert.equal(mailerFromEnv({ RESEND_API_KEY: 're_x' }), null);
  assert.equal(mailerFromEnv({ MAIL_FROM: 'a@b.example' }), null);
  assert.equal(mailerFromEnv({ RESEND_API_KEY: 're_x', MAIL_FROM: 'a@b.example' }).kind, 'resend');
  assert.equal(mailerFromEnv({ PLAY_MAIL: 'log' }).kind, 'log');
  assert.equal(mailerFromEnv({ PLAY_MAIL: 'log', RESEND_API_KEY: 're_x', MAIL_FROM: 'a@b.example' }).kind, 'resend', 'a real one comes first');
});

test('the mailers for trying things keep or print the mail', async () => {
  const mem = memoryMailer();
  await mem.send(MAIL);
  assert.deepEqual(mem.sent, [MAIL]);
  const lines = [];
  await logMailer((l) => lines.push(l)).send(MAIL);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /not sent \(PLAY_MAIL=log\)\n  to: sam@mail\.example\n  subject: Reset your 7tics password\n  \| Hi Sam,\n  \| the link$/);
});

test('the reset mail says what it is for, gives the link once in each form, and cannot be made to carry markup', () => {
  const link = 'https://7tics.com/play#reset=abc_DEF-123';
  const mail = resetMail('Sam', link);
  assert.equal(mail.subject, 'Reset your 7tics password');
  assert.equal(mail.text.split(link).length, 2);
  assert.equal(mail.html.split(link).length, 2);
  assert.match(mail.text, /works once, for one hour/);
  assert.match(mail.text, /If it wasn't you, ignore this email: your password stays as it is\./);
  const odd = resetMail('<b>&"x', 'https://7tics.com/play#reset="><script>');
  assert.ok(!/<b>|<script>|"x/.test(odd.html), 'whatever a name or a link held');
});
