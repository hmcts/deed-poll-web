// client.js
// Target-agnostic HTTP driver. Speaks to whatever serves HARNESS_BASE_URL — a greenfield
// clone, the Express prototype, power_app_nest, or fixture mode. Uses only Node's global
// fetch plus cheerio (already a devDependency), so no new runtime deps.
//
// Deliberately NOT supertest: supertest binds to an in-process Express app, which would
// tie the harness to one implementation. The whole point is to measure any build.

const cheerio = require('cheerio');

const BASE_URL = process.env.HARNESS_BASE_URL || 'http://localhost:3000';

/** Thrown when the target isn't reachable, so the report can say "not running" not "failed". */
class TargetUnreachableError extends Error {}

/**
 * A cookie-jar-backed session. One instance = one applicant walking the journey.
 */
class Session {
  constructor(baseUrl = BASE_URL, { signIn = true } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.autoSignIn = signIn;
    this.cookies = new Map();
    this.history = [];
  }

  _cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  _storeCookies(res) {
    // Node's fetch exposes multiple Set-Cookie via getSetCookie() (Node 20+).
    const raw =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie')].filter(Boolean);
    for (const line of raw) {
      const [pair] = line.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }

  async _fetch(pathOrUrl, init = {}) {
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${this.baseUrl}${pathOrUrl}`;
    const headers = { ...(init.headers || {}) };
    const cookie = this._cookieHeader();
    if (cookie) headers.cookie = cookie;

    let res;
    try {
      res = await fetch(url, { ...init, headers, redirect: 'manual' });
    } catch (err) {
      throw new TargetUnreachableError(
        `Cannot reach ${url}. Is the target running and HARNESS_BASE_URL correct? (${err.message})`,
      );
    }
    this._storeCookies(res);
    this.history.push({ method: init.method || 'GET', url, status: res.status });

    // The rebuild requires a signed-in citizen for every journey page (deed-poll-web
    // docs/plans/20261201-citizen-sign-in.md). When its gate sends a request to /login, sign in once
    // through the local IDAM simulator and repeat the request, so every suite keeps measuring the
    // journey rather than the sign-in page. A target with no gate, fixture mode included, never
    // answers this, so nothing changes there. HARNESS_SIGN_IN=false turns it off.
    const location = res.headers.get('location') || '';
    if (
      (res.status === 302 || res.status === 303) &&
      location.startsWith('/login') &&
      !this._signingIn &&
      !this._signedIn &&
      this.autoSignIn &&
      process.env.HARNESS_SIGN_IN !== 'false'
    ) {
      await this.signIn(location);
      return this._fetch(pathOrUrl, init);
    }
    return res;
  }

  /**
   * Sign in as the seeded citizen through the IDAM simulator's own form, as deed-poll-web's
   * e2e-tests/tests/deed-poll/sign-in.ts does in a browser. HARNESS_CITIZEN_EMAIL and
   * HARNESS_CITIZEN_PASSWORD default to the e2e citizen.
   */
  async signIn(loginPath = '/login') {
    this._signingIn = true;
    try {
      const login = await this._fetch(loginPath);
      const authorizeUrl = login.headers.get('location');
      const authorize = await this._fetch(authorizeUrl);
      const formUrl = new URL(authorize.headers.get('location'), authorizeUrl);
      const form = cheerio.load(await (await this._fetch(formUrl.href)).text());
      const posted = await this._fetch(new URL(form('form').attr('action'), formUrl).href, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          username: process.env.HARNESS_CITIZEN_EMAIL || 'citizen@example.com',
          password: process.env.HARNESS_CITIZEN_PASSWORD || 'Pa55word11',
        }),
      });
      const callback = new URL(posted.headers.get('location'));
      const signedIn = await this._fetch(`${callback.pathname}${callback.search}`);
      if (signedIn.status !== 302 || (signedIn.headers.get('location') || '').startsWith('/login')) {
        // Paths and statuses only: the query strings carry the authorization code and state.
        const steps = this.history.slice(-6).map(({ method, url, status }) => `${method} ${new URL(url).pathname} ${status}`);
        throw new Error(`Signing in to the target failed (${steps.join(', ')}). Is the IDAM simulator up, with the citizen seeded?`);
      }
      this._signedIn = true;
    } finally {
      this._signingIn = false;
    }
  }

  /** GET, following redirects (bounded), returning { status, url, html, $ }. */
  async get(path, { maxRedirects = 10 } = {}) {
    let current = path;
    let res;
    for (let i = 0; i <= maxRedirects; i++) {
      res = await this._fetch(current, { method: 'GET' });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = res.headers.get('location');
        continue;
      }
      break;
    }
    const html = await res.text();
    return { status: res.status, url: current, html, $: cheerio.load(html) };
  }

  /** GET without following redirects — for asserting a specific 302 target. */
  async getRaw(path) {
    const res = await this._fetch(path, { method: 'GET' });
    const html = res.status < 300 || res.status >= 400 ? await res.text() : '';
    return {
      status: res.status,
      location: res.headers.get('location'),
      html,
      $: html ? cheerio.load(html) : null,
    };
  }

  /**
   * POST a form. Carries forward any CSRF token found on `fromPath` (MoJ Forms uses
   * `authenticity_token`; GOV.UK Express apps often use `_csrf`) so the harness works
   * against both without configuration.
   */
  async postForm(path, fields, { fromPath = path, followRedirect = false } = {}) {
    const body = new URLSearchParams();
    const token = await this._csrfToken(fromPath);
    if (token) {
      body.set(token.name, token.value);
    }
    for (const [k, v] of Object.entries(fields)) {
      if (Array.isArray(v)) v.forEach(item => body.append(k, item));
      else body.set(k, v);
    }

    const res = await this._fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const location = res.headers.get('location');
    if (followRedirect && res.status >= 300 && res.status < 400 && location) {
      const followed = await this.get(location);
      return { status: res.status, location, ...followed, followed: true };
    }
    const html = await res.text();
    return {
      status: res.status,
      location,
      html,
      $: html ? cheerio.load(html) : null,
      followed: false,
    };
  }

  /**
   * POST a single file as multipart/form-data, carrying the page's CSRF token.
   *
   * Hand-rolled rather than using a form-data library: the harness deliberately has no
   * dependencies beyond cheerio, so it stays runnable against any target without an install
   * step. The body is small and the format is stable.
   */
  async postFile(path, { field, filename, contentType, content }) {
    const token = await this._csrfToken(path);
    const boundary = `----conformance${'x'.repeat(16)}`;
    const parts = [];

    if (token) {
      parts.push(
        `--${boundary}\r\n` +
          `Content-Disposition: form-data; name="${token.name}"\r\n\r\n` +
          `${token.value}\r\n`,
      );
    }
    parts.push(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="answers[${field}]"; filename="${filename}"\r\n` +
        `Content-Type: ${contentType}\r\n\r\n` +
        `${content}\r\n`,
    );
    parts.push(`--${boundary}--\r\n`);

    const res = await this._fetch(path, {
      method: 'POST',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      body: Buffer.from(parts.join(''), 'binary'),
    });

    const location = res.headers.get('location');
    const html = res.status >= 300 && res.status < 400 ? '' : await res.text();
    return {
      status: res.status,
      location,
      html,
      $: html ? cheerio.load(html) : null,
    };
  }

