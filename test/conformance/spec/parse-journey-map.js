// parse-journey-map.js
// Parses .business_context/MoJ_forms/journey-map.md into structured data.
//
// Pure functions over the markdown — no HTTP, no assertions — so the rest of the
// harness consumes plain data and this file is independently testable.
//
// Guard philosophy (borrowed from power_app_nest/test/conformance/artifacts.ts):
// a table row whose shape is unexpected THROWS rather than being skipped. Spec drift
// must fail loudly, never silently shrink the generated test set.

const fs = require('node:fs');
const path = require('node:path');

const SPEC_DIR = path.join(__dirname, '..', '..', '..', '.business_context', 'MoJ_forms');
const JOURNEY_MAP = path.join(SPEC_DIR, 'journey-map.md');

let cached = null;
function source() {
  if (cached === null) cached = fs.readFileSync(JOURNEY_MAP, 'utf8');
  return cached;
}

/** Extract the body of a `## N. Title` section, up to the next `## `. */
function section(heading) {
  const re = new RegExp(`^## ${heading}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm');
  const m = source().match(re);
  if (!m) throw new Error(`journey-map.md: section "## ${heading}" not found`);
  if (m[1].trim() === '') {
    throw new Error(`journey-map.md: section "## ${heading}" matched but captured no body`);
  }
  return m[1];
}

/** Split a markdown table row into trimmed cells, dropping the leading/trailing pipes. */
function cells(row) {
  return row.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim());
}

function stripMd(s) {
  return s
    .replace(/`/g, '')
    .replace(/\*\*/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * §3 Page inventory → 25 pages.
 * Row shape: | N | `/slug` | Title | pageType | captures | used by |
 */
function parsePages() {
  const body = section('3\\. Page inventory');
  const rows = body.split('\n').filter(l => /^\|\s*\d+\s*\|/.test(l));
  return rows.map(row => {
    const c = cells(row);
    if (c.length !== 6) {
      throw new Error(
        `journey-map.md §3: expected 6 cells per inventory row, found ${c.length}: ${row}`,
      );
    }
    const slug = c[1].replace(/`/g, '');
    if (!slug.startsWith('/')) {
      throw new Error(`journey-map.md §3: cell 2 is not a slug: ${row}`);
    }
    return {
      n: Number(c[0]),
      slug,
      title: stripMd(c[2]),
      pageType: c[3],
      captures: Number(c[4]),
      usedBy: stripMd(c[5]),
    };
  });
}

/**
 * Field tables under each `### `/slug` — Title` spec heading (§4-§6) → 43 fields.
 * Field rows begin with a backticked snake_case name; the type is always cell 2.
 * A `required` column is not positionally stable across the spec, so requiredness is
 * read from whichever cell mentions it — falling back to the surrounding prose.
 */
function parseFields() {
  const src = source();
  // Field specs live only in §4-§6. §7 contains a "Capture hygiene" table whose rows
  // look identical in shape (| `field_name` | value | files |) but describe prefilled
  // personal data, not field definitions. Cutting the source at §7 excludes them —
  // without this the count is 47, not 43.
  const specEnd = src.search(/^## 7\. /m);
  if (specEnd === -1) {
    throw new Error('journey-map.md: could not find "## 7." — needed to bound field specs');
  }
  const specSrc = src.slice(0, specEnd);

  // Spec headings are ### or #### and take the form: ### `/slug` — Title
  const headings = [...specSrc.matchAll(/^#{3,4} `(\/[^`]*)` — ([^\n]+)$/gm)];
  const out = [];

  headings.forEach((h, i) => {
    const slug = h[1];
    const start = h.index;
    const end = i + 1 < headings.length ? headings[i + 1].index : specSrc.length;
    const block = specSrc.slice(start, end);

    const rows = block.split('\n').filter(l => /^\|\s*`[a-z_0-9]+`\s*\|/.test(l));
    for (const row of rows) {
      const c = cells(row);
      if (c.length < 3) {
        throw new Error(
          `journey-map.md: field row under ${slug} has only ${c.length} cells: ${row}`,
        );
      }
      const name = c[0].replace(/`/g, '');
      const type = stripMd(c[1]);
      const joined = c.join(' | ').toLowerCase();
      // "yes" / "required" anywhere in the row means required; "no" in a required-ish
      // cell means optional. Optional fields are also labelled "(optional)".
      const optional = /\boptional\b/.test(joined) || /\|\s*no\s*(\||$)/.test(joined);
      out.push({
        slug,
        name,
        type,
        label: stripMd(c[2]),
        required: !optional,
        row,
      });
    }
  });

  return out;
}

/**
 * §7 "Defects worth not reproducing" → 10 defects with STABLE ids (D1..D10).
 * IDs are explicit in the markdown precisely so they do not depend on list order.
 */
function parseDefects() {
  const src = source();
  const items = [...src.matchAll(/^- \*\*(D\d+)\*\* — ([\s\S]*?)(?=\n- \*\*D\d+\*\*|\n\n)/gm)];
  if (items.length === 0) {
    throw new Error(
      'journey-map.md: no **Dn** defect ids found. The harness requires stable ids — ' +
        'see conformance-harness-plan.md "Prerequisite: stable defect IDs".',
    );
  }
  return items.map(m => {
    const description = stripMd(m[2]);
    const slugMatch = description.match(/(\/[a-z0-9-]+)/);
    return { id: m[1], slug: slugMatch ? slugMatch[1] : null, description };
  });
}

/**
 * Journey orderings from the §6 CYA "change link" sequences, which the spec records as
 * the definitive per-branch page order. Returns { branch: [slug, ...] }.
 */
function parseJourneys() {
  return {
    'adult-own-name': [
      '/journeytype', '/ajyourself', '/ajnewname', '/ajoldname', '/applicantsaddress',
      '/ajcurrentstatus', '/ajnationality', '/ajnationalityact', '/ajuploadsupportinginfo',
      '/ajuploadsupporting', '/ajconsent', '/submittersemailaddress',
      '/contacttelephonenumber', '/check-answers',
    ],
    'adult-legal-rep': [
      '/journeytype', '/ajyourself', '/legalrepresentative', '/ajnewname', '/ajoldname',
      '/applicantsaddress', '/ajcurrentstatus', '/ajnationality', '/ajnationalityact',
      '/ajuploadsupportinginfo', '/ajuploadsupporting', '/ajconsent',
      '/submittersemailaddress', '/contacttelephonenumber', '/check-answers',
    ],
    'adult-on-behalf': [
      '/journeytype', '/ajyourself', '/consentlettertolodgeonbehalfofanadult',
      '/legalrepresentative', '/ajnewname', '/ajoldname', '/applicantsaddress',
      '/ajcurrentstatus', '/ajnationality', '/ajnationalityact', '/ajuploadsupportinginfo',
      '/ajuploadsupporting', '/ajconsent', '/submittersemailaddress',
      '/contacttelephonenumber', '/check-answers',
    ],
    minor: [
      '/journeytype', '/parentsdetails', '/minorsnewname', '/minorsoldname',
      '/minorsmaritalstatus', '/minorsdateofbirthandstatus', '/ajnationality',
      '/ajnationalityact', '/onbehalfofminordeclaration',
      '/supporting-documents-if-applying-to-change-the-name-of-a-minor',
      '/ajuploadsupporting', '/ajconsent', '/submittersemailaddress',
      '/contacttelephonenumber', '/check-answers',
    ],
  };
}

/**
 * Conditional and branching edges the harness must prove. Each edge is
 * { id, from, answer, to, note } — `answer` is the option label that triggers it.
 */
function parseEdges() {
  return [
    { id: 'E1', from: '/journeytype', answer: 'Adult', to: '/ajyourself' },
    { id: 'E2', from: '/journeytype', answer: 'Minor', to: '/parentsdetails' },
    {
      id: 'E3', from: '/ajyourself',
      answer: 'Yes, I am changing my own name', to: '/ajnewname',
    },
    {
      id: 'E4', from: '/ajyourself',
      answer: "No, I am a legal representative changing a client's name",
      to: '/legalrepresentative',
    },
    {
      id: 'E5', from: '/ajyourself',
      answer: 'No, I am completing this form on behalf of someone else, who is unable to complete the form',
      to: '/consentlettertolodgeonbehalfofanadult',
    },
    {
      id: 'E6', from: '/parentsdetails', answer: 'Yes',
      to: '/additionalparentdetails',
      note: 'more than one person with parental responsibility',
    },
    {
      id: 'E7', from: '/parentsdetails', answer: 'No', to: '/minorsnewname',
      note: 'single person with parental responsibility',
    },
    {
      id: 'E8', from: '/minorsmaritalstatus', answer: 'Yes', to: '/ajyourself',
      note: 'married minor is directed to the adult journey (inferred from option hint)',
    },
    {
      id: 'E9', from: '/minorsmaritalstatus', answer: 'No',
      to: '/minorsdateofbirthandstatus',
    },
    {
      id: 'E10', from: '/minorsdateofbirthandstatus', answer: 'Yes',
      to: '/minorsconsentletter', note: 'minor aged 16 or 17 must upload consent',
    },
    {
      id: 'E11', from: '/minorsdateofbirthandstatus', answer: 'No', to: '/ajnationality',
    },
  ];
}

/** Upload constraints asserted by the integrity layer (§6 standard multiupload block). */
function parseUploadRules() {
  const src = source();
  // Read the JSON keys precisely. A looser pattern (`max_files[^0-9]*(\d+)`) picked up the
  // "You can add 9 more files" prose that sits above the JSON block and reported 9 instead
  // of 10 — caught by G-7 in spec-guard.test.js.
  const size = src.match(/"max_size":\s*"?(\d+)"?/);
  const files = src.match(/"max_files":\s*"?(\d+)"?/);
  if (!size || !files) {
    throw new Error(
      'journey-map.md §6: could not find "max_size" / "max_files" in the multiupload ' +
        'validation JSON block',
    );
  }
  return {
    maxSizeBytes: Number(size[1]),
    maxFiles: Number(files[1]),
    virusScan: /virus_scan/.test(src),
  };
}

module.exports = {
  JOURNEY_MAP,
  SPEC_DIR,
  parsePages,
  parseFields,
  parseDefects,
  parseJourneys,
  parseEdges,
  parseUploadRules,
};
