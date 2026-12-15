import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeQuery,
  buildSearchDoc,
  scoreProfile,
  rankProfiles,
  suggestTerms,
} from '../src/search/engine.js';

// ---------------------------------------------------------------------------
// Realistic professional fixtures (Work FinDoFy marketplace profiles)
// ---------------------------------------------------------------------------

const pvcPro = {
  id: 1,
  full_name: 'Ramesh Kumar Sharma',
  business_name: 'Sharma PVC Panels & Sheets',
  profession: 'PVC Panel Installer',
  service_category: 'Interior & False Ceiling',
  services: ['PVC Wall Panel Installation', 'PVC Ceiling Work', 'False Ceiling'],
  skills: ['pvc panel', 'ceiling', 'partition'],
  description: 'We supply and install PVC wall panels, PVC ceilings and PVC sheets for homes and shops.',
  city: 'Indore',
  district: 'Indore',
  state: 'Madhya Pradesh',
  locality: 'Vijay Nagar',
  experience: 8,
  views: 150,
  verified: true,
  payment_status: 'paid',
};

const plumberPro = {
  id: 2,
  full_name: 'Suresh Verma',
  business_name: 'Verma Plumbing Solutions',
  profession: 'Plumber',
  service_category: 'Plumbing & Sanitary',
  services: ['Pipe Fitting', 'Tap Repair', 'Bathroom Fitting', 'Water Tank Installation'],
  skills: ['pipe', 'fitting', 'plumbing'],
  description: 'All plumbing works: pipe fitting, tap repair, bathroom fitting and water tank installation.',
  city: 'Bhopal',
  district: 'Bhopal',
  state: 'Madhya Pradesh',
  locality: 'Arera Colony',
  experience: 5,
  views: 300,
  verified: true,
  payment_status: 'paid',
};

const tilePro = {
  id: 3,
  full_name: 'Mahesh Bansal',
  business_name: 'Bansal Tiles & Marble',
  profession: 'Tile Contractor',
  service_category: 'Construction & Flooring',
  services: ['Tile Installation', 'Marble Flooring', 'Granite Work'],
  skills: ['tiles', 'marble', 'granite'],
  description: 'Tile, marble and granite flooring contractor for homes and offices.',
  city: 'Jaipur',
  district: 'Jaipur',
  state: 'Rajasthan',
  locality: 'Malviya Nagar',
  experience: 10,
  views: 500,
  verified: true,
  payment_status: 'paid',
};

const electricianPro = {
  id: 4,
  full_name: 'Anil Gupta',
  business_name: 'Gupta Electricals',
  profession: 'Electrician',
  service_category: 'Electrical',
  services: ['House Wiring', 'Electrical Repair', 'Fan Installation'],
  skills: ['wiring', 'electrical'],
  description: 'Electrician for house wiring, electrical repair and fan installation.',
  city: 'Delhi',
  district: 'New Delhi',
  state: 'Delhi',
  locality: 'Laxmi Nagar',
  experience: 6,
  views: 200,
  verified: true,
  payment_status: 'paid',
};

const cctvPro = {
  id: 5,
  full_name: 'Deepak Rathore',
  business_name: 'Suraksha Security Systems',
  profession: 'CCTV Technician',
  service_category: 'Security Systems',
  services: ['CCTV Installation', 'Security Camera Setup'],
  skills: ['cctv', 'camera'],
  description: 'CCTV installation and security camera setup for homes and offices.',
  city: 'Delhi',
  district: 'New Delhi',
  state: 'Delhi',
  locality: 'Dwarka',
  experience: 4,
  views: 90,
  verified: false,
  payment_status: 'free',
};