  async _csrfToken(path) {
    try {
      const { $ } = await this.get(path);
      for (const name of ['authenticity_token', '_csrf', 'csrfToken']) {
        const val = $(`input[name="${name}"]`).first().attr('value');
        if (val) return { name, value: val };
      }
    } catch {
      // No token available (or page unreachable) — POST without one and let the
      // assertion report the real failure rather than masking it here.
    }
    return null;
  }
}

/** Is the target up? Used by the report to distinguish "down" from "failing". */
async function probe(baseUrl = BASE_URL) {
  try {
    const res = await fetch(baseUrl, { redirect: 'manual' });
    return { up: true, status: res.status };
  } catch (err) {
    return { up: false, error: err.message };
  }
}

/* ---------- assertion helpers shared by the suites ---------- */

/** Visible text of a page, whitespace-normalised. */
function text($) {
  return $('main').length
    ? $('main').text().replace(/\s+/g, ' ').trim()
    : $.root().text().replace(/\s+/g, ' ').trim();
}

/** The page's h1, whitespace-normalised. */
function h1($) {
  return $('h1').first().text().replace(/\s+/g, ' ').trim();
}

/**
 * Radio/checkbox options for a field, matched by name SUBSTRING.
 *
 * MoJ Forms submits as `answers[journeytype_radios_1]` and a rebuild may use a different
 * envelope, so an exact-name match would find nothing. Hidden inputs are excluded: the
 * runner emits a hidden field of the same name alongside each radio group.
 */
function optionsFor($, name) {
  const out = [];
  $('input[type="radio"], input[type="checkbox"]').each((_, el) => {
    const attr = $(el).attr('name') || '';
    const id = $(el).attr('id') || '';
    if (!attr.includes(name) && !id.includes(name.replace(/_/g, '-'))) return;
    const label = id ? $(`label[for="${id}"]`).text().replace(/\s+/g, ' ').trim() : '';
    out.push({ value: $(el).attr('value'), label, type: $(el).attr('type') });
  });
  return out;
}

/** Does the page show a GOV.UK error summary? */
function hasErrorSummary($) {
  return $('.govuk-error-summary').length > 0;
}

module.exports = {
  BASE_URL,
  Session,
  TargetUnreachableError,
  probe,
  text,
  h1,
  optionsFor,
  hasErrorSummary,
};
