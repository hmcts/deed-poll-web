/**
 * A managed country register, and the citizenship category each country falls into.
 *
 * Exists because the prototype's place-of-birth field is a plain text input, which is the open
 * NAT-7 acceptance criterion: derivation reads the country to decide which statutory section is a
 * candidate, so free text makes the derivation depend on spelling. A closed list also removes the
 * substring matching that produced the Ukraine defect described on `categoriseCountry`.
 *
 * The three category lists are the ones that matter to the British Nationality Act 1981 reading in
 * `citizenship-derivation.ts`; `OTHER_COUNTRIES` exists so the list an applicant chooses from is a
 * full register rather than only the countries the derivation happens to recognise. Someone born
 * outside all three categories must be able to say so and reach an explicit outcome.
 *
 * Welsh names are machine-drafted and deliberately partial: `WELSH_NAMES` carries the entries that
 * differ from the English name, and everything else falls back to it, which is correct for the many
 * country names Welsh shares. Review happens outside plan 01 — see `docs/plans/01-walking-skeleton.md`
 * decision 6.
 */

/** The UK and its constituent countries. Birth here is the section 1(1) / 11(1) UK limb. */
const UK_COUNTRIES = ["United Kingdom", "England", "Northern Ireland", "Scotland", "Wales"] as const;

/** The 14 British overseas territories. */
const BRITISH_OVERSEAS_TERRITORIES = [
  "Akrotiri and Dhekelia",
  "Anguilla",
  "Bermuda",
  "British Antarctic Territory",
  "British Indian Ocean Territory",
  "British Virgin Islands",
  "Cayman Islands",
  "Falkland Islands",
  "Gibraltar",
  "Montserrat",
  "Pitcairn Islands",
  "Saint Helena, Ascension and Tristan da Cunha",
  "South Georgia and the South Sandwich Islands",
  "Turks and Caicos Islands"
] as const;

/** Commonwealth members other than the United Kingdom, which is categorised as `uk`. */
const COMMONWEALTH_COUNTRIES = [
  "Antigua and Barbuda",
  "Australia",
  "Bahamas",
  "Bangladesh",
  "Barbados",
  "Belize",
  "Botswana",
  "Brunei",
  "Cameroon",
  "Canada",
  "Cyprus",
  "Dominica",
  "Eswatini",
  "Fiji",
  "Gabon",
  "Gambia",
  "Ghana",
  "Grenada",
  "Guyana",
  "India",
  "Jamaica",
  "Kenya",
  "Kiribati",
  "Lesotho",
  "Malawi",
  "Malaysia",
  "Maldives",
  "Malta",
  "Mauritius",
  "Mozambique",
  "Namibia",
  "Nauru",
  "New Zealand",
  "Nigeria",
  "Pakistan",
  "Papua New Guinea",
  "Rwanda",
  "Saint Kitts and Nevis",
  "Saint Lucia",
  "Saint Vincent and the Grenadines",
  "Samoa",
  "Seychelles",
  "Sierra Leone",
  "Singapore",
  "Solomon Islands",
  "South Africa",
  "Sri Lanka",
  "Tanzania",
  "Togo",
  "Tonga",
  "Trinidad and Tobago",
  "Tuvalu",
  "Uganda",
  "Vanuatu",
  "Zambia"
] as const;

/** Everywhere else, so the register is a full list and not only the recognised categories. */
const OTHER_COUNTRIES = [
  "Afghanistan",
  "Albania",
  "Algeria",
  "Andorra",
  "Angola",
  "Argentina",
  "Armenia",
  "Austria",
  "Azerbaijan",
  "Bahrain",
  "Belarus",
  "Belgium",
  "Benin",
  "Bhutan",
  "Bolivia",
  "Bosnia and Herzegovina",
  "Brazil",
  "Bulgaria",
  "Burkina Faso",
  "Burundi",
  "Cambodia",
  "Cape Verde",
  "Central African Republic",
  "Chad",
  "Chile",
  "China",
  "Colombia",
  "Comoros",
  "Congo",
  "Congo (Democratic Republic)",
  "Costa Rica",
  "Croatia",
  "Cuba",
  "Czechia",
  "Denmark",
  "Djibouti",
  "Dominican Republic",
  "East Timor",
  "Ecuador",
  "Egypt",
  "El Salvador",
  "Equatorial Guinea",
  "Eritrea",
  "Estonia",
  "Ethiopia",
  "Finland",
  "France",
  "Georgia",
  "Germany",
  "Greece",
  "Guatemala",
  "Guinea",
  "Guinea-Bissau",
  "Haiti",
  "Honduras",
  "Hungary",
  "Iceland",
  "Indonesia",
  "Iran",
  "Iraq",
  "Ireland",
  "Israel",
  "Italy",
  "Ivory Coast",
  "Japan",
  "Jordan",
  "Kazakhstan",
  "Kosovo",
  "Kuwait",
  "Kyrgyzstan",
  "Laos",
  "Latvia",
  "Lebanon",
  "Liberia",
  "Libya",
  "Liechtenstein",
  "Lithuania",
  "Luxembourg",
  "Madagascar",
  "Mali",
  "Marshall Islands",
  "Mauritania",
  "Mexico",
  "Micronesia",
  "Moldova",
  "Monaco",
  "Mongolia",
  "Montenegro",
  "Morocco",
  "Myanmar (Burma)",
  "Nepal",
  "Netherlands",
  "Nicaragua",
  "Niger",
  "North Korea",
  "North Macedonia",
  "Norway",
  "Oman",
  "Palau",
  "Palestinian Territories",
  "Panama",
  "Paraguay",
  "Peru",
  "Philippines",
  "Poland",
  "Portugal",
  "Qatar",
  "Romania",
  "Russia",
  "San Marino",
  "Sao Tome and Principe",
  "Saudi Arabia",
  "Senegal",
  "Serbia",
  "Slovakia",
  "Slovenia",
  "Somalia",
  "South Korea",
  "South Sudan",
  "Spain",
  "Sudan",
  "Suriname",
  "Sweden",
  "Switzerland",
  "Syria",
  "Taiwan",
  "Tajikistan",
  "Thailand",
  "Tunisia",
  "Turkey",
  "Turkmenistan",
  "Ukraine",
  "United Arab Emirates",
  "United States",
  "Uruguay",
  "Uzbekistan",
  "Vatican City",
  "Venezuela",
  "Vietnam",
  "Yemen",
  "Zimbabwe"
] as const;

