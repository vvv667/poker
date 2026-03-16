const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const GameLogic = require('../src/game-logic.js');

// ============= HELPERS =============

function makeCard(rank, suit, opts = {}) {
  const deckIndex = opts.deckIndex || 0;
  const isJoker = rank === 'joker_small' || rank === 'joker_big';
  return {
    id: 'd' + deckIndex + '-' + (isJoker ? rank : suit + '-' + rank),
    suit: isJoker ? null : suit,
    rank: rank,
    deckIndex: deckIndex,
    display: GameLogic.DISPLAY_MAP[rank],
    isJoker: isJoker,
    isRedHeart5: suit === 'heart' && rank === '5'
  };
}

function makeCards(specs) {
  // specs: array of [rank, suit] or [rank, suit, {deckIndex}]
  return specs.map(s => makeCard(s[0], s[1], s[2] || {}));
}

// ============= TESTS =============

describe('createDeck', () => {
  it('should return 162 cards total', () => {
    const deck = GameLogic.createDeck();
    assert.equal(deck.length, 162);
  });

  it('should contain 6 jokers', () => {
    const deck = GameLogic.createDeck();
    const jokers = deck.filter(c => c.isJoker);
    assert.equal(jokers.length, 6);
  });

  it('should have correct suit distribution (3 decks x 4 suits x 13 ranks = 156 non-joker cards)', () => {
    const deck = GameLogic.createDeck();
    const nonJokers = deck.filter(c => !c.isJoker);
    assert.equal(nonJokers.length, 156);

    // Each suit should have 3 * 13 = 39 cards
    for (const suit of GameLogic.SUITS) {
      const suitCards = nonJokers.filter(c => c.suit === suit);
      assert.equal(suitCards.length, 39, `Expected 39 cards for suit ${suit}`);
    }
  });

  it('should have 3 small jokers and 3 big jokers', () => {
    const deck = GameLogic.createDeck();
    const smallJokers = deck.filter(c => c.rank === 'joker_small');
    const bigJokers = deck.filter(c => c.rank === 'joker_big');
    assert.equal(smallJokers.length, 3);
    assert.equal(bigJokers.length, 3);
  });

  it('should mark heart 5 cards as isRedHeart5', () => {
    const deck = GameLogic.createDeck();
    const heart5s = deck.filter(c => c.isRedHeart5);
    assert.equal(heart5s.length, 3);
    heart5s.forEach(c => {
      assert.equal(c.suit, 'heart');
      assert.equal(c.rank, '5');
    });
  });
});

describe('shuffle', () => {
  it('should return an array of the same length', () => {
    const deck = GameLogic.createDeck();
    const shuffled = GameLogic.shuffle(deck);
    assert.equal(shuffled.length, deck.length);
  });

  it('should not modify the original array', () => {
    const deck = GameLogic.createDeck();
    const originalIds = deck.map(c => c.id);
    GameLogic.shuffle(deck);
    const afterIds = deck.map(c => c.id);
    assert.deepEqual(afterIds, originalIds);
  });

  it('should contain exactlythe same cards', () => {
    const deck = GameLogic.createDeck();
    const shuffled = GameLogic.shuffle(deck);
    const deckIds = deck.map(c => c.id).sort();
    const shuffledIds = shuffled.map(c => c.id).sort();
    assert.deepEqual(shuffledIds, deckIds);
  });
});

describe('sortHand', () => {
  it('should sort cards by rank value ascending', () => {
    const cards = makeCards([
      ['A', 'spade'],
      ['3', 'heart'],
      ['K', 'diamond'],
      ['5', 'club']
    ]);
    const sorted = GameLogic.sortHand(cards);
    assert.equal(sorted[0].rank, '3');
    assert.equal(sorted[1].rank, '5');
    assert.equal(sorted[2].rank, 'K');
    assert.equal(sorted[3].rank, 'A');
  });

  it('should sort same rank by suit order (spade, heart, diamond, club)', () => {
    const cards = makeCards([
      ['7', 'club'],
      ['7', 'spade'],
      ['7', 'diamond'],
      ['7', 'heart']
    ]);
    const sorted = GameLogic.sortHand(cards);
    assert.equal(sorted[0].suit, 'spade');
    assert.equal(sorted[1].suit, 'heart');
    assert.equal(sorted[2].suit, 'diamond');
    assert.equal(sorted[3].suit, 'club');
  });

  it('should not modify the original array', () => {
    const cards = makeCards([['A', 'spade'], ['3', 'heart']]);
    const original = cards.slice();
    GameLogic.sortHand(cards);
    assert.equal(cards[0].rank, original[0].rank);
    assert.equal(cards[1].rank, original[1].rank);
  });

  it('should place jokers at the end', () => {
    const cards = [
      makeCard('joker_small', null),
      makeCard('3', 'spade'),
      makeCard('joker_big', null)
    ];
    const sorted = GameLogic.sortHand(cards);
    assert.equal(sorted[0].rank, '3');
    assert.equal(sorted[1].rank, 'joker_small');
    assert.equal(sorted[2].rank, 'joker_big');
  });
});

