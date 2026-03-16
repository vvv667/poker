(function(root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    // In browser: expose everything to global scope
    const exports = factory();
    for (const key in exports) {
      root[key] = exports[key];
    }
  }
})(typeof self !== 'undefined' ? self : this, function() {

// ============= DATA MODEL =============

const SUITS = ['spade', 'heart', 'diamond', 'club'];
const SUIT_SYMBOLS = { spade: '\u2660', heart: '\u2665', diamond: '\u2666', club: '\u2663' };
const SUIT_COLORS = { spade: 'black', heart: 'red', diamond: 'red', club: 'black' };
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const ALL_RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const RANK_VALUES = {
  '3':0, '4':1, '5':2, '6':3, '7':4, '8':5, '9':6, '10':7,
  'J':8, 'Q':9, 'K':10, 'A':11, '2':12,
  'joker_small':13, 'joker_big':14
};
// Reverse lookup: value -> rank string (for 3-2 range)
const VALUE_TO_RANK = {};
for (const r of ALL_RANKS) { VALUE_TO_RANK[RANK_VALUES[r]] = r; }

// Wrap-around ordering for A-low straights: A=-2, 2=-1, 3=0, 4=1, ..., K=10
const WRAP_RANK_VALUES = {
  'A': -2, '2': -1, '3': 0, '4': 1, '5': 2, '6': 3, '7': 4, '8': 5, '9': 6, '10': 7, 'J': 8, 'Q': 9, 'K': 10
};
const WRAP_VALUE_TO_RANK = {};
for (const [rank, wv] of Object.entries(WRAP_RANK_VALUES)) {
  WRAP_VALUE_TO_RANK[wv] = rank;
}

const DISPLAY_MAP = {
  '3':'3','4':'4','5':'5','6':'6','7':'7','8':'8','9':'9','10':'10',
  'J':'J','Q':'Q','K':'K','A':'A','2':'2',
  'joker_small':'\u5c0f','joker_big':'\u5927'
};
const HAND_TYPE_NAMES = {
  'single': '\u5355\u5f20',
  'pair': '\u5bf9\u5b50',
  'triple': '\u4e09\u4e0d\u5e26',
  'triple_with_two': '\u4e09\u5e26\u4e8c',
  'bomb': '\u70b8\u5f39',
  'straight': '\u987a\u5b50',
  'double_seq': '\u8fde\u961f',
  'airplane': '\u98de\u673a',
  'straight_flush': '\u540c\u82b1\u987a',
  'six_jokers': '\u516d\u738b\u70b8',
  'three_heart5': '\u4e09\u7ea2\u5fc35\u70b8',
  'dealer_sf': '\u5e84\u5bb6\u540c\u82b1\u987a'
};

// ============= CARD CREATION =============

function createDeck() {
  const deck = [];
  for (let d = 0; d < 3; d++) {
    for (const suit of SUITS) {
      for (const rank of ALL_RANKS) {
        deck.push({
          id: 'd' + d + '-' + suit + '-' + rank,
          suit: suit,
          rank: rank,
          deckIndex: d,
          display: DISPLAY_MAP[rank],
          isJoker: false,
          isRedHeart5: suit === 'heart' && rank === '5'
        });
      }
    }
    deck.push({
      id: 'd' + d + '-joker_small',
      suit: null,
      rank: 'joker_small',
      deckIndex: d,
      display: DISPLAY_MAP['joker_small'],
      isJoker: true,
      isRedHeart5: false
    });
    deck.push({
      id: 'd' + d + '-joker_big',
      suit: null,
      rank: 'joker_big',
      deckIndex: d,
      display: DISPLAY_MAP['joker_big'],
      isJoker: true,
      isRedHeart5: false
    });
  }
  return deck;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getSingleCardValue(card) {
  if (card.isRedHeart5) return 15;
  if (card.rank === 'joker_big') return 14;
  if (card.rank === 'joker_small') return 13;
  return RANK_VALUES[card.rank];
}

function getComboRankValue(card) {
  return RANK_VALUES[card.rank];
}

function sortHand(cards) {
  return cards.slice().sort((a, b) => {
    const va = getSortValue(a);
    const vb = getSortValue(b);
    if (va !== vb) return va - vb;
    const sa = SUITS.indexOf(a.suit);
    const sb = SUITS.indexOf(b.suit);
    return sa - sb;
  });
}

function getSortValue(card) {
  if (card.isJoker) {
    return card.rank === 'joker_small' ? 100 : 101;
  }
  return RANK_VALUES[card.rank];
}

// ============= HAND TYPE DETECTION =============

function detectHandType(cards, isLastPlay) {
  isLastPlay = isLastPlay || false;
  if (!cards || cards.length === 0) return null;
  const n = cards.length;

  // 1. Dealer bonus straight flush (single special card)
  if (n === 1 && cards[0].rank === 'bonus_sf') {
    return { type: 'dealer_sf', rank: 97, count: 1, bombLevel: 98 };
  }

  // 2. Three Heart 5
  if (n === 3 && cards.every(c => c.isRedHeart5)) {
    return { type: 'three_heart5', rank: 15, count: 3, bombLevel: 100 };
  }

  // 2. Six Jokers
  if (n === 6 && cards.every(c => c.isJoker)) {
    return { type: 'six_jokers', rank: 14, count: 6, bombLevel: 99 };
  }

  // 3. Straight Flush: 5+ same suit, consecutive in 3-A range
  if (n >= 5) {
    const sf = checkStraightFlush(cards);
    if (sf) return sf;
  }

  // 4. Bomb: 4+ same rank (not jokers)
  if (n >= 4) {
    const bomb = checkBomb(cards);
    if (bomb) return bomb;
  }

  // 5. Double Sequence: 4+ (even), consecutive pairs in 3-A
  if (n >= 4 && n % 2 === 0) {
    const ds = checkDoubleSeq(cards);
    if (ds) return ds;
  }

  // 6. Straight: 5+ consecutive in 3-2, all different rank
  if (n >= 5) {
    const str = checkStraight(cards);
    if (str) return str;
  }

  // 6.5 Airplane (飞机): 2+ consecutive triples with optional n*2 kickers
  if (n >= 6) {
    const airplane = checkAirplane(cards);
    if (airplane) return airplane;
  }

  // 6.6 Last-play relaxed airplane (fewer kickers allowed)
  if (isLastPlay && n >= 6) {
    const airplane = checkAirplaneRelaxed(cards);
    if (airplane) return airplane;
  }

  // 7-pre. Last-play relaxed triple with two: 3 or 4 cards (triple + 0 or 1 kicker)
  // Must be checked before regular triple so KKK on last play is detected as triple_with_two
  if (isLastPlay && (n === 3 || n === 4)) {
    const twt = checkTripleWithTwoRelaxed(cards);
    if (twt) return twt;
  }

  // 7. Triple
  if (n === 3) {
    const trip = checkTriple(cards);
    if (trip) return trip;
  }

  // 7.5 Triple with two (三带二): 5 cards, 3 same rank + any 2
  if (n === 5) {
    const twt = checkTripleWithTwo(cards);
    if (twt) return twt;
  }

  // 8. Pair
  if (n === 2) {
    const pair = checkPair(cards);
    if (pair) return pair;
  }

  // 9. Single
  if (n === 1) {
    return { type: 'single', rank: getSingleCardValue(cards[0]), count: 1, bombLevel: null };
  }

  return null;
}

function checkStraightFlush(cards) {
  // All same suit (not jokers), consecutive (dual ordering: normal A-high or wrap A-low)
  if (cards.some(c => c.isJoker)) return null;
  const suit = cards[0].suit;
  if (!cards.every(c => c.suit === suit)) return null;
  const n = cards.length;

  // Try normal ordering (3-A, values 0-11, no 2 allowed)
  const vals = cards.map(c => RANK_VALUES[c.rank]);
  if (vals.every(v => v >= 0 && v <= 11)) {
    if (new Set(vals).size === n) {
      const sorted = vals.slice().sort((a, b) => a - b);
      let ok = true;
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] !== sorted[i - 1] + 1) { ok = false; break; }
      }
      if (ok) return { type: 'straight_flush', rank: Math.max(...sorted), count: n, bombLevel: 98 };
    }
  }

  // Try wrap ordering (A-low: A=-2, 2=-1, 3=0, ..., K=10)
  const wrapVals = cards.map(c => WRAP_RANK_VALUES[c.rank]);
  if (wrapVals.some(v => v === undefined || v === null)) return null;
  if (new Set(wrapVals).size === n) {
    const sorted = wrapVals.slice().sort((a, b) => a - b);
    let ok = true;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] !== sorted[i - 1] + 1) { ok = false; break; }
    }
    if (ok && (vals.includes(11) || vals.includes(12))) {
      return { type: 'straight_flush', rank: Math.max(...wrapVals), count: n, bombLevel: 98 };
    }
  }

  return null;
}