/** Country names whose Welsh form differs from the English one. Machine-drafted, pending review. */
const WELSH_NAMES: Record<string, string> = {
  "United Kingdom": "Y Deyrnas Unedig",
  England: "Lloegr",
  "Northern Ireland": "Gogledd Iwerddon",
  Scotland: "Yr Alban",
  Wales: "Cymru",
  Ireland: "Iwerddon",
  France: "Ffrainc",
  Germany: "Yr Almaen",
  Spain: "Sbaen",
  Italy: "Yr Eidal",
  Netherlands: "Yr Iseldiroedd",
  Belgium: "Gwlad Belg",
  Denmark: "Denmarc",
  Norway: "Norwy",
  Sweden: "Sweden",
  Finland: "Y Ffindir",
  Poland: "Gwlad Pwyl",
  Portugal: "Portiwgal",
  Greece: "Gwlad Groeg",
  Switzerland: "Y Swistir",
  Austria: "Awstria",
  Turkey: "Twrci",
  Russia: "Rwsia",
  Ukraine: "Wcráin",
  China: "Tsieina",
  Japan: "Japan",
  India: "India",
  Pakistan: "Pacistan",
  "United States": "Unol Daleithiau America",
  Canada: "Canada",
  Australia: "Awstralia",
  "New Zealand": "Seland Newydd",
  "South Africa": "De Affrica",
  Egypt: "Yr Aifft",
  Brazil: "Brasil",
  Mexico: "Mecsico",
  Argentina: "Yr Ariannin",
  "South Korea": "De Corea",
  "North Korea": "Gogledd Corea"
};

/**
 * Every country in the register, sorted by English name so the rendered list reads alphabetically
 * whichever category a country belongs to.
 */
export const COUNTRIES: readonly Country[] = [
  ...UK_COUNTRIES.map((name) => country(name, "uk")),
  ...BRITISH_OVERSEAS_TERRITORIES.map((name) => country(name, "territory")),
  ...COMMONWEALTH_COUNTRIES.map((name) => country(name, "commonwealth")),
  ...OTHER_COUNTRIES.map((name) => country(name, "elsewhere"))
].sort((a, b) => a.name.localeCompare(b.name, "en"));

const BY_NORMALISED = new Map(COUNTRIES.map((entry) => [normalise(entry.name), entry]));

/**
 * Which citizenship category a country falls into. Unknown or unanswered means `elsewhere`.
 *
 * Matching is EXACT on a normalised name, never a substring. The prototype's
 * `citizenship-derivation.service.ts:62` categorised the UK limb with
 * `UK_COUNTRIES.some(c => normalized.includes(c.toLowerCase()))` while the territory and
 * commonwealth limbs on the two lines below used `===`. Because `'ukraine'.includes('uk')` is true,
 * someone born in Ukraine was categorised as UK-born and derived the wrong statutory section.
 * Reading a category from a closed register makes that class of bug unavailable rather than fixed
 * once — a free-text field would need the same guard again for every list added later.
 */
export function categoriseCountry(name: string | undefined): CountryCategory {
  if (!name) return "elsewhere";
  return BY_NORMALISED.get(normalise(name))?.category ?? "elsewhere";
}

/** Is this the name of a country in the register? Used to reject a tampered or stale form. */
export function isKnownCountry(name: string | undefined): boolean {
  return name !== undefined && BY_NORMALISED.has(normalise(name));
}

/**
 * The register as field options — values only, because a `PageDefinition` carries no citizen-facing
 * copy. `countryOptionCopy` supplies the visible names per locale.
 */
export function countryOptions(): { value: string }[] {
  return COUNTRIES.map((entry) => ({ value: entry.name }));
}

/**
 * Visible country names for one locale, in the shape a page's `en`/`cy` copy object expects.
 *
 * Generated rather than hand-typed so the two locales cannot drift in STRUCTURE — 200 hand-written
 * option keys per language is 400 chances to mistype one, and a mistyped key throws on boot.
 */
export function countryOptionCopy(locale: "en" | "cy"): Record<string, { text: string }> {
  const copy: Record<string, { text: string }> = {};
  for (const entry of COUNTRIES) {
    copy[entry.name] = { text: locale === "cy" ? entry.welshName : entry.name };
  }
  return copy;
}

function country(name: string, category: CountryCategory): Country {
  return { name, welshName: WELSH_NAMES[name] ?? name, category };
}

function normalise(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * The categories the British Nationality Act reading in `citizenship-derivation.ts` distinguishes.
 * `elsewhere` is not a residual bucket to be ignored — it is the answer that routes an applicant to
 * an explicit eligibility outcome instead of leaving them on a list that cannot describe them.
 */
export type CountryCategory = "uk" | "territory" | "commonwealth" | "elsewhere";

export interface Country {
  /** English name. Also the submitted value, so it is part of the stored answer. */
  name: string;
  welshName: string;
  category: CountryCategory;
}
