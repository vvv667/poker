# Poker Battle - Game Rules

## Introduction

Poker Battle is a multiplayer card game for 2-5 players. The game uses 3 standard decks of playing cards (including jokers) for a total of 162 cards. Players compete to be the first to play all their cards. The last player holding cards loses the round. The game features a rich hand-type system inspired by Chinese card games, with unique scoring mechanics, a dealer mode, and several special bomb types.

## Basic Rules

### Deck Composition

The game uses **3 standard decks**, totaling **162 cards**:

- Regular cards: 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A, 2 in 4 suits (Spade, Heart, Diamond, Club) -- 52 per deck, 156 total
- Jokers: Small Joker and Big Joker -- 2 per deck, 6 total

### Card Ranking

From lowest to highest: 3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A < 2 < Small Joker < Big Joker

Special card: The **Heart 5** is the strongest single card -- it beats Big Joker when played as a single.

### Dealing

Cards are dealt in a fixed pattern based on the number of players:

| Players | Cards per Player |
|---------|-----------------|
| 2 | 33, 33 |
| 3 | 33, 33, 32 |
| 4 | 33, 33, 32, 32 |
| 5 | 33, 33, 32, 32, 32 |

All 162 cards are distributed among the players (with 2-4 players, some cards are unused).

### Turn Order

- **Normal mode**: Player 1 leads the first play, then turns proceed in order
- **Dealer mode**: The dealer leads
- Play rotates in order. When a player plays and all others pass, that player wins the trick and leads the next round
- A player with the lead must play -- passing is not allowed
- Players who have emptied their hand are automatically skipped

## Hand Types

### Basic Hands

| Hand | Description | Example |
|------|-------------|---------|
| **Single** | Any single card | 5, K, Big Joker |
| **Pair** | Two cards of the same rank | 33, JJ, Small Joker + Small Joker |
| **Triple** | Three cards of the same rank | 444, KKK |
| **Triple with Two** | Three of a kind + any two cards | 444+37, KKK+Big Joker+Small Joker |

### Sequence Hands

| Hand | Description | Example |
|------|-------------|---------|
| **Straight** | 5+ cards with consecutive ranks (mixed suits) | 34567, 3456789 |
| **Double Sequence** | 2+ consecutive pairs | 3344, 334455 |
| **Airplane** | 2+ consecutive triples, optionally with 2 kicker cards per triple | 333444, 333444+56 |

**Sequence rules:**
- Straights and double sequences cover the range 3 through A (3-4-5-6-7-8-9-10-J-Q-K-A)
- **Wrap-around is supported**: A can connect low with 2 and 3, so A-2-3-4-5 is a valid straight
- 2 cannot appear in a non-wrap straight
- Airplane triples also support the A-2 wrap-around sequence

### Bombs

Bombs beat any non-bomb hand regardless of type or card count. Bombs are compared by level first, then by rank within the same level.

| Hand | Level | Description |
|------|-------|-------------|
| **Bomb (4 cards)** | 4 | 4 cards of the same rank |
| **Bomb (5 cards)** | 5 | 5 cards of the same rank (possible with 3 decks) |
| **Bomb (6+ cards)** | 6+ | More cards = higher level |
| **Straight Flush** | 98 | 5+ same-suit consecutive cards (supports A-2-3 wrap) |
| **Six Jokers** | 99 | All 6 jokers (3 Small + 3 Big) |
| **Three Heart 5s** | 100 | All 3 Heart 5s -- **the strongest hand in the game** |

**Bomb ranking:**
- Different levels: higher level wins
- Same level (regular bombs): higher rank wins
- Straight flushes: compare length first, then highest card rank
- Three Heart 5s > Six Jokers > Straight Flush > Regular Bomb

### Last-Play Relaxation

When a player can empty their hand in one play (final hand), the rules are relaxed:

- **Triple with Two**: may carry 0 or 1 kicker (i.e., 3 or 4 cards are valid)
- **Airplane**: may carry fewer kickers than the standard requirement

## Winning and Scoring

### Win Condition

The game continues until only **1 player** still holds cards. That player is the **loser** of the round. All other players who emptied their hand are winners. (The game ends when n-1 players have finished.)

### Scoring System

**Point-bearing cards:**

| Card | Points |
|------|--------|
| 5 (all suits) | 5 points |
| 10 (all suits) | 10 points |
| K (all suits) | 10 points |

**Scoring rules:**

- Points from cards played during each trick accumulate into a trick point pool
- When a trick ends (all other players pass), the winner of that trick collects all accumulated points
- When a player empties their hand, they automatically collect the current trick's accumulated points
- Final scores are tallied at the end of the game

## Game Modes

### Normal Mode

- All players have equal status
- Player 1 leads the first play
- No additional special rules

### Dealer Mode

Dealer mode adds a dealer mechanic and a hidden-teammate system:

**Dealer selection:**
- First game: the dealer is chosen randomly
- Subsequent games: the winner of the previous game becomes the new dealer

**Dealer privileges:**
- The dealer receives a bonus **Straight Flush Bomb card** (displayed as "J Straight Flush"). This single card plays as a straight-flush-level bomb (level 98)
- The dealer leads the first play

**Declaration phase:**
- After dealing, the game enters a declaration phase
- The dealer must declare a card (specific suit and rank) of which they hold exactly 2 copies
- After declaration, the server secretly notifies each non-dealer player whether they hold the matching card
- The player holding that card is the dealer's hidden teammate (only revealed to that player)
- After declaration, normal play begins

## Server Reference

### Technical Architecture

- **Backend**: Node.js HTTP server + WebSocket (using the `ws` library)
- **Frontend**: Plain HTML/CSS/JavaScript, served as static files by the server
- **Shared logic**: `game-logic.js` uses UMD module format, shared between server and client for hand-type detection

### Getting Started

```bash
# Install dependencies
npm install

# Start the server (default port 3000)
npm start

# Start with a custom port
PORT=8080 npm start
```

Open your browser to `http://localhost:3000` to enter the game.

### Port Configuration

- Default port: **3000**
- Override with the `PORT` environment variable, e.g., `PORT=8080 npm start`

### Room System

- Players join or create a room by entering a **room ID** (alphanumeric, up to 20 characters) and a **nickname** (up to 20 characters)
- When creating a room, the host can set the **max player count** (2-5), default is 5
- The room owner (first player to join) can start the game
- The game starts automatically when all players click Ready and there are at least 2 players
- The server supports up to 50 rooms and 100 simultaneous WebSocket connections

### Reconnection

- If a player disconnects during a game, their state (hand, score, etc.) is preserved
- A disconnected player's turns are automatically passed
- Reconnect using the **same nickname and room ID** to restore the session
- All online players can vote to end the game early
- Rooms where all players have disconnected are cleaned up after 5 minutes

### Vote to End

During a game, players can vote to end it. When all **online** players have voted, the game ends immediately.

### Restart

After a game ends, all online players can vote to restart. When unanimously agreed, the room returns to the waiting state for a new game.

### Deployment

Use the `cicd/pack.sh` script to create a self-extracting deployment script (`deploy-all.sh`) for one-step deployment to a Linux server:

```bash
# Pack
bash cicd/pack.sh

# Deploy on server
bash deploy-all.sh

# Deploy with a custom port
PORT=8080 bash deploy-all.sh
```