function checkBomb(cards) {
  if (cards.some(c => c.isJoker)) return null;
  const rank = cards[0].rank;
  if (!cards.every(c => c.rank === rank)) return null;
  return { type: 'bomb', rank: RANK_VALUES[rank], count: cards.length, bombLevel: cards.length };
}

function checkDoubleSeq(cards) {
  if (cards.some(c => c.isJoker)) return null;
  const n = cards.length;
  const pairCount = n / 2;
  if (pairCount < 2) return null;

  // Group by rank
  const groupsByRank = {};
  for (const c of cards) {
    groupsByRank[c.rank] = (groupsByRank[c.rank] || 0) + 1;
  }

  // All groups must be exactly 2
  const rankKeys = Object.keys(groupsByRank);
  if (rankKeys.length !== pairCount) return null;
  for (const count of Object.values(groupsByRank)) {
    if (count !== 2) return null;
  }

  // Try normal ordering (3-A, values 0-11, no 2 allowed)
  const vals = rankKeys.map(r => RANK_VALUES[r]);
  if (vals.every(v => v >= 0 && v <= 11)) {
    const sorted = vals.slice().sort((a, b) => a - b);
    if (new Set(sorted).size === sorted.length) {
      let ok = true;
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] !== sorted[i - 1] + 1) { ok = false; break; }
      }
      if (ok) return { type: 'double_seq', rank: Math.max(...sorted), count: n, bombLevel: null };
    }
  }

  // Try wrap ordering (A-low: A=-2, 2=-1, 3=0, ..., K=10)
  const wrapVals = rankKeys.map(r => WRAP_RANK_VALUES[r]);
  if (wrapVals.some(v => v === undefined || v === null)) return null;
  if (new Set(wrapVals).size === wrapVals.length) {
    const sorted = wrapVals.slice().sort((a, b) => a - b);
    let ok = true;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] !== sorted[i - 1] + 1) { ok = false; break; }
    }
    if (ok && (vals.includes(11) || vals.includes(12))) {
      return { type: 'double_seq', rank: Math.max(...wrapVals), count: n, bombLevel: null };
    }
  }

  return null;
}

