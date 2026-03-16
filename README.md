# Poker Battle

A real-time multiplayer card game built with Node.js and WebSocket. 2-5 players compete to empty their hand first using a rich set of hand types including straights, bombs, and special combos. Features room-based matchmaking, reconnection support, and two game modes.

**扑克对战** -- 基于 WebSocket 的多人实时扑克牌对战游戏。2-5 名玩家使用 3 副扑克牌（162 张）进行对战，支持丰富的牌型系统（顺子、炸弹、同花顺、飞机等），包含房间系统、断线重连和坐庄模式。

## Features

- **2-5 player** real-time multiplayer via WebSocket
- **3-deck system** (162 cards) with unique hand types: singles, pairs, triples, straights, double sequences, airplanes, bombs, straight flushes, six-joker bomb, and three-Heart-5 bomb
- **Wrap-around straights**: A-2-3-4-5 and similar sequences are valid
- **Scoring system**: 5s are worth 5 points; 10s and Ks are worth 10 points each
- **Two game modes**: Normal mode and Dealer mode (with hidden teammate mechanic)
- **Room system** with configurable player count and ready-up flow
- **Reconnection support**: resume your game after a disconnect
- **Vote to end / restart**: democratic game flow control
- **Single-command deployment** via self-extracting script

## Quick Start

```bash
npm install
npm start
# Open http://localhost:3000
```

To use a custom port:

```bash
PORT=8080 npm start
```

## Project Structure

```
poker/
├── src/
│   ├── client/         # Frontend (HTML/CSS/JS)
│   │   ├── index.html  # Room entry page
│   │   ├── battle.html # Game UI
│   │   └── poker.html  # Alternate game page
│   ├── server/
│   │   └── server.js   # Node.js HTTP + WebSocket server
│   └── game-logic.js   # Shared card/hand logic (UMD)
├── doc/                # Documentation
├── cicd/
│   └── pack.sh         # Self-extracting deploy script generator
├── package.json
└── README.md
```

## How to Play

1. Open the game in a browser
2. Enter a **room ID** and **nickname**, then join the room
3. Wait for other players to join and click **Ready**
4. Play cards from your hand each turn -- you must beat the previous play or pass
5. **Bombs** beat any non-bomb hand; special bombs (straight flush, six jokers, three Heart 5s) beat regular bombs
6. The last player holding cards **loses**

## Development

```bash
# Start the dev server
npm start

# Run tests
npm test
```

## Deployment

Use the packing script to generate a self-extracting deploy script:

```bash
bash cicd/pack.sh
# Copy deploy-all.sh to your server, then:
bash deploy-all.sh
```

## Documentation

- [Game Rules (English)](doc/rules-en.md)
- [游戏规则（中文）](doc/rules-zh.md)

## License

MIT