const fertilizerPro = {
  id: 6,
  full_name: 'Kisan Agro Supplier',
  business_name: 'Kisan Agro Supplier',
  profession: 'Fertilizer Supplier',
  service_category: 'Agriculture',
  services: ['Fertilizer Supply', 'Seeds Supply', 'Organic Khad'],
  skills: ['fertilizer', 'seeds', 'khad'],
  description: 'खाद और बीज की आपूर्ति — fertilizer and urvarak supply for farmers.',
  city: 'Nashik',
  district: 'Nashik',
  state: 'Maharashtra',
  locality: 'Panchavati',
  experience: 3,
  views: 60,
  verified: false,
  payment_status: 'free',
};

const tentPro = {
  id: 7,
  full_name: 'Rajesh Yadav',
  business_name: 'Shubh Wedding Tent House',
  profession: 'Tent House Owner',
  service_category: 'Events',
  services: ['Wedding Tent Setup', 'Marriage Decoration', 'Event Arrangement'],
  skills: ['tent', 'decoration'],
  description: 'Wedding tent, event and marriage arrangement services with full decoration.',
  city: 'Lucknow',
  district: 'Lucknow',
  state: 'Uttar Pradesh',
  locality: 'Gomti Nagar',
  experience: 7,
  views: 400,
  verified: true,
  payment_status: 'free',
};

const allPros = [pvcPro, plumberPro, tilePro, electricianPro, cctvPro, fertilizerPro, tentPro];

const rank = (query, profiles = allPros) => rankProfiles(profiles, analyzeQuery(query));

// ---------------------------------------------------------------------------
// buildSearchDoc
// ---------------------------------------------------------------------------

describe('buildSearchDoc', () => {
  test('produces a searchBlob containing "pvc" and "panel" for a PVC professional', () => {
    const doc = buildSearchDoc(pvcPro);
    const blobTokens = doc.searchBlob.split(' ');
    assert.ok(blobTokens.includes('pvc'), `searchBlob should contain the token "pvc": ${doc.searchBlob}`);
    assert.ok(blobTokens.includes('panel'), `searchBlob should contain the token "panel": ${doc.searchBlob}`);
  });

  test('keywords are unique and the blob is their space-joined form', () => {
    const doc = buildSearchDoc(pvcPro);
    assert.strictEqual(new Set(doc.keywords).size, doc.keywords.length);
    assert.strictEqual(doc.searchBlob, doc.keywords.join(' '));
  });

  test('keeps Devanagari tokens intact and expands synonyms both ways', () => {
    const doc = buildSearchDoc(plumberPro);
    // Devanagari synonyms of "plumber" must be indexed
    assert.ok(doc.keywords.includes('प्लंबर'));
    assert.ok(doc.keywords.includes('नल'));
    assert.ok(doc.keywords.includes('पाइप'));
  });

  test('includes plural and singular variants of every token', () => {
    const doc = buildSearchDoc(tilePro);
    assert.ok(doc.keywords.includes('tiles'));
    assert.ok(doc.keywords.includes('tile')); // stemmed singular of skills entry "tiles"
    assert.ok(doc.keywords.includes('granite'));
  });

  test('includes joined bigrams of adjacent tokens from services', () => {
    const doc = buildSearchDoc(pvcPro);
    assert.ok(doc.keywords.includes('pvc wall'));
    assert.ok(doc.keywords.includes('wall panel'));
    assert.ok(doc.keywords.includes('pvc panel')); // from profession "PVC Panel Installer"
  });
});

// ---------------------------------------------------------------------------
// analyzeQuery
// ---------------------------------------------------------------------------