function checkStraight(cards) {
  if (cards.some(c => c.isJoker)) return null;
  const n = cards.length;

  // Try normal ordering (3-A, values 0-11, no 2 allowed)
  const vals = cards.map(c => RANK_VALUES[c.rank]);
  if (vals.every(v => v >= 0 && v <= 11)) {
    if (new Set(vals).size === n) {
      const sorted = vals.slice().sort((a, b) => a - b);
      let ok = true;
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] !== sorted[i - 1] + 1) { ok = false; break; }
      }
      if (ok) return { type: 'straight', rank: Math.max(...sorted), count: n, bombLevel: null };
    }
  }

  // Try wrap ordering (A-low: A=-2, 2=-1, 3=0, ..., K=10)
  const wrapVals = cards.map(c => WRAP_RANK_VALUES[c.rank]);
  if (wrapVals.some(v => v === undefined || v === null)) return null;
  if (new Set(wrapVals).size === n) {
    const sorted = wrapVals.slice().sort((a, b) => a - b);
    let ok = true;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] !== sorted[i - 1] + 1) { ok = false; break; }
    }
    if (ok && (vals.includes(11) || vals.includes(12))) {
      return { type: 'straight', rank: Math.max(...wrapVals), count: n, bombLevel: null };
    }
  }

  return null;
}

function checkTriple(cards) {
  const rank = cards[0].rank;
  if (!cards.every(c => c.rank === rank)) return null;
  return { type: 'triple', rank: RANK_VALUES[rank], count: 3, bombLevel: null };
}

function checkPair(cards) {
  if (cards[0].rank !== cards[1].rank) return null;
  return { type: 'pair', rank: RANK_VALUES[cards[0].rank], count: 2, bombLevel: null };
}

function checkTripleWithTwo(cards) {
  // 5 cards: exactly 3 of one rank + any 2 other cards
  const groups = {};
  for (const c of cards) {
    const key = c.isJoker ? c.rank : c.rank;
    groups[key] = (groups[key] || 0) + 1;
  }
  let tripleRank = null;
  for (const [rank, count] of Object.entries(groups)) {
    if (count >= 3) {
      tripleRank = rank;
      break;
    }
  }
  if (!tripleRank) return null;
  return { type: 'triple_with_two', rank: RANK_VALUES[tripleRank], count: 5, bombLevel: null };
}

function checkTripleWithTwoRelaxed(cards) {
  // Last-play only: 3 or 4 cards — 3 of one rank + 0 or 1 kicker
  const groups = {};
  for (const c of cards) {
    groups[c.rank] = (groups[c.rank] || 0) + 1;
  }
  let tripleRank = null;
  for (const [rank, count] of Object.entries(groups)) {
    if (count >= 3) { tripleRank = rank; break; }
  }
  if (!tripleRank) return null;
  return { type: 'triple_with_two', rank: RANK_VALUES[tripleRank], count: cards.length, bombLevel: null };
}

function findConsecutiveTripleRuns(tripleRankValues) {
  const allRuns = [];

  // Normal ordering: check consecutiveness using raw values
  const normalSorted = tripleRankValues.slice().sort((a, b) => a - b);
  let runStart = 0;
  for (let i = 1; i <= normalSorted.length; i++) {
    if (i === normalSorted.length || normalSorted[i] !== normalSorted[i-1] + 1) {
      if (i - runStart >= 2) {
        allRuns.push(normalSorted.slice(runStart, i));
      }
      runStart = i;
    }
  }

  // Wrap ordering: convert to wrap values, check consecutiveness
  // Only needed if both A(11) and 2(12) or 3(0) exist in triple ranks
  const hasA = tripleRankValues.includes(11);
  const has2 = tripleRankValues.includes(12);
  const has3 = tripleRankValues.includes(0);
  if (hasA && (has2 || has3)) {
    const normalToWrap = (v) => {
      if (v === 11) return -2; // A
      if (v === 12) return -1; // 2
      return v; // 3(0) through K(10) stay same
    };
    const wrapVals = tripleRankValues.map(normalToWrap).sort((a, b) => a - b);
    let rs = 0;
    for (let i = 1; i <= wrapVals.length; i++) {
      if (i === wrapVals.length || wrapVals[i] !== wrapVals[i-1] + 1) {
        if (i - rs >= 2) {
          // Convert wrap run back to normal values
          const run = wrapVals.slice(rs, i).map(wv => {
            if (wv === -2) return 11;
            if (wv === -1) return 12;
            return wv;
          });
          // Only add if this run actually uses the wrap (contains A or 2 not caught by normal)
          const runKey = run.slice().sort((a,b)=>a-b).join(',');
          const isDuplicate = allRuns.some(r => r.slice().sort((a,b)=>a-b).join(',') === runKey);
          if (!isDuplicate) {
            allRuns.push(run);
          }
        }
        rs = i;
      }
    }
  }

  return allRuns;
}

