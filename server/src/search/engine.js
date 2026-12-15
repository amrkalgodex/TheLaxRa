/**
 * Multilingual (English + Hindi / Devanagari + Hindi-in-English) smart-search engine
 * for the Work FinDoFy marketplace.
 *
 * Pure JavaScript, no external dependencies. Node 22 ESM.
 *
 * Pipeline:
 *   analyzeQuery(raw)  -> normalized query + tokens + phrases + synonym-expanded terms
 *   buildSearchDoc(p)  -> per-professional keyword set + searchBlob (SQL ILIKE/trigram prefilter)
 *   scoreProfile(p, a) -> relevance score + match classification
 *   rankProfiles(...)  -> sorted, filtered result set
 *   suggestTerms(...)  -> live type-ahead suggestions
 */

// ---------------------------------------------------------------------------
// Normalization & tokenization
// ---------------------------------------------------------------------------

// Keep letters, marks (Devanagari matras / halant / anusvara are \p{M}, NOT \p{L}!)
// and digits. Everything else acts as a token separator.
const SEPARATOR_RE = /[^\p{L}\p{M}\p{N}]+/gu;

/** Lowercase, strip punctuation, collapse whitespace. Devanagari is preserved. */
export function normalizeText(value) {
  return String(value ?? '')
    .replace(/[\u200B-\u200F]/g, '') // ZWJ/ZWNJ/BOM inside Devanagari words
    .toLowerCase()
    .replace(SEPARATOR_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Tokenize already-normalized (or raw) text into an array of tokens. */
function tokenize(value) {
  const norm = normalizeText(value);
  if (!norm) return [];
  return norm.split(' ');
}

/** Very light singular/plural stemmer for romanized terms. Devanagari is untouched. */
export function stem(token) {
  if (!/^[a-z0-9]+$/.test(token)) return token;
  if (token.length < 4) return token;
  if (token.endsWith('ies')) return token.slice(0, -3) + 'y'; // studies -> study
  if (token.endsWith('sses')) return token.slice(0, -2); // classes -> class
  if (/(?:ch|sh|x|z|s)es$/.test(token) && token.length >= 5) return token.slice(0, -2); // boxes -> box
  if (token.endsWith('s') && !/(?:ss|us|is)$/.test(token)) return token.slice(0, -1); // tiles -> tile
  return token;
}

const STOP_WORDS = new Set([
  // English filler words people type into a search box
  'a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'near', 'from', 'by', 'with',
  'is', 'are', 'am', 'was', 'were', 'be', 'been', 'do', 'does', 'did', 'can', 'will', 'shall',
  'want', 'wants', 'need', 'needs', 'needed', 'looking', 'look', 'find', 'get', 'give', 'show',
  'me', 'my', 'i', 'we', 'you', 'your', 'it', 'this', 'that', 'these', 'those',
  'any', 'all', 'some', 'best', 'good', 'top', 'no', 'not', 'please', 'has', 'have', 'had',
  // Hindi-in-English filler words
  'kaam', 'karo', 'karna', 'kare', 'kar', 'chahiye', 'mujhe', 'kya', 'hai', 'ke', 'ki', 'ka', 'ko', 'se', 'koi',
  // Devanagari filler words
  'काम', 'करो', 'करना', 'करें', 'कर', 'चाहिए', 'मुझे', 'क्या', 'है', 'के', 'की', 'का', 'को', 'से', 'कृपया', 'कोई',
]);

function isStopWord(token) {
  return STOP_WORDS.has(token) || STOP_WORDS.has(stem(token));
}

// ---------------------------------------------------------------------------
// Synonym dictionary (easy to extend: call addSynonyms(...) with a cluster)
// ---------------------------------------------------------------------------

/**
 * term (normalized string) -> Set of related terms (both directions).
 * Multi-word phrases are valid keys; they are also indexed by their tokens.
 */
export const SYNONYMS = new Map();

/** Register a cluster of mutually-synonymous terms (mixed languages allowed). */
export function addSynonyms(...terms) {
  const normalized = [...new Set(terms.map(normalizeText).filter(Boolean))];
  for (const term of normalized) {
    let set = SYNONYMS.get(term);
    if (!set) SYNONYMS.set(term, (set = new Set()));
    for (const other of normalized) if (other !== term) set.add(other);
  }
}

function lookupSynonyms(term) {
  const out = new Set();
  for (const key of [normalizeText(term), stem(normalizeText(term))]) {
    const set = SYNONYMS.get(key);
    if (set) for (const s of set) out.add(s);
  }
  return out;
}

// --- Service-domain synonym clusters (extend by calling addSynonyms) -------
[
  ['pvc', 'pvc panel', 'pvc wall panel', 'pvc ceiling', 'pvc sheet', 'panel', 'पीवीसी', 'पीवीसी पैनल', 'पैनल'],
  ['plumber', 'plumbing', 'pipe fitting', 'pipe', 'tap', 'प्लंबर', 'नल', 'पाइप'],
  ['electrician', 'electrical', 'wiring', 'wire', 'बिजली', 'इलेक्ट्रीशियन', 'मिस्त्री'],
  ['cctv', 'camera', 'security camera', 'सीसीटीवी', 'कैमरा'],
  ['tile', 'tiles', 'marble', 'granite', 'flooring', 'टाइल', 'मार्बल', 'संगमरमर', 'ग्रेनाइट', 'पत्थर'],
  ['construction', 'contractor', 'mason', 'labour', 'labor', 'मिस्त्री', 'ठेकेदार', 'मजदूर', 'निर्माण'],
  ['tent', 'tent house', 'wedding tent', 'event', 'marriage', 'टेंट', 'शादी', 'विवाह'],
  ['fertilizer', 'fertiliser', 'khad', 'खाद', 'उर्वरक', 'बीज', 'seed', 'seeds'],
  ['interior', 'false ceiling', 'modular kitchen', 'इंटीरियर', 'फॉल्स सीलिंग'],
  ['door', 'doors', 'window', 'windows', 'upvc', 'aluminium', 'aluminum', 'दरवाजा', 'खिड़की'],
  ['painting', 'painter', 'paint', 'पुट्टी', 'रंग', 'पेंट', 'पेंटर'],
].forEach((cluster) => addSynonyms(...cluster));

// ---------------------------------------------------------------------------
// Fuzzy matching (typo tolerance)
// ---------------------------------------------------------------------------

function levenshteinWithin(a, b, maxDistance) {
  if (a === b) return true;
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDistance) return false;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    let rowBest = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowBest) rowBest = cur[j];
    }
    if (rowBest > maxDistance) return false;
    const swap = prev;
    prev = cur;
    cur = swap;
  }
  return prev[n] <= maxDistance;
}