describe('detectHandType — single', () => {
  it('should detect a single card', () => {
    const cards = makeCards([['7', 'spade']]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'single');
    assert.equal(result.rank, GameLogic.RANK_VALUES['7']);
    assert.equal(result.count, 1);
    assert.equal(result.bombLevel, null);
  });

  it('should give red heart 5 the highest single rank value (15)', () => {
    const cards = makeCards([['5', 'heart']]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'single');
    assert.equal(result.rank, 15);
  });

  it('should give big joker rank 14', () => {
    const cards = [makeCard('joker_big', null)];
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'single');
    assert.equal(result.rank, 14);
  });
});

describe('detectHandType — pair', () => {
  it('should detect a valid pair', () => {
    const cards = makeCards([['8', 'spade'], ['8', 'heart']]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'pair');
    assert.equal(result.rank, GameLogic.RANK_VALUES['8']);
    assert.equal(result.count, 2);
  });

  it('should return null for two cards of different rank', () => {
    const cards = makeCards([['8', 'spade'], ['9', 'heart']]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result, null);
  });

  it('should detect a joker pair', () => {
    const cards = [
      makeCard('joker_small', null, { deckIndex: 0 }),
      makeCard('joker_small', null, { deckIndex: 1 })
    ];
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'pair');
  });
});