function checkAirplane(cards) {
  // Airplane: 2+ consecutive triples (A-A wrap range) + optional n*2 kickers
  const n = cards.length;

  // Group by rank
  const groups = {};
  for (const c of cards) {
    groups[c.rank] = (groups[c.rank] || 0) + 1;
  }

  // Find all ranks with 3+ cards (potential triple ranks) in 3-2 range (values 0-12)
  const tripleRanks = [];
  for (const [rank, count] of Object.entries(groups)) {
    if (count >= 3) {
      const rv = RANK_VALUES[rank];
      if (rv >= 0 && rv <= 12) {
        tripleRanks.push(rv);
      }
    }
  }

  if (tripleRanks.length < 2) return null;

  // Find all consecutive runs using dual ordering (normal + wrap)
  const runs = findConsecutiveTripleRuns(tripleRanks);

  // Try each consecutive run (longest first for best match)
  runs.sort((a, b) => b.length - a.length);

  for (const run of runs) {
    for (let runLen = run.length; runLen >= 2; runLen--) {
      for (let startIdx = 0; startIdx <= run.length - runLen; startIdx++) {
        const tripleVals = run.slice(startIdx, startIdx + runLen);
        const tripleCount = tripleVals.length;
        const tripleCards = tripleCount * 3;
        const kickerCards = n - tripleCards;
        const expectedKickers = tripleCount * 2;

        // Valid: no kickers, or exactly n*2 kickers
        if (kickerCards === 0 || kickerCards === expectedKickers) {
          // For rank comparison: use wrap values if run contains A(11) or 2(12) with wrap adjacency
          const hasWrap = tripleVals.includes(11) && (tripleVals.includes(12) || tripleVals.includes(0));
          let rankValue;
          if (hasWrap) {
            const normalToWrap = (v) => { if (v === 11) return -2; if (v === 12) return -1; return v; };
            rankValue = Math.max(...tripleVals.map(normalToWrap));
          } else {
            rankValue = Math.max(...tripleVals);
          }
          return {
            type: 'airplane',
            rank: rankValue,
            count: n,
            bombLevel: null,
            tripleCount: tripleCount
          };
        }
      }
    }
  }

  return null;
}

function checkAirplaneRelaxed(cards) {
  // Last-play only: 2+ consecutive triples (A-A wrap range) + any number of kickers (0 to n*2)
  const n = cards.length;

  const groups = {};
  for (const c of cards) {
    groups[c.rank] = (groups[c.rank] || 0) + 1;
  }

  const tripleRanks = [];
  for (const [rank, count] of Object.entries(groups)) {
    if (count >= 3) {
      const rv = RANK_VALUES[rank];
      if (rv >= 0 && rv <= 12) {
        tripleRanks.push(rv);
      }
    }
  }

  if (tripleRanks.length < 2) return null;

  // Find all consecutive runs using dual ordering (normal + wrap)
  const runs = findConsecutiveTripleRuns(tripleRanks);

  runs.sort((a, b) => b.length - a.length);

  for (const run of runs) {
    for (let runLen = run.length; runLen >= 2; runLen--) {
      for (let startIdx = 0; startIdx <= run.length - runLen; startIdx++) {
        const tripleVals = run.slice(startIdx, startIdx + runLen);
        const tripleCount = tripleVals.length;
        const tripleCards = tripleCount * 3;
        const kickerCards = n - tripleCards;
        const expectedKickers = tripleCount * 2;

        // Relaxed: any number of kickers from 0 to n*2
        if (kickerCards >= 0 && kickerCards <= expectedKickers) {
          const hasWrap = tripleVals.includes(11) && (tripleVals.includes(12) || tripleVals.includes(0));
          let rankValue;
          if (hasWrap) {
            const normalToWrap = (v) => { if (v === 11) return -2; if (v === 12) return -1; return v; };
            rankValue = Math.max(...tripleVals.map(normalToWrap));
          } else {
            rankValue = Math.max(...tripleVals);
          }
          return {
            type: 'airplane',
            rank: rankValue,
            count: n,
            bombLevel: null,
            tripleCount: tripleCount
          };
        }
      }
    }
  }

  return null;
}

// ============= HAND COMPARISON =============