/** Allowed typo distance: 0 for short tokens, 1 for len>=4, 2 for len>=7. */
function maxTypoDistance(token) {
  if (token.length >= 7) return 2;
  if (token.length >= 4) return 1;
  return 0;
}

// ---------------------------------------------------------------------------
// buildSearchDoc
// ---------------------------------------------------------------------------

function addTermWithSynonyms(keywords, term) {
  for (const syn of lookupSynonyms(term)) {
    keywords.add(syn);
    for (const tok of tokenize(syn)) {
      keywords.add(tok);
      keywords.add(stem(tok));
    }
  }
}

/**
 * Build the searchable document for one professional profile.
 *
 * @param {object} profile snake_case profile (full_name, business_name, profession,
 *   service_category, services[], skills[], description, city, district, state, locality)
 * @returns {{ keywords: string[], searchBlob: string }}
 */
export function buildSearchDoc(profile) {
  const p = profile || {};
  const keywords = new Set();

  const addEntry = (value, withBigrams) => {
    if (value == null || value === '') return;
    const entries = Array.isArray(value) ? value : [value];
    for (const entry of entries) {
      const norm = normalizeText(entry);
      if (!norm) continue;
      keywords.add(norm); // full phrase form (helps phrase-level matching)
      const toks = tokenize(norm);
      for (const tok of toks) {
        keywords.add(tok);
        keywords.add(stem(tok)); // plural/singular variants
        addTermWithSynonyms(keywords, tok);
      }
      if (withBigrams) {
        for (let i = 0; i + 1 < toks.length; i++) {
          const bigram = `${toks[i]} ${toks[i + 1]}`; // e.g. "pvc panel", "wall panel"
          keywords.add(bigram);
          keywords.add(stem(toks[i]) + ' ' + stem(toks[i + 1]));
          addTermWithSynonyms(keywords, bigram);
        }
      }
    }
  };

  addEntry(p.services, true);
  addEntry(p.business_name, true);
  addEntry(p.profession, true);
  addEntry(p.service_category, true);
  addEntry(p.skills, false);
  addEntry(p.description, false);
  addEntry(p.full_name, false);
  addEntry(p.city, false);
  addEntry(p.district, false);
  addEntry(p.state, false);
  addEntry(p.locality, false);

  const uniqueKeywords = [...keywords];
  return {
    keywords: uniqueKeywords,
    searchBlob: uniqueKeywords.join(' '),
  };
}

