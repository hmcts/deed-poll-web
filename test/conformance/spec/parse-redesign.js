// parse-redesign.js
// Parses the two redesign documents' §9a acceptance-criteria tables into { id, criterion, source }.
//
// These IDs (NAT-1.., MIN-1..) are stable by contract — see the note above each table.
// Adding an AC to a document adds a test; the count guard in spec-guard.test.js forces
// that to be a deliberate act rather than a silent change.

const fs = require('node:fs');
const path = require('node:path');
const { SPEC_DIR } = require('./parse-journey-map');

const DOCS = {
  NAT: path.join(SPEC_DIR, 'nationality-act-screen-redesign.md'),
  MIN: path.join(SPEC_DIR, 'minor-journey-nationality-redesign.md'),
};

/** Parse one document's §9a table. Prefix is 'NAT' or 'MIN'. */
function parseDoc(prefix) {
  const file = DOCS[prefix];
  if (!file) throw new Error(`parse-redesign: unknown prefix "${prefix}"`);
  const src = fs.readFileSync(file, 'utf8');

  const rows = [...src.matchAll(new RegExp(`^\\| (${prefix}-\\d+) \\|([^|]*)\\|([^|]*)\\|`, 'gm'))];
  if (rows.length === 0) {
    throw new Error(
      `${path.basename(file)}: no ${prefix}-n acceptance criteria found. The harness requires ` +
        'the §9a table — see conformance-harness-plan.md "Prerequisite: stable defect IDs".',
    );
  }

  return rows.map(m => ({
    id: m[1],
    criterion: m[2].replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim(),
    source: m[3].trim(),
    doc: path.basename(file),
  }));
}

function parseAcceptanceCriteria() {
  return [...parseDoc('NAT'), ...parseDoc('MIN')];
}

module.exports = { DOCS, parseDoc, parseAcceptanceCriteria };