function canBeat(attack, defend) {
  if (!attack || !defend) return false;

  if (attack.type === 'three_heart5') return true;
  if (defend.type === 'three_heart5') return false;

  const aBomb = attack.bombLevel != null;
  const dBomb = defend.bombLevel != null;

  if (aBomb && !dBomb) return true;
  if (!aBomb && dBomb) return false;

  if (aBomb && dBomb) {
    if (attack.bombLevel !== defend.bombLevel) return attack.bombLevel > defend.bombLevel;
    // Same bomb level
    if (attack.type === 'straight_flush' && defend.type === 'straight_flush') {
      return attack.rank > defend.rank;
    }
    return attack.rank > defend.rank;
  }

  // Neither is bomb
  if (attack.type !== defend.type) return false;

  // Special handling for triple_with_two: kicker style must match
  if (attack.type === 'triple_with_two' && defend.type === 'triple_with_two') {
    const dHasKicker = defend.count > 3;
    const aHasKicker = attack.count > 3;
    if (dHasKicker && !aHasKicker) return false;
    if (!dHasKicker && aHasKicker) return false;
    return attack.rank > defend.rank;
  }

  // Special handling for airplane: tripleCount must match, kicker style must match
  if (attack.type === 'airplane' && defend.type === 'airplane') {
    if (attack.tripleCount !== defend.tripleCount) return false;
    const dHasKicker = defend.count > defend.tripleCount * 3;
    const aHasKicker = attack.count > attack.tripleCount * 3;
    if (dHasKicker && !aHasKicker) return false;
    if (!dHasKicker && aHasKicker) return false;
    return attack.rank > defend.rank;
  }

  if (attack.count !== defend.count) return false;
  return attack.rank > defend.rank;
}

// ============= RECOMMENDATION ALGORITHM =============

// Enhancement #1: Build all candidates sorted for cycling
function buildRecommendCandidates(hand, opponentType) {
  if (!opponentType) {
    // No opponent: cycle through all playable types: singles, pairs, triples, bombs
    const allPlays = enumerateAllPlays(hand);
    const validPlays = [];
    for (const play of allPlays) {
      const ht = detectHandType(play);
      if (ht) {
        validPlays.push({ cards: play, handType: ht });
      }
    }
    // Deduplicate by card IDs
    const seen = new Set();
    const unique = [];
    for (const p of validPlays) {
      const key = p.cards.map(c => c.id).sort().join(',');
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(p);
      }
    }
    // Sort: by type order (single, pair, triple, straight, double_seq, then bombs), then by rank asc
    const typeOrder = { single: 0, pair: 1, triple: 2, triple_with_two: 3, airplane: 4, straight: 5, double_seq: 6 };
    unique.sort((a, b) => {
      const aIsBomb = a.handType.bombLevel != null;
      const bIsBomb = b.handType.bombLevel != null;
      if (aIsBomb !== bIsBomb) return aIsBomb ? 1 : -1;
      if (aIsBomb && bIsBomb) {
        if (a.handType.bombLevel !== b.handType.bombLevel) return a.handType.bombLevel - b.handType.bombLevel;
        return a.handType.rank - b.handType.rank;
      }
      const aOrder = typeOrder[a.handType.type] !== undefined ? typeOrder[a.handType.type] : 5;
      const bOrder = typeOrder[b.handType.type] !== undefined ? typeOrder[b.handType.type] : 5;
      if (aOrder !== bOrder) return aOrder - bOrder;
      if (a.handType.count !== b.handType.count) return a.handType.count - b.handType.count;
      return a.handType.rank - b.handType.rank;
    });
    return unique;
  }

  // With opponent: find all plays that beat opponent
  const allPlays = enumerateAllPlays(hand);
  const candidates = [];
  for (const play of allPlays) {
    const ht = detectHandType(play);
    if (ht && canBeat(ht, opponentType)) {
      candidates.push({ cards: play, handType: ht });
    }
  }

  // Deduplicate
  const seen = new Set();
  const unique = [];
  for (const p of candidates) {
    const key = p.cards.map(c => c.id).sort().join(',');
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(p);
    }
  }

  // Sort: non-bombs first (rank asc), then bombs (bombLevel asc, rank asc)
  unique.sort((a, b) => {
    const aIsBomb = a.handType.bombLevel != null;
    const bIsBomb = b.handType.bombLevel != null;
    if (aIsBomb !== bIsBomb) return aIsBomb ? 1 : -1;
    if (aIsBomb && bIsBomb) {
      if (a.handType.bombLevel !== b.handType.bombLevel) return a.handType.bombLevel - b.handType.bombLevel;
      return a.handType.rank - b.handType.rank;
    }
    return a.handType.rank - b.handType.rank;
  });

  return unique;
}