// ---------------------------------------------------------------------------
// analyzeQuery
// ---------------------------------------------------------------------------

function makeBigrams(tokens) {
  const out = [];
  for (let i = 0; i + 1 < tokens.length; i++) out.push(`${tokens[i]} ${tokens[i + 1]}`);
  return out;
}

/**
 * Normalize + analyze a raw user query.
 *
 * @param {string} raw
 * @returns {{ raw: string, normalized: string, tokens: string[], phrases: string[], expanded: string[] }}
 */
export function analyzeQuery(raw) {
  const original = String(raw ?? '');
  const normalized = normalizeText(original);
  const rawTokens = tokenize(normalized);

  // Stemmed, stop-word-free tokens.
  const tokens = [...new Set(rawTokens.filter((t) => !isStopWord(t)).map(stem))];

  // The full normalized query plus adjacent-token bigrams (multi-word service names).
  const phrases = [...new Set([normalized, ...makeBigrams(tokens)].filter(Boolean))];

  // Tokens + synonym expansions (both directions) + stemmed forms.
  const expanded = new Set(tokens);
  for (const t of rawTokens) if (!isStopWord(t)) expanded.add(t);
  const addExpansion = (term) => {
    for (const syn of lookupSynonyms(term)) {
      expanded.add(syn);
      for (const tok of tokenize(syn)) {
        expanded.add(tok);
        expanded.add(stem(tok));
      }
    }
  };
  for (const token of tokens) addExpansion(token);
  for (const phrase of phrases) addExpansion(phrase);

  return {
    raw: original,
    normalized,
    tokens,
    phrases,
    expanded: [...expanded],
  };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

const BASE_SCORES = {
  exact_service: 100,
  exact_profession: 90,
  strong_keyword: 70,
  related_service: 45,
  partial_keyword: 25,
  other: 0,
};

const MATCH_TYPE_PRIORITY = {
  exact_service: 0,
  exact_profession: 1,
  strong_keyword: 2,
  related_service: 3,
  partial_keyword: 4,
  other: 5,
};

/** Does `haystack` contain `needle` as a contiguous run of tokens? */
function containsTokens(haystack, needle) {
  if (!needle.length || haystack.length < needle.length) return false;
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

const stemmedTokens = (text) => tokenize(text).map(stem);

/** Token hits the document keywords directly, via its stem, or via a single-token synonym. */
function tokenHitsKeyword(token, keywords) {
  if (keywords.has(token) || keywords.has(stem(token))) return true;
  for (const syn of lookupSynonyms(token)) {
    const toks = tokenize(syn);
    if (toks.length === 1 && (keywords.has(toks[0]) || keywords.has(stem(toks[0])))) return true;
  }
  return false;
}

/** First concrete term that makes `token` count as a partial hit (direct/stem/synonym/fuzzy). */
function firstPartialHit(token, keywords) {
  if (keywords.has(token)) return token;
  if (keywords.has(stem(token))) return stem(token);
  for (const syn of lookupSynonyms(token)) {
    const toks = tokenize(syn);
    if (toks.length === 1 && (keywords.has(toks[0]) || keywords.has(stem(toks[0])))) return toks[0];
  }
  const max = maxTypoDistance(token);
  if (max > 0) {
    for (const kw of keywords) {
      if (kw.includes(' ')) continue;
      if (Math.abs(kw.length - token.length) > max) continue;
      if (levenshteinWithin(token, kw, max)) return kw; // e.g. "plumer" ~ "plumber"
    }
  }
  return null;
}

/** A synonym / related phrase of the query appears in the document (e.g. pvc panel ~ pvc ceiling). */
function findRelatedTerm(queryTerms, keywords) {
  for (const term of queryTerms) {
    for (const syn of lookupSynonyms(term)) {
      if (keywords.has(syn)) return syn;
      const toks = tokenize(syn);
      if (toks.length > 1 && toks.every((t) => keywords.has(t) || keywords.has(stem(t)))) return syn;
    }
  }
  return null;
}

function applyQualityBoosts(profile, score) {
  let boosted = score;
  if (profile.verified === true || profile.verified === 1) boosted += 2;
  if (profile.payment_status === 'paid') boosted += 2;
  const experience = Number(profile.experience) || 0;
  boosted += Math.min(experience, 10) * 0.3; // higher experience: tiny boost
  const description = String(profile.description || '');
  const richness =
    (Array.isArray(profile.services) ? profile.services.length : 0) +
    (Array.isArray(profile.skills) ? profile.skills.length : 0) +
    (description.length >= 40 ? 1 : 0);
  if (richness < 2) boosted -= 2; // very short profiles get a small penalty
  return Math.round(boosted * 100) / 100;
}

/**
 * Score a single professional against an analyzed query.
 *
 * @param {object} profile
 * @param {object|string} analyzed result of analyzeQuery (or a raw query string)
 * @returns {{ score: number, matchType: string, matchedTerms: string[] }}
 */
export function scoreProfile(profile, analyzed) {
  const a = typeof analyzed === 'string' ? analyzeQuery(analyzed) : analyzed || {};
  const doc = buildSearchDoc(profile);
  const keywords = new Set(doc.keywords);

  const normalized = a.normalized || '';
  const tokens = Array.isArray(a.tokens) ? a.tokens : [];
  const phrases = Array.isArray(a.phrases) ? a.phrases : [];

  const servicesTokenized = (profile.services || []).map((s) => stemmedTokens(s)).filter((t) => t.length > 0);
  const businessTokens = stemmedTokens(profile.business_name);
  const professionTokens = stemmedTokens(profile.profession);
  const categoryTokens = stemmedTokens(profile.service_category);

  const matchesExactly = (arr) =>
    arr.length > 0 && tokens.length > 0 && arr.length === tokens.length && arr.every((t, i) => t === tokens[i]);
  const containsQuery = (arr) => containsTokens(arr, tokens);

  let matchType = 'other';
  let matchedTerms = [];
  let score = 0;

  if (
    tokens.length > 0 &&
    (servicesTokenized.some(containsQuery) || matchesExactly(businessTokens) || matchesExactly(professionTokens))
  ) {
    // Whole (stemmed) query equals / is contained in a services entry, or equals business name / profession.
    matchType = 'exact_service';
    matchedTerms = [normalized || tokens.join(' ')];
  } else if (tokens.length > 0 && (containsQuery(professionTokens) || containsQuery(categoryTokens))) {
    matchType = 'exact_profession';
    matchedTerms = [normalized || tokens.join(' ')];
  } else if (tokens.length > 0 && tokens.every((t) => tokenHitsKeyword(t, keywords))) {
    matchType = 'strong_keyword';
    matchedTerms = [...tokens];
  } else {
    const related = findRelatedTerm([...tokens, ...phrases], keywords);
    if (related) {
      matchType = 'related_service';
      matchedTerms = [related];
    } else {
      const partial = tokens.map((t) => firstPartialHit(t, keywords)).filter(Boolean);
      if (partial.length > 0) {
        matchType = 'partial_keyword';
        matchedTerms = partial;
      }
      // otherwise: 'other', score stays 0 (never > 0 without a real token hit)
    }
  }

  score = BASE_SCORES[matchType] ?? 0;
  if (score > 0) score = applyQualityBoosts(profile, score);

  return {
    score,
    matchType,
    matchedTerms: [...new Set(matchedTerms)],
  };
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

/**
 * Rank professionals against an analyzed query.
 * Sorted by score desc, then matchType priority, then experience desc, then views desc.
 * Entries with score 0 are dropped.
 *
 * @param {object[]} profiles
 * @param {object|string} analyzed
 * @returns {{ profile: object, score: number, matchType: string, matchedTerms: string[] }[]}
 */
export function rankProfiles(profiles, analyzed) {
  const a = typeof analyzed === 'string' ? analyzeQuery(analyzed) : analyzed;
  const list = (Array.isArray(profiles) ? profiles : [])
    .map((profile) => {
      const result = scoreProfile(profile, a);
      return {
        profile,
        score: result.score,
        matchType: result.matchType,
        matchedTerms: result.matchedTerms,
      };
    })
    .filter((r) => r.score > 0);

  list.sort((x, y) => {
    if (y.score !== x.score) return y.score - x.score;
    const p =
      (MATCH_TYPE_PRIORITY[y.matchType] ?? 99) - (MATCH_TYPE_PRIORITY[x.matchType] ?? 99);
    if (p !== 0) return p;
    const exp = (Number(y.profile?.experience) || 0) - (Number(x.profile?.experience) || 0);
    if (exp !== 0) return exp;
    return (Number(y.profile?.views) || 0) - (Number(x.profile?.views) || 0);
  });

  return list;
}

// ---------------------------------------------------------------------------
// Type-ahead suggestions
// ---------------------------------------------------------------------------

/**
 * Derive service / category suggestions from the professional documents for the
 * text the user has typed so far.
 *
 * @param {object[]} profiles
 * @param {object|string} analyzed
 * @param {number} [limit=8]
 * @returns {{ serviceSuggestions: {text: string, type: string}[], categorySuggestions: {text: string, type: string}[] }}
 */
export function suggestTerms(profiles, analyzed, limit = 8) {
  const a = typeof analyzed === 'string' ? analyzeQuery(analyzed) : analyzed || {};
  const typed = String(a.normalized || '').trim();
  const lastToken = a.tokens?.length ? a.tokens[a.tokens.length - 1] : '';

  const variants = new Set([typed, lastToken].filter(Boolean));
  for (const v of [typed, lastToken]) {
    if (!v) continue;
    // Only full phrases — expanding to individual synonym tokens makes matches too loose
    for (const syn of lookupSynonyms(v)) variants.add(syn);
  }

  const services = new Map();
  const categories = new Map();

  for (const profile of Array.isArray(profiles) ? profiles : []) {
    for (const s of profile?.services || []) {
      const text = normalizeText(s);
      if (text) services.set(text, { text, type: 'service' });
    }
    for (const c of [profile?.service_category, profile?.profession]) {
      const text = normalizeText(c);
      if (text) categories.set(text, { text, type: 'category' });
    }
  }

  const matchRank = (text) => {
    if (!variants.size) return 1; // nothing typed yet -> suggest everything
    for (const v of variants) if (v && text.startsWith(v)) return 3;
    for (const v of variants) if (v && text.includes(v)) return 2;
    return 0;
  };

  const pick = (map) =>
    [...map.values()]
      .map((item) => ({ item, rank: matchRank(item.text) }))
      .filter((x) => x.rank > 0)
      .sort((x, y) => y.rank - x.rank || x.item.text.length - y.item.text.length || x.item.text.localeCompare(y.item.text))
      .slice(0, Math.max(0, limit))
      .map((x) => x.item);

  return {
    serviceSuggestions: pick(services),
    categorySuggestions: pick(categories),
  };
}