describe('analyzeQuery', () => {
  test('normalizes casing and punctuation', () => {
    const a = analyzeQuery('  PVC   Panel!!  ');
    assert.strictEqual(a.raw, '  PVC   Panel!!  ');
    assert.strictEqual(a.normalized, 'pvc panel');
    assert.deepEqual(a.tokens, ['pvc', 'panel']);
    assert.ok(a.phrases.includes('pvc panel'));
  });

  test('applies plural->singular stemming and removes stop-words (incl. Hindi filler)', () => {
    const a = analyzeQuery('Looking for PVC Panels & Tiles in Indore!');
    assert.ok(!a.tokens.includes('looking'));
    assert.ok(!a.tokens.includes('for'));
    assert.ok(!a.tokens.includes('in'));
    assert.ok(a.tokens.includes('pvc'));
    assert.ok(a.tokens.includes('panel'), 'stemmed plural "panels"');
    assert.ok(a.tokens.includes('tile'), 'stemmed plural "tiles"');
    assert.ok(a.tokens.includes('indore'));
  });

  test('removes Hindi stop-words like kaam/karo and preserves Devanagari', () => {
    const a = analyzeQuery('प्लंबर, करो!!');
    assert.strictEqual(a.normalized, 'प्लंबर करो');
    assert.deepEqual(a.tokens, ['प्लंबर']);
  });

  test('expands synonyms in both directions', () => {
    const a = analyzeQuery('प्लंबर');
    assert.ok(a.expanded.includes('प्लंबर'));
    assert.ok(a.expanded.includes('plumber'));
    assert.ok(a.expanded.includes('plumbing'));

    const b = analyzeQuery('plumber');
    assert.ok(b.expanded.includes('प्लंबर'));
  });

  test('includes adjacent-token bigrams in phrases', () => {
    const a = analyzeQuery('pvc wall panel');
    assert.ok(a.phrases.includes('pvc wall panel'));
    assert.ok(a.phrases.includes('pvc wall'));
    assert.ok(a.phrases.includes('wall panel'));
  });
});

// ---------------------------------------------------------------------------
// Ranking — the core product requirements
// ---------------------------------------------------------------------------

describe('multilingual ranking', () => {
  test('"PVC Panel" ranks the PVC professional above plumber and tile contractor', () => {
    const results = rank('PVC Panel', [plumberPro, tilePro, pvcPro]);
    assert.ok(results.length > 0, 'PVC professional must be found');
    assert.strictEqual(results[0].profile, pvcPro, 'PVC wall-panel professional must rank first');

    const plumberEntry = results.find((r) => r.profile === plumberPro);
    const tileEntry = results.find((r) => r.profile === tilePro);
    if (plumberEntry) {
      // irrelevant profiles must never outrank an exact match
      assert.strictEqual(plumberEntry, results[results.length - 1], 'plumber must be ranked last if present');
      assert.ok(results[0].score > plumberEntry.score);
    }
    if (tileEntry) {
      assert.ok(results[0].score > tileEntry.score);
    }
  });

  test('"pvc wall panel" and "pvc" both find the PVC professional', () => {
    for (const query of ['pvc wall panel', 'pvc']) {
      const results = rank(query);
      assert.ok(results.length > 0, `"${query}" should return results`);
      assert.strictEqual(results[0].profile, pvcPro, `"${query}" should rank the PVC professional first`);
      assert.ok(results[0].score > 0);
    }
  });

  test('"plumber" finds the plumber', () => {
    const results = rank('plumber');
    assert.ok(results.length > 0);
    assert.strictEqual(results[0].profile, plumberPro);
    assert.strictEqual(results[0].matchType, 'exact_service');
  });

  test('"प्लंबर" (Devanagari) finds the same plumber', () => {
    const results = rank('प्लंबर');
    assert.ok(results.length > 0, 'Devanagari query should return results');
    assert.strictEqual(results[0].profile, plumberPro);
  });

  test('"plumer" (typo) still finds the plumber', () => {
    const results = rank('plumer');
    assert.ok(results.length > 0, 'typo query should still return results');
    assert.strictEqual(results[0].profile, plumberPro);
    assert.ok(results[0].score > 0);
  });

  test('"tiles" and "tile" both find the tile professional (plural/singular)', () => {
    for (const query of ['tiles', 'tile']) {
      const results = rank(query);
      assert.ok(results.length > 0, `"${query}" should return results`);
      assert.strictEqual(results[0].profile, tilePro, `"${query}" should rank the tile professional first`);
    }
  });

  test('"electrician" finds the electrician and NOT the plumber at rank 1', () => {
    const results = rank('electrician');
    assert.ok(results.length > 0);
    assert.strictEqual(results[0].profile, electricianPro);
    assert.notStrictEqual(results[0].profile, plumberPro);
    assert.strictEqual(results[0].matchType, 'exact_service');
  });

  test('"cctv installation" finds the CCTV professional', () => {
    const results = rank('cctv installation');
    assert.ok(results.length > 0);
    assert.strictEqual(results[0].profile, cctvPro);
  });

  test('"खाद" finds the fertilizer supplier', () => {
    const results = rank('खाद');
    assert.ok(results.length > 0, 'Devanagari "खाद" should return results');
    assert.strictEqual(results[0].profile, fertilizerPro);
  });

  test('an unrelated wedding tent service is excluded from "plumber" results', () => {
    const results = rank('plumber');
    assert.ok(results.length > 0);
    const tentEntry = results.find((r) => r.profile === tentPro);
    assert.strictEqual(tentEntry, undefined, 'tent service must not appear for a plumber query');
  });
});