function buildSelectionRecommendCandidates(hand, opponentType, selIndices) {
  const selectedCards = Array.from(selIndices).map(i => hand[i]);
  const selectedIds = new Set(selectedCards.map(c => c.id));

  const allPlays = enumerateAllPlays(hand);
  const candidates = [];

  for (const play of allPlays) {
    const playIds = new Set(play.map(c => c.id));
    // Play must contain ALL selected cards
    let containsAll = true;
    for (const id of selectedIds) {
      if (!playIds.has(id)) { containsAll = false; break; }
    }
    if (!containsAll) continue;
    // Must include at least one additional card beyond the selection
    if (play.length <= selectedCards.length) continue;

    const ht = detectHandType(play);
    if (!ht) continue;

    if (opponentType) {
      if (!canBeat(ht, opponentType)) continue;
    }

    candidates.push({ cards: play, handType: ht });
  }

  // Deduplicate
  const seen = new Set();
  const unique = [];
  for (const p of candidates) {
    const key = p.cards.map(c => c.id).sort().join(',');
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(p);
    }
  }

  // Sort: non-bombs first (rank asc), then bombs (bombLevel asc, rank asc)
  unique.sort((a, b) => {
    const aIsBomb = a.handType.bombLevel != null;
    const bIsBomb = b.handType.bombLevel != null;
    if (aIsBomb !== bIsBomb) return aIsBomb ? 1 : -1;
    if (aIsBomb && bIsBomb) {
      if (a.handType.bombLevel !== b.handType.bombLevel) return a.handType.bombLevel - b.handType.bombLevel;
      return a.handType.rank - b.handType.rank;
    }
    return a.handType.rank - b.handType.rank;
  });

  return unique;
}