describe('detectHandType — triple', () => {
  it('should detect three cards of the same rank', () => {
    const cards = makeCards([
      ['K', 'spade'],
      ['K', 'heart'],
      ['K', 'diamond']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'triple');
    assert.equal(result.rank, GameLogic.RANK_VALUES['K']);
    assert.equal(result.count, 3);
  });

  it('should return null for three different ranks', () => {
    const cards = makeCards([
      ['K', 'spade'],
      ['Q', 'heart'],
      ['J', 'diamond']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result, null);
  });
});

describe('detectHandType — triple_with_two', () => {
  it('should detect 3 of a kind + 2 kickers (5 cards)', () => {
    const cards = makeCards([
      ['9', 'spade'],
      ['9', 'heart'],
      ['9', 'diamond'],
      ['3', 'club'],
      ['4', 'heart']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'triple_with_two');
    assert.equal(result.rank, GameLogic.RANK_VALUES['9']);
    assert.equal(result.count, 5);
    assert.equal(result.bombLevel, null);
  });

  it('should detect triple_with_two when kickers form a pair', () => {
    const cards = makeCards([
      ['J', 'spade'],
      ['J', 'heart'],
      ['J', 'diamond'],
      ['5', 'spade'],
      ['5', 'club']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'triple_with_two');
    assert.equal(result.rank, GameLogic.RANK_VALUES['J']);
  });
});

describe('detectHandType — bomb', () => {
  it('should detect a 4-card bomb', () => {
    const cards = makeCards([
      ['7', 'spade'],
      ['7', 'heart'],
      ['7', 'diamond'],
      ['7', 'club']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'bomb');
    assert.equal(result.rank, GameLogic.RANK_VALUES['7']);
    assert.equal(result.bombLevel, 4);
  });

  it('should detect a 5-card bomb with bombLevel 5', () => {
    const cards = makeCards([
      ['7', 'spade'],
      ['7', 'heart'],
      ['7', 'diamond'],
      ['7', 'club'],
      ['7', 'spade', { deckIndex: 1 }]
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'bomb');
    assert.equal(result.bombLevel, 5);
  });

  it('should detect a 6-card bomb with bombLevel 6', () => {
    const cards = makeCards([
      ['7', 'spade'],
      ['7', 'heart'],
      ['7', 'diamond'],
      ['7', 'club'],
      ['7', 'spade', { deckIndex: 1 }],
      ['7', 'heart', { deckIndex: 1 }]
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'bomb');
    assert.equal(result.bombLevel, 6);
  });

  it('should not detect jokers as a bomb', () => {
    const cards = [
      makeCard('joker_small', null, { deckIndex: 0 }),
      makeCard('joker_small', null, { deckIndex: 1 }),
      makeCard('joker_small', null, { deckIndex: 2 }),
      makeCard('joker_big', null, { deckIndex: 0 })
    ];
    const result = GameLogic.detectHandType(cards);
    // Should not be detected as bomb (jokers mixed)
    assert.equal(result, null);
  });
});

describe('detectHandType — straight', () => {
  it('should detect a normal straight (3-4-5-6-7)', () => {
    const cards = makeCards([
      ['3', 'spade'],
      ['4', 'heart'],
      ['5', 'diamond'],
      ['6', 'club'],
      ['7', 'spade']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'straight');
    assert.equal(result.rank, GameLogic.RANK_VALUES['7']);
    assert.equal(result.count, 5);
    assert.equal(result.bombLevel, null);
  });

  it('should detect an A-high straight (10-J-Q-K-A)', () => {
    const cards = makeCards([
      ['10', 'spade'],
      ['J', 'heart'],
      ['Q', 'diamond'],
      ['K', 'club'],
      ['A', 'spade']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'straight');
    assert.equal(result.rank, GameLogic.RANK_VALUES['A']);
  });

  it('should not detect J-Q-K-A-2 as a normal straight (2 not allowed in normal range)', () => {
    // J-Q-K-A-2: In normal ordering, 2 has value 12 which is > 11.
    // In wrap ordering, this is J(8),Q(9),K(10),A(-2),2(-1) which is not consecutive.
    // So it should NOT be a valid straight.
    const cards = makeCards([
      ['J', 'spade'],
      ['Q', 'heart'],
      ['K', 'diamond'],
      ['A', 'club'],
      ['2', 'spade']
    ]);
    const result = GameLogic.detectHandType(cards);
    // Not a straight because J,Q,K,A,2 is not consecutive in either ordering
    assert.equal(result === null || result.type !== 'straight', true);
  });

  it('should detect a wrap-around straight (A-2-3-4-5)', () => {
    const cards = makeCards([
      ['A', 'spade'],
      ['2', 'heart'],
      ['3', 'diamond'],
      ['4', 'club'],
      ['5', 'spade']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'straight');
    // In wrap ordering: A=-2,2=-1,3=0,4=1,5=2 => rank = max wrap val = 2
    assert.equal(result.rank, 2);
  });
});

describe('detectHandType — double_seq', () => {
  it('should detect a double sequence (3-3-4-4-5-5)', () => {
    const cards = makeCards([
      ['3', 'spade'],
      ['3', 'heart'],
      ['4', 'diamond'],
      ['4', 'club'],
      ['5', 'spade'],
      ['5', 'heart']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'double_seq');
    assert.equal(result.rank, GameLogic.RANK_VALUES['5']);
    assert.equal(result.count, 6);
    assert.equal(result.bombLevel, null);
  });

  it('should not detect non-consecutive pairs as double_seq', () => {
    const cards = makeCards([
      ['3', 'spade'],
      ['3', 'heart'],
      ['5', 'diamond'],
      ['5', 'club']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result, null);
  });

  it('should detect a longer double sequence (8-8-9-9-10-10-J-J)', () => {
    const cards = makeCards([
      ['8', 'spade'],
      ['8', 'heart'],
      ['9', 'diamond'],
      ['9', 'club'],
      ['10', 'spade'],
      ['10', 'heart'],
      ['J', 'diamond'],
      ['J', 'club']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'double_seq');
    assert.equal(result.rank, GameLogic.RANK_VALUES['J']);
    assert.equal(result.count, 8);
  });
});

describe('detectHandType — straight_flush', () => {
  it('should detect a straight flush (same suit, 5 consecutive)', () => {
    const cards = makeCards([
      ['3', 'heart'],
      ['4', 'heart'],
      ['5', 'heart'],
      ['6', 'heart'],
      ['7', 'heart']
    ]);
    // Note: heart 5 is isRedHeart5, but straight flush checks suit not isRedHeart5
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'straight_flush');
    assert.equal(result.rank, GameLogic.RANK_VALUES['7']);
    assert.equal(result.bombLevel, 98);
  });

  it('should not detect mixed suits as straight flush', () => {
    const cards = makeCards([
      ['3', 'heart'],
      ['4', 'spade'],
      ['5', 'heart'],
      ['6', 'heart'],
      ['7', 'heart']
    ]);
    const result = GameLogic.detectHandType(cards);
    // Should be a straight, not a straight flush
    assert.notEqual(result, null);
    assert.notEqual(result.type, 'straight_flush');
  });

  it('should detect a longer straight flush (6 cards)', () => {
    const cards = makeCards([
      ['8', 'spade'],
      ['9', 'spade'],
      ['10', 'spade'],
      ['J', 'spade'],
      ['Q', 'spade'],
      ['K', 'spade']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'straight_flush');
    assert.equal(result.count, 6);
    assert.equal(result.bombLevel, 98);
  });
});

describe('detectHandType — airplane', () => {
  it('should detect airplane without kickers (333-444)', () => {
    const cards = makeCards([
      ['3', 'spade'],
      ['3', 'heart'],
      ['3', 'diamond'],
      ['4', 'spade'],
      ['4', 'heart'],
      ['4', 'diamond']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'airplane');
    assert.equal(result.rank, GameLogic.RANK_VALUES['4']);
    assert.equal(result.tripleCount, 2);
    assert.equal(result.bombLevel, null);
  });

  it('should detect airplane with kickers (333-444 + XX + YY)', () => {
    const cards = makeCards([
      ['3', 'spade'],
      ['3', 'heart'],
      ['3', 'diamond'],
      ['4', 'spade'],
      ['4', 'heart'],
      ['4', 'diamond'],
      ['7', 'club'],
      ['7', 'heart'],
      ['8', 'spade'],
      ['8', 'heart']
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'airplane');
    assert.equal(result.tripleCount, 2);
    assert.equal(result.count, 10);
  });

  it('should not detect airplane with wrong kicker count', () => {
    // 2 triples need 0 or 4 kickers, not 1
    const cards = makeCards([
      ['3', 'spade'],
      ['3', 'heart'],
      ['3', 'diamond'],
      ['4', 'spade'],
      ['4', 'heart'],
      ['4', 'diamond'],
      ['7', 'club']
    ]);
    const result = GameLogic.detectHandType(cards);
    // 7 cards: 2 triples(6 cards) + 1 kicker, not valid airplane (needs 0 or 4)
    assert.equal(result, null);
  });
});

describe('detectHandType — six_jokers', () => {
  it('should detect 6 jokers as six_jokers bomb with bombLevel 99', () => {
    const cards = [
      makeCard('joker_small', null, { deckIndex: 0 }),
      makeCard('joker_big', null, { deckIndex: 0 }),
      makeCard('joker_small', null, { deckIndex: 1 }),
      makeCard('joker_big', null, { deckIndex: 1 }),
      makeCard('joker_small', null, { deckIndex: 2 }),
      makeCard('joker_big', null, { deckIndex: 2 })
    ];
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'six_jokers');
    assert.equal(result.bombLevel, 99);
    assert.equal(result.count, 6);
  });
});

describe('detectHandType — three_heart5', () => {
  it('should detect 3 red heart 5s as three_heart5 bomb with bombLevel 100', () => {
    const cards = makeCards([
      ['5', 'heart', { deckIndex: 0 }],
      ['5', 'heart', { deckIndex: 1 }],
      ['5', 'heart', { deckIndex: 2 }]
    ]);
    const result = GameLogic.detectHandType(cards);
    assert.equal(result.type, 'three_heart5');
    assert.equal(result.bombLevel, 100);
    assert.equal(result.rank, 15);
    assert.equal(result.count, 3);
  });
});

describe('canBeat', () => {
  it('should return true when attacking single is higher rank', () => {
    const attack = { type: 'single', rank: 5, count: 1, bombLevel: null };
    const defend = { type: 'single', rank: 3, count: 1, bombLevel: null };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });

  it('should return false when attacking single is lower rank', () => {
    const attack = { type: 'single', rank: 3, count: 1, bombLevel: null };
    const defend = { type: 'single', rank: 5, count: 1, bombLevel: null };
    assert.equal(GameLogic.canBeat(attack, defend), false);
  });

  it('should return false when types differ and neither is bomb', () => {
    const attack = { type: 'pair', rank: 5, count: 2, bombLevel: null };
    const defend = { type: 'single', rank: 3, count: 1, bombLevel: null };
    assert.equal(GameLogic.canBeat(attack, defend), false);
  });

  it('should return true when bomb beats non-bomb', () => {
    const attack = { type: 'bomb', rank: 5, count: 4, bombLevel: 4 };
    const defend = { type: 'single', rank: 14, count: 1, bombLevel: null };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });

  it('should return false when non-bomb faces bomb', () => {
    const attack = { type: 'single', rank: 14, count: 1, bombLevel: null };
    const defend = { type: 'bomb', rank: 5, count: 4, bombLevel: 4 };
    assert.equal(GameLogic.canBeat(attack, defend), false);
  });

  it('should compare bomb levels when both are bombs', () => {
    const attack = { type: 'bomb', rank: 3, count: 5, bombLevel: 5 };
    const defend = { type: 'bomb', rank: 10, count: 4, bombLevel: 4 };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });

  it('should compare rank when bomb levels are equal', () => {
    const attack = { type: 'bomb', rank: 8, count: 4, bombLevel: 4 };
    const defend = { type: 'bomb', rank: 5, count: 4, bombLevel: 4 };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });

  it('should return false when same bomb level but lower rank', () => {
    const attack = { type: 'bomb', rank: 3, count: 4, bombLevel: 4 };
    const defend = { type: 'bomb', rank: 5, count: 4, bombLevel: 4 };
    assert.equal(GameLogic.canBeat(attack, defend), false);
  });

  it('three_heart5 always beats everything', () => {
    const attack = { type: 'three_heart5', rank: 15, count: 3, bombLevel: 100 };
    const defend = { type: 'six_jokers', rank: 14, count: 6, bombLevel: 99 };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });

  it('nothing can beat three_heart5', () => {
    const attack = { type: 'six_jokers', rank: 14, count: 6, bombLevel: 99 };
    const defend = { type: 'three_heart5', rank: 15, count: 3, bombLevel: 100 };
    assert.equal(GameLogic.canBeat(attack, defend), false);
  });

  it('straight_flush beats regular bomb', () => {
    const attack = { type: 'straight_flush', rank: 7, count: 5, bombLevel: 98 };
    const defend = { type: 'bomb', rank: 12, count: 6, bombLevel: 6 };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });

  it('six_jokers beats straight_flush', () => {
    const attack = { type: 'six_jokers', rank: 14, count: 6, bombLevel: 99 };
    const defend = { type: 'straight_flush', rank: 11, count: 5, bombLevel: 98 };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });

  it('should compare straight_flush rank when both are straight_flush', () => {
    const attack = { type: 'straight_flush', rank: 9, count: 5, bombLevel: 98 };
    const defend = { type: 'straight_flush', rank: 7, count: 5, bombLevel: 98 };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });

  it('should require same count for non-bomb same type', () => {
    const attack = { type: 'straight', rank: 7, count: 5, bombLevel: null };
    const defend = { type: 'straight', rank: 4, count: 6, bombLevel: null };
    assert.equal(GameLogic.canBeat(attack, defend), false);
  });

  it('should return false for null attack or defend', () => {
    assert.equal(GameLogic.canBeat(null, { type: 'single', rank: 3, count: 1, bombLevel: null }), false);
    assert.equal(GameLogic.canBeat({ type: 'single', rank: 3, count: 1, bombLevel: null }, null), false);
  });

  it('pairs: higher rank pair beats lower rank pair', () => {
    const attack = { type: 'pair', rank: GameLogic.RANK_VALUES['A'], count: 2, bombLevel: null };
    const defend = { type: 'pair', rank: GameLogic.RANK_VALUES['K'], count: 2, bombLevel: null };
    assert.equal(GameLogic.canBeat(attack, defend), true);
  });
});
