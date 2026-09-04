// server.js
// Fixture mode: serves the 57 scrubbed captures as a stand-in for the live MoJ service.
//
// This is the harness's own unit test. Running the parity suite against these fixtures
// should score near-100% parity (the captures ARE the service) and near-0% improvements
// (they are the UNIMPROVED service, defects and all). If either number comes out wrong,
// the harness is miswired — not the build.
//
//   node test/conformance/fixtures/server.js --port 3100
//
// Routing is static: each spec slug maps to the capture whose page_slug matches. Because
// captures are single snapshots, POSTs cannot advance state; instead a POST replies 302 to
// the spec's documented next page, which is enough to exercise the routing assertions.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { SPEC_DIR, parsePages, parseEdges, parseJourneys } = require('../spec/parse-journey-map');

function htmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return htmlFiles(p);
    return e.name.endsWith('.html') ? [p] : [];
  });
}

/**
 * slug → capture file. Where several captures share a slug (shared pages appear up to 4
 * times), prefer the one whose path matches the requested journey; default to the first.
 */
function buildIndex() {
  const index = new Map();
  for (const file of htmlFiles(SPEC_DIR)) {
    const src = fs.readFileSync(file, 'utf8');
    const m = src.match(/name="page_slug" value="([^"]*)"/);
    if (!m) continue;
    const slug = m[1];
    if (!index.has(slug)) index.set(slug, []);
    index.get(slug).push({ file, src });
  }
  return index;
}

/** Next slug after `from` for a given answer, from the spec's edges. */
function nextFor(from, body) {
  const edges = parseEdges().filter(e => e.from === from);
  if (edges.length) {
    const answered = decodeURIComponent(body || '').replace(/\+/g, ' ');
    // Match the longest option label present in the body, so "No, I am a legal
    // representative…" wins over a bare "No".
    const sorted = [...edges].sort((a, b) => b.answer.length - a.answer.length);
    for (const edge of sorted) {
      if (answered.includes(edge.answer)) return edge.to;
    }
    return edges[0].to;
  }
  // Linear page: use the adult-own-name ordering, falling back to the minor ordering.
  for (const order of Object.values(parseJourneys())) {
    const i = order.indexOf(from);
    if (i >= 0 && i + 1 < order.length) return order[i + 1];
  }
  return null;
}

function createServer({ journeyHint = null } = {}) {
  const index = buildIndex();
  const slugs = new Set(parsePages().map(p => p.slug));

  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const slug = url.pathname === '/' ? '/journeytype' : url.pathname.replace(/\/$/, '');

    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => (body += c));
      req.on('end', () => {
        const next = nextFor(slug, body);
        if (!next) {
          res.writeHead(200, { 'content-type': 'text/html' });
          res.end('<html><body><h1>Submitted</h1></body></html>');
          return;
        }
        res.writeHead(302, { location: next, 'set-cookie': 'fixture=1; Path=/' });
        res.end();
      });
      return;
    }

    if (!slugs.has(slug) || !index.has(slug)) {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end(`<html><body><h1>Not found</h1><p>${slug}</p></body></html>`);
      return;
    }

    const candidates = index.get(slug);
    const hint = url.searchParams.get('journey') || journeyHint;
    const pick =
      (hint && candidates.find(c => c.file.includes(hint))) || candidates[0];

    res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'fixture=1; Path=/' });
    res.end(pick.src);
  });
}

if (require.main === module) {
  const portArg = process.argv.indexOf('--port');
  const port = portArg > -1 ? Number(process.argv[portArg + 1]) : 3100;
  const server = createServer();
  server.listen(port, () => {
    const n = buildIndex().size;
    console.log(`Fixture server: ${n} spec pages on http://localhost:${port}`);
    console.log('Captures are the UNIMPROVED service — expect high parity, low improvements.');
  });
}

module.exports = { createServer, buildIndex, nextFor };