function enumerateAllPlays(hand) {
  const plays = [];

  // Group by rank (for combo rank value)
  const rankGroups = {};
  for (const c of hand) {
    const key = c.rank;
    if (!rankGroups[key]) rankGroups[key] = [];
    rankGroups[key].push(c);
  }

  // Singles
  for (const c of hand) {
    plays.push([c]);
  }

  // Pairs (including joker pairs)
  for (const [rank, group] of Object.entries(rankGroups)) {
    if (group.length >= 2) {
      // Generate all C(n,2) pairs
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          plays.push([group[i], group[j]]);
        }
      }
    }
  }

  // Triples
  for (const [rank, group] of Object.entries(rankGroups)) {
    if (group.length >= 3) {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          for (let k = j + 1; k < group.length; k++) {
            plays.push([group[i], group[j], group[k]]);
          }
        }
      }
    }
  }

  // Bombs (4+ same rank, not jokers)
  for (const [rank, group] of Object.entries(rankGroups)) {
    if (rank === 'joker_small' || rank === 'joker_big') continue;
    for (let size = 4; size <= group.length; size++) {
      // Generate C(n, size) combinations
      const combos = combinations(group, size);
      for (const combo of combos) {
        plays.push(combo);
      }
    }
  }

  // Triple with two (三带二): 3 of a rank + any 2 other cards
  for (const [rank, group] of Object.entries(rankGroups)) {
    if (group.length >= 3) {
      const tripleCombos = combinations(group, 3);
      // Collect all other cards not in this rank
      const others = hand.filter(c => c.rank !== rank);
      if (others.length >= 2) {
        const pairCombos = combinations(others, 2);
        for (const triple of tripleCombos) {
          for (const pair of pairCombos) {
            plays.push([...triple, ...pair]);
          }
        }
      }
    }
  }

  // Straights (5+ consecutive, normal ordering 3-A)
  for (let len = 5; len <= 12; len++) {
    for (let start = 0; start <= 11 - len + 1; start++) {
      const needed = [];
      let possible = true;
      for (let i = 0; i < len; i++) {
        const rv = start + i;
        const rankStr = VALUE_TO_RANK[rv];
        if (!rankStr || !rankGroups[rankStr] || rankGroups[rankStr].length === 0) {
          possible = false;
          break;
        }
        needed.push(rankGroups[rankStr]);
      }
      if (possible) {
        // Take first card from each rank group
        plays.push(needed.map(g => g[0]));
      }
    }
  }
  // Straights (wrap ordering A-low: A,2,3,...,K)
  for (let len = 5; len <= 12; len++) {
    for (let wrapStart = -2; wrapStart <= 10 - len + 1; wrapStart++) {
      // Only enumerate if this range includes A or 2 (otherwise already covered by normal)
      if (wrapStart > 0) continue;
      const needed = [];
      let possible = true;
      for (let i = 0; i < len; i++) {
        const wv = wrapStart + i;
        const rankStr = WRAP_VALUE_TO_RANK[wv];
        if (!rankStr || !rankGroups[rankStr] || rankGroups[rankStr].length === 0) {
          possible = false;
          break;
        }
        needed.push(rankGroups[rankStr]);
      }
      if (possible) {
        plays.push(needed.map(g => g[0]));
      }
    }
  }

  // Double sequences (2+ consecutive pairs, normal ordering 3-A)
  for (let pairCount = 2; pairCount <= 12; pairCount++) {
    for (let start = 0; start <= 11 - pairCount + 1; start++) {
      const needed = [];
      let possible = true;
      for (let i = 0; i < pairCount; i++) {
        const rv = start + i;
        const rankStr = VALUE_TO_RANK[rv];
        if (!rankStr || !rankGroups[rankStr] || rankGroups[rankStr].length < 2) {
          possible = false;
          break;
        }
        needed.push(rankGroups[rankStr]);
      }
      if (possible) {
        const play = [];
        for (const g of needed) {
          play.push(g[0], g[1]);
        }
        plays.push(play);
      }
    }
  }
  // Double sequences (wrap ordering A-low: A,2,3,...,K)
  for (let pairCount = 2; pairCount <= 12; pairCount++) {
    for (let wrapStart = -2; wrapStart <= 10 - pairCount + 1; wrapStart++) {
      if (wrapStart > 0) continue;
      const needed = [];
      let possible = true;
      for (let i = 0; i < pairCount; i++) {
        const wv = wrapStart + i;
        const rankStr = WRAP_VALUE_TO_RANK[wv];
        if (!rankStr || !rankGroups[rankStr] || rankGroups[rankStr].length < 2) {
          possible = false;
          break;
        }
        needed.push(rankGroups[rankStr]);
      }
      if (possible) {
        const play = [];
        for (const g of needed) {
          play.push(g[0], g[1]);
        }
        plays.push(play);
      }
    }
  }

  // Straight flushes (5+ same suit consecutive, dual ordering)
  const suitGroups = {};
  const suitRankGroups = {}; // grouped by suit and rank string
  for (const c of hand) {
    if (c.isJoker) continue;
    if (!suitGroups[c.suit]) suitGroups[c.suit] = {};
    if (!suitRankGroups[c.suit]) suitRankGroups[c.suit] = {};
    const rv = RANK_VALUES[c.rank];
    if (rv >= 0 && rv <= 12) {
      if (!suitGroups[c.suit][rv]) suitGroups[c.suit][rv] = [];
      suitGroups[c.suit][rv].push(c);
      if (!suitRankGroups[c.suit][c.rank]) suitRankGroups[c.suit][c.rank] = [];
      suitRankGroups[c.suit][c.rank].push(c);
    }
  }
  for (const [suit, rvMap] of Object.entries(suitGroups)) {
    // Normal ordering: 3(0) to A(11)
    for (let len = 5; len <= 12; len++) {
      for (let start = 0; start <= 11 - len + 1; start++) {
        let possible = true;
        const cards = [];
        for (let i = 0; i < len; i++) {
          const rv = start + i;
          if (!rvMap[rv] || rvMap[rv].length === 0) {
            possible = false;
            break;
          }
          cards.push(rvMap[rv][0]);
        }
        if (possible) {
          plays.push(cards);
        }
      }
    }
    // Wrap ordering: A(-2),2(-1),3(0),...,K(10)
    const sRankMap = suitRankGroups[suit];
    for (let len = 5; len <= 12; len++) {
      for (let wrapStart = -2; wrapStart <= 10 - len + 1; wrapStart++) {
        if (wrapStart > 0) continue;
        let possible = true;
        const cards = [];
        for (let i = 0; i < len; i++) {
          const wv = wrapStart + i;
          const rankStr = WRAP_VALUE_TO_RANK[wv];
          if (!rankStr || !sRankMap[rankStr] || sRankMap[rankStr].length === 0) {
            possible = false;
            break;
          }
          cards.push(sRankMap[rankStr][0]);
        }
        if (possible) {
          plays.push(cards);
        }
      }
    }
  }

  // Airplanes: 2+ consecutive triples (A-A wrap range) + optional n*2 kickers
  const tripleRankValues = [];
  for (const [rank, group] of Object.entries(rankGroups)) {
    if (rank === 'joker_small' || rank === 'joker_big') continue;
    const rv = RANK_VALUES[rank];
    if (rv >= 0 && rv <= 12 && group.length >= 3) {
      tripleRankValues.push(rv);
    }
  }

  // Use dual ordering to find consecutive runs
  const airplaneRuns = findConsecutiveTripleRuns(tripleRankValues);

  for (const run of airplaneRuns) {
    for (let runLen = 2; runLen <= run.length; runLen++) {
      for (let startIdx = 0; startIdx <= run.length - runLen; startIdx++) {
        const tripleVals = run.slice(startIdx, startIdx + runLen);

        // Build the triple cards (pick 3 from each rank)
        const tripleCards = [];
        const tripleRankSet = new Set();
        for (let j = 0; j < runLen; j++) {
          const rv = tripleVals[j];
          const rankStr = VALUE_TO_RANK[rv];
          tripleRankSet.add(rankStr);
          const group = rankGroups[rankStr];
          tripleCards.push(group[0], group[1], group[2]);
        }

        // Option 1: No kickers
        plays.push([...tripleCards]);

        // Option 2: n*2 kickers (pick smallest available cards)
        const kickerCount = runLen * 2;
        const others = hand.filter(c => !tripleRankSet.has(c.rank));
        if (others.length >= kickerCount) {
          const sortedOthers = sortHand(others);
          const kickers = sortedOthers.slice(0, kickerCount);
          plays.push([...tripleCards, ...kickers]);
        }
      }
    }
  }

  // Six jokers
  const jokers = hand.filter(c => c.isJoker);
  if (jokers.length >= 6) {
    plays.push(jokers.slice(0, 6));
  }

  // Three heart 5
  const heart5s = hand.filter(c => c.isRedHeart5);
  if (heart5s.length === 3) {
    plays.push(heart5s.slice(0, 3));
  }

  return plays;
}

function combinations(arr, k) {
  const result = [];
  function helper(start, combo) {
    if (combo.length === k) {
      result.push(combo.slice());
      return;
    }
    for (let i = start; i < arr.length; i++) {
      combo.push(arr[i]);
      helper(i + 1, combo);
      combo.pop();
    }
  }
  helper(0, []);
  return result;
}

