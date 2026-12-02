// The rebuild refuses a journey page to anyone not signed in (deed-poll-web
// docs/plans/20261201-citizen-sign-in.md, decision 3). The harness signs in by itself when the gate
// asks (client.js), so without this suite nothing would notice the gate going missing: a crafted
// request without a session must not reach a question or change an answer.
//
// The captured service is anonymous, so this is measured only against a build that signs people
// in; fixture mode, and a build with no gate, report SKIP rather than pass or fail.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const { Session, probe, BASE_URL } = require('../client');

let gated = false;

before(async () => {
  if (!(await probe(BASE_URL)).up) return;
  const res = await new Session(BASE_URL, { signIn: false }).getRaw('/journeytype');
  gated = res.status === 302 && (res.location || '').startsWith('/login');
});

describe(`Integrity: sign-in is required (${BASE_URL})`, () => {
  it('S-1: a journey page without a session is sent to sign in, remembering the page', async (t) => {
    if (!gated) return t.skip('this target has no sign-in gate');
    const res = await new Session(BASE_URL, { signIn: false }).getRaw('/ajnewname');

    assert.equal(res.status, 302);
    assert.equal(res.location, `/login?returnTo=${encodeURIComponent('/ajnewname')}`);
  });

  it('S-2: an answer posted without a session is refused, and sent to sign in by a GET', async (t) => {
    if (!gated) return t.skip('this target has no sign-in gate');
    const session = new Session(BASE_URL, { signIn: false });
    const res = await session._fetch('/ajnewname', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ 'answers[ajnewname_text_1]': 'Crafted' }),
    });

    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/login');
  });
});