// ---------------------------------------------------------------------------
// Scoring shape & ordering guarantees
// ---------------------------------------------------------------------------

describe('scoring and ordering guarantees', () => {
  test('scoreProfile returns score, matchType and matchedTerms', () => {
    const result = scoreProfile(plumberPro, analyzeQuery('plumber'));
    assert.strictEqual(typeof result.score, 'number');
    assert.ok(['exact_service', 'exact_profession', 'strong_keyword', 'related_service', 'partial_keyword', 'other'].includes(result.matchType));
    assert.ok(Array.isArray(result.matchedTerms));
    assert.ok(result.score >= 100, 'exact profession match should score highest');
    assert.ok(result.matchedTerms.length > 0);
  });

  test('"other" never gets a positive score', () => {
    const result = scoreProfile(tentPro, analyzeQuery('plumber'));
    assert.strictEqual(result.matchType, 'other');
    assert.strictEqual(result.score, 0);
  });

  test('rankProfiles returns entries sorted by descending score', () => {
    const results = rank('installation'); // hits many professionals with different boosts
    assert.ok(results.length >= 2, 'expected several partial matches for "installation"');
    for (let i = 1; i < results.length; i++) {
      assert.ok(results[i - 1].score >= results[i].score, `scores must be non-increasing: ${results[i - 1].score} >= ${results[i].score}`);
    }
    const sortedCopy = [...results].sort((a, b) => b.score - a.score);
    assert.deepEqual(
      results.map((r) => r.profile.id),
      sortedCopy.map((r) => r.profile.id),
    );
  });

  test('rankProfiles drops zero-score entries', () => {
    const results = rank('fertilizer');
    assert.ok(results.every((r) => r.score > 0));
    assert.ok(results.some((r) => r.profile === fertilizerPro));
  });
});

// ---------------------------------------------------------------------------
// suggestTerms (live type-ahead)
// ---------------------------------------------------------------------------

describe('suggestTerms', () => {
  test('suggests services starting with the typed text', () => {
    const { serviceSuggestions, categorySuggestions } = suggestTerms([pvcPro], analyzeQuery('pvc'));
    assert.ok(Array.isArray(serviceSuggestions));
    assert.ok(Array.isArray(categorySuggestions));
    assert.ok(serviceSuggestions.length > 0);
    for (const s of serviceSuggestions) {
      assert.strictEqual(s.type, 'service');
      assert.ok(s.text.startsWith('pvc'), `suggestion should start with "pvc": ${s.text}`);
    }
  });

  test('suggests categories containing the typed text', () => {
    const { categorySuggestions } = suggestTerms([pvcPro], analyzeQuery('interior'));
    assert.ok(categorySuggestions.length > 0);
    assert.ok(categorySuggestions.some((s) => s.text === 'interior false ceiling' && s.type === 'category'));
  });

  test('respects the limit', () => {
    const { serviceSuggestions } = suggestTerms(allPros, analyzeQuery('installation'), 2);
    assert.ok(serviceSuggestions.length <= 2);
  });
});