// ============= ENHANCEMENT #5: STRAIGHT FLUSH DETECTION =============

function detectStraightFlushes(hand) {
  // Returns all possible 5+ card straight flushes from current hand
  const results = [];
  const suitGroups = {};
  const suitRankGroups = {};
  for (const c of hand) {
    if (c.isJoker) continue;
    const rv = RANK_VALUES[c.rank];
    if (rv < 0 || rv > 12) continue;
    if (!suitGroups[c.suit]) suitGroups[c.suit] = {};
    if (!suitGroups[c.suit][rv]) suitGroups[c.suit][rv] = [];
    suitGroups[c.suit][rv].push(c);
    if (!suitRankGroups[c.suit]) suitRankGroups[c.suit] = {};
    if (!suitRankGroups[c.suit][c.rank]) suitRankGroups[c.suit][c.rank] = [];
    suitRankGroups[c.suit][c.rank].push(c);
  }

  for (const [suit, rvMap] of Object.entries(suitGroups)) {
    // Normal ordering: find runs in 0-11 range only (3 to A, no 2)
    const normalRvs = Object.keys(rvMap).map(Number).filter(v => v >= 0 && v <= 11).sort((a, b) => a - b);
    let runStart = 0;
    while (runStart < normalRvs.length) {
      let runEnd = runStart;
      while (runEnd + 1 < normalRvs.length && normalRvs[runEnd + 1] === normalRvs[runEnd] + 1) {
        runEnd++;
      }
      const runLength = runEnd - runStart + 1;
      if (runLength >= 5) {
        for (let len = 5; len <= runLength; len++) {
          for (let s = runStart; s + len - 1 <= runEnd; s++) {
            const cards = [];
            for (let i = s; i < s + len; i++) {
              cards.push(rvMap[normalRvs[i]][0]);
            }
            results.push({
              suit: suit,
              cards: cards,
              startRank: VALUE_TO_RANK[normalRvs[s]],
              endRank: VALUE_TO_RANK[normalRvs[s + len - 1]],
              length: len
            });
          }
        }
      }
      runStart = runEnd + 1;
    }

    // Wrap ordering: A(-2),2(-1),3(0),...,K(10)
    const sRankMap = suitRankGroups[suit];
    const availableWrapVals = [];
    for (const [rank, wv] of Object.entries(WRAP_RANK_VALUES)) {
      if (sRankMap[rank] && sRankMap[rank].length > 0) {
        availableWrapVals.push(wv);
      }
    }
    availableWrapVals.sort((a, b) => a - b);
    let wRunStart = 0;
    while (wRunStart < availableWrapVals.length) {
      let wRunEnd = wRunStart;
      while (wRunEnd + 1 < availableWrapVals.length && availableWrapVals[wRunEnd + 1] === availableWrapVals[wRunEnd] + 1) {
        wRunEnd++;
      }
      const wRunLength = wRunEnd - wRunStart + 1;
      if (wRunLength >= 5) {
        for (let len = 5; len <= wRunLength; len++) {
          for (let s = wRunStart; s + len - 1 <= wRunEnd; s++) {
            const startWv = availableWrapVals[s];
            const endWv = availableWrapVals[s + len - 1];
            // Only include if this run actually uses A or 2 (wv <= -1), otherwise it duplicates normal
            if (startWv > 0) continue;
            const cards = [];
            for (let i = s; i < s + len; i++) {
              const wv = availableWrapVals[i];
              const rankStr = WRAP_VALUE_TO_RANK[wv];
              cards.push(sRankMap[rankStr][0]);
            }
            results.push({
              suit: suit,
              cards: cards,
              startRank: WRAP_VALUE_TO_RANK[startWv],
              endRank: WRAP_VALUE_TO_RANK[endWv],
              length: len
            });
          }
        }
      }
      wRunStart = wRunEnd + 1;
    }
  }

  // Sort: prefer longer ones, then by suit, then by start rank
  results.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    if (a.suit !== b.suit) return SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
    return RANK_VALUES[a.startRank] - RANK_VALUES[b.startRank];
  });

  // Deduplicate: only keep unique card sets
  const seen = new Set();
  const unique = [];
  for (const sf of results) {
    const key = sf.cards.map(c => c.id).sort().join(',');
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(sf);
    }
  }

  return unique;
}

return {
  SUITS, SUIT_SYMBOLS, SUIT_COLORS, RANKS, ALL_RANKS, RANK_VALUES, VALUE_TO_RANK,
  WRAP_RANK_VALUES, WRAP_VALUE_TO_RANK, DISPLAY_MAP, HAND_TYPE_NAMES,
  createDeck, shuffle, getSingleCardValue, getComboRankValue, sortHand, getSortValue,
  detectHandType, checkStraightFlush, checkBomb, checkDoubleSeq, checkStraight,
  checkTriple, checkPair, checkTripleWithTwo, checkTripleWithTwoRelaxed,
  findConsecutiveTripleRuns, checkAirplane, checkAirplaneRelaxed,
  canBeat, buildRecommendCandidates, buildSelectionRecommendCandidates,
  enumerateAllPlays, combinations, detectStraightFlushes
};

});
