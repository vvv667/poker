'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

// Import game logic from parent directory
const GameLogic = require('../game-logic.js');
const { createDeck, shuffle, sortHand, detectHandType, canBeat, HAND_TYPE_NAMES, DISPLAY_MAP, SUIT_SYMBOLS } = GameLogic;

// ============= CONFIGURATION =============

const PORT = process.env.PORT || 3000;
const CLIENT_DIR = path.resolve(__dirname, '..', 'client');
const SRC_DIR = path.resolve(__dirname, '..');
const MAX_CONNECTIONS = 100;
const MAX_ROOMS = 50;

// Static file routes
const STATIC_ROUTES = {
  '/': { file: path.join(CLIENT_DIR, 'index.html'), contentType: 'text/html' },
  '/index.html': { file: path.join(CLIENT_DIR, 'index.html'), contentType: 'text/html' },
  '/battle.html': { file: path.join(CLIENT_DIR, 'battle.html'), contentType: 'text/html' },
  '/poker.html': { file: path.join(CLIENT_DIR, 'poker.html'), contentType: 'text/html' },
  '/game-logic.js': { file: path.join(SRC_DIR, 'game-logic.js'), contentType: 'application/javascript' }
};

// ============= ROOM STATE =============

const rooms = new Map(); // roomId -> Room
const clientToRoom = new Map(); // ws -> { roomId, playerOrder }

// Dealing pattern: fixed order [33, 33, 32, 32, 32], take first N values for N players
const DEAL_PATTERN = [33, 33, 32, 32, 32];

// ============= HTTP SERVER =============

const server = http.createServer((req, res) => {
  const urlPath = req.url.split('?')[0]; // strip query params
  const route = STATIC_ROUTES[urlPath];

  if (!route) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 Not Found');
    return;
  }

  const filePath = route.file;
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': route.contentType + '; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate' });
    res.end(data);
  });
});

// ============= WEBSOCKET SERVER =============

const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

wss.on('connection', (ws) => {
  if (wss.clients.size > MAX_CONNECTIONS) {
    ws.close(1013, 'Server full');
    return;
  }

  let msgCount = 0;
  const rateResetInterval = setInterval(() => { msgCount = 0; }, 1000);
  ws.on('close', () => { clearInterval(rateResetInterval); handleDisconnect(ws); });

  ws.on('message', (raw) => {
    msgCount++;
    if (msgCount > 10) {
      ws.close(1008, 'Rate limit');
      return;
    }

    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (e) {
      sendError(ws, '无效的消息格式');
      return;
    }

    switch (msg.type) {
      case 'join':
        handleJoin(ws, msg);
        break;
      case 'start':
        handleStart(ws);
        break;
      case 'play':
        handlePlay(ws, msg);
        break;
      case 'pass':
        handlePass(ws);
        break;
      case 'ready':
        handleReady(ws);
        break;
      case 'vote_end':
        handleVoteEnd(ws);
        break;
      case 'declare':
        handleDeclare(ws, msg);
        break;
      case 'restart':
        handleRestart(ws);
        break;
      default:
        sendError(ws, '未知消息类型: ' + msg.type);
    }
  });

  ws.on('error', () => {
    handleDisconnect(ws);
  });
});

// ============= MESSAGE HANDLERS =============

function handleJoin(ws, msg) {
  const nickname = (msg.nickname || '').trim();
  const roomId = (msg.roomId || '').trim();
  let maxPlayers = parseInt(msg.maxPlayers, 10);

  if (!nickname || !roomId) {
    sendError(ws, '昵称和房间号不能为空');
    return;
  }

  if (nickname.length > 20) {
    sendError(ws, '昵称过长'); return;
  }
  if (roomId.length > 20 || !/^[a-zA-Z0-9]+$/.test(roomId)) {
    sendError(ws, '房间号无效'); return;
  }

  if (isNaN(maxPlayers) || maxPlayers < 2 || maxPlayers > 5) {
    maxPlayers = 5;
  }

  // If this ws is already in a room, remove it first
  if (clientToRoom.has(ws)) {
    handleDisconnect(ws);
  }

  let room = rooms.get(roomId);

  if (room && (room.state === 'playing' || room.state === 'declaring' || room.state === 'finished')) {
    // Check if this is a reconnection (same nickname, disconnected)
    var reconnectPlayer = null;
    for (var i = 0; i < room.players.length; i++) {
      if (room.players[i].nickname === nickname && room.players[i].disconnected) {
        reconnectPlayer = room.players[i];
        break;
      }
    }
    if (reconnectPlayer) {
      // Reconnect!
      reconnectPlayer.ws = ws;
      reconnectPlayer.disconnected = false;
      clientToRoom.set(ws, { roomId: roomId, playerOrder: reconnectPlayer.order });

      console.log('[Room] "' + nickname + '" reconnected to room "' + roomId + '" (order=' + reconnectPlayer.order + ')');

      // Send full game state to reconnected player
      var reconnectMsg = {
        type: 'reconnected',
        roomId: roomId,
        you: { order: reconnectPlayer.order, nickname: nickname },
        hand: reconnectPlayer.hand,
        players: room.players.map(function(p) {
          return {
            nickname: p.nickname,
            order: p.order,
            cardCount: p.hand.length,
            disconnected: !!p.disconnected
          };
        }),
        maxPlayers: room.maxPlayers,
        state: room.state,
        currentTurn: room.currentTurn,
        lastPlay: room.lastPlay ? {
          nickname: room.lastPlay.nickname,
          cards: room.lastPlay.cards,
          handType: room.lastPlay.handType,
          order: room.lastPlay.order
        } : null,
        playerScores: room.playerScores || {},
        mode: room.mode || 'normal'
      };
      if (room.mode === 'dealer') {
        reconnectMsg.dealerOrder = room.dealerOrder;
        reconnectMsg.bonusCardIds = room.bonusCardIds || [];
        if (room.declaredCard) {
          reconnectMsg.declaredCard = room.declaredCard;
        }
      }
      send(ws, reconnectMsg);

      // Notify others
      broadcast(room, {
        type: 'player_reconnected',
        nickname: nickname,
        order: reconnectPlayer.order
      });

      // If it's this player's turn, send your_turn
      if (room.state === 'playing' && room.currentTurn === reconnectPlayer.order) {
        sendYourTurn(room);
      }

      return; // Done, don't continue normal join flow
    }
  }

  if (!room) {
    // Create new room
    if (rooms.size >= MAX_ROOMS) {
      sendError(ws, '服务器房间已满'); return;
    }
    room = {
      id: roomId,
      maxPlayers: maxPlayers,
      state: 'waiting',
      players: [],
      currentTurn: 0,
      lastPlay: null,
      passCount: 0,
      lastPlayOrder: -1,
      readyPlayers: new Set(),
      endVotes: new Set(),
      mode: 'normal'
    };
    rooms.set(roomId, room);
    if (msg.mode === 'dealer') {
      room.mode = 'dealer';
    }
    console.log('[Room] Created room "' + roomId + '" (maxPlayers=' + maxPlayers + ', mode=' + room.mode + ')');
  } else if (room.state === 'playing' || room.state === 'declaring') {
    sendError(ws, '游戏进行中，无法加入');
    return;
  } else if (room.players.length >= room.maxPlayers) {
    sendError(ws, '房间已满');
    return;
  }

  // Check duplicate nickname in room
  if (room.state === 'waiting') {
    var existingPlayer = null;
    for (var i = 0; i < room.players.length; i++) {
      if (room.players[i].nickname === nickname) {
        existingPlayer = room.players[i];
        break;
      }
    }
    if (existingPlayer) {
      var oldWs = existingPlayer.ws;
      var isOnline = oldWs && oldWs.readyState === oldWs.OPEN;

      if (isOnline) {
        sendError(ws, '该昵称已在线，无法替换');
        return;
      }

      // Old player is disconnected, allow reconnect
      if (oldWs) {
        clientToRoom.delete(oldWs);
        try { oldWs.close(); } catch(e) {}
      }
      existingPlayer.ws = ws;
      clientToRoom.set(ws, { roomId: roomId, playerOrder: existingPlayer.order });

      console.log('[Room] "' + nickname + '" reconnected (was offline) to room "' + roomId + '" (order=' + existingPlayer.order + ')');

      // Send full room state
      send(ws, {
        type: 'room_joined',
        roomId: roomId,
        players: room.players.map(p => ({ nickname: p.nickname, order: p.order })),
        you: { order: existingPlayer.order, nickname: nickname },
        maxPlayers: room.maxPlayers,
        isOwner: existingPlayer.order === 0,
        readyPlayers: Array.from(room.readyPlayers),
        mode: room.mode
      });
      return;
    }
  } else {
    // Non-waiting state: duplicate nickname check (playing/declaring handled by reconnect above)
    for (const p of room.players) {
      if (p.nickname === nickname) {
        sendError(ws, '昵称已被占用');
        return;
      }
    }
  }

  const order = room.players.length;
  const player = {
    ws: ws,
    nickname: nickname,
    order: order,
    hand: []
  };

  room.players.push(player);
  clientToRoom.set(ws, { roomId: roomId, playerOrder: order });

  console.log('[Room] "' + nickname + '" joined room "' + roomId + '" (order=' + order + ', ' + room.players.length + '/' + room.maxPlayers + ')');

  // Send room_joined to the new player
  send(ws, {
    type: 'room_joined',
    roomId: roomId,
    players: room.players.map(p => ({ nickname: p.nickname, order: p.order })),
    you: { order: order, nickname: nickname },
    maxPlayers: room.maxPlayers,
    isOwner: order === 0,
    readyPlayers: Array.from(room.readyPlayers),
    mode: room.mode
  });

  // Notify other players
  for (const p of room.players) {
    if (p.ws !== ws) {
      send(p.ws, {
        type: 'player_joined',
        nickname: nickname,
        order: order,
        playerCount: room.players.length,
        maxPlayers: room.maxPlayers,
        players: room.players.map(pl => ({ nickname: pl.nickname, order: pl.order })),
        readyPlayers: Array.from(room.readyPlayers)
      });
    }
  }

}

function handleStart(ws) {
  const info = clientToRoom.get(ws);
  if (!info) {
    sendError(ws, '你不在任何房间中');
    return;
  }

  const room = rooms.get(info.roomId);
  if (!room) {
    sendError(ws, '房间不存在');
    return;
  }

  if (info.playerOrder !== 0) {
    sendError(ws, '只有房主可以开始游戏');
    return;
  }

  if (room.state !== 'waiting') {
    sendError(ws, '游戏已经开始或已结束');
    return;
  }

  if (room.players.length < room.maxPlayers) {
    sendError(ws, '房间未满，无法开始');
    return;
  }

  startGame(room);
}

function handleReady(ws) {
  const info = clientToRoom.get(ws);
  if (!info) {
    sendError(ws, '你不在任何房间中');
    return;
  }

  const room = rooms.get(info.roomId);
  if (!room) {
    sendError(ws, '房间不存在');
    return;
  }

  if (room.state !== 'waiting') {
    sendError(ws, '当前状态无法准备');
    return;
  }

  room.readyPlayers.add(info.playerOrder);

  // Broadcast ready status
  broadcast(room, {
    type: 'player_ready',
    order: info.playerOrder,
    readyCount: room.readyPlayers.size,
    totalCount: room.players.length
  });

  console.log('[Room] Player order=' + info.playerOrder + ' ready in room "' + room.id + '" (' + room.readyPlayers.size + '/' + room.players.length + ')');

  // Check if all players are ready and we have at least 2
  if (room.readyPlayers.size === room.players.length && room.players.length >= 2) {
    startGame(room);
  }
}

function handleVoteEnd(ws) {
  const info = clientToRoom.get(ws);
  if (!info) {
    sendError(ws, '你不在任何房间中');
    return;
  }

  const room = rooms.get(info.roomId);
  if (!room || (room.state !== 'playing' && room.state !== 'declaring')) {
    sendError(ws, '游戏未在进行中');
    return;
  }

  if (room.endVotes.has(info.playerOrder)) {
    return; // Already voted
  }

  room.endVotes.add(info.playerOrder);

  const voter = room.players.find(p => p.order === info.playerOrder);
  const voterNickname = voter ? voter.nickname : 'Unknown';

  // Broadcast vote update
  var onlineForVote = 0;
  for (var i = 0; i < room.players.length; i++) {
    if (!room.players[i].disconnected) onlineForVote++;
  }
  broadcast(room, {
    type: 'vote_end_update',
    order: info.playerOrder,
    nickname: voterNickname,
    voteCount: room.endVotes.size,
    totalCount: onlineForVote
  });

  console.log('[Vote] "' + voterNickname + '" voted to end game in room "' + room.id + '" (' + room.endVotes.size + '/' + room.players.length + ')');

  // Check if all online players voted
  var onlinePlayerCount = 0;
  for (var i = 0; i < room.players.length; i++) {
    if (!room.players[i].disconnected) onlinePlayerCount++;
  }
  if (room.endVotes.size >= onlinePlayerCount && onlinePlayerCount > 0) {
    // End the game by vote — go to finished state
    room.state = 'finished';
    room.restartVotes = new Set();

    broadcast(room, {
      type: 'game_ended_by_vote',
      playerScores: room.playerScores || {}
    });

    console.log('[Game] Room "' + room.id + '" ended by vote | Scores: ' + JSON.stringify(room.playerScores));
  }
}

function handleRestart(ws) {
  const info = clientToRoom.get(ws);
  if (!info) {
    sendError(ws, '你不在任何房间中');
    return;
  }

  const room = rooms.get(info.roomId);
  if (!room || room.state !== 'finished') {
    sendError(ws, '当前状态无法重新开始');
    return;
  }

  if (!room.restartVotes) room.restartVotes = new Set();
  room.restartVotes.add(info.playerOrder);

  const voter = room.players.find(p => p.order === info.playerOrder);
  const voterNickname = voter ? voter.nickname : 'Unknown';

  var onlineCount = 0;
  for (var i = 0; i < room.players.length; i++) {
    if (!room.players[i].disconnected) onlineCount++;
  }

  broadcast(room, {
    type: 'restart_update',
    order: info.playerOrder,
    nickname: voterNickname,
    restartCount: room.restartVotes.size,
    totalCount: onlineCount
  });

  console.log('[Restart] "' + voterNickname + '" wants restart in room "' + room.id + '" (' + room.restartVotes.size + '/' + onlineCount + ')');

  if (room.restartVotes.size >= onlineCount && onlineCount > 0) {
    console.log('[Restart] All players ready, back to waiting in room "' + room.id + '"');
    resetRoomToWaiting(room);
  }
}

function handleDeclare(ws, msg) {
  const info = clientToRoom.get(ws);
  if (!info) {
    sendError(ws, '你不在任何房间中');
    return;
  }

  const room = rooms.get(info.roomId);
  if (!room || room.state !== 'declaring') {
    sendError(ws, '当前不在声明阶段');
    return;
  }

  if (info.playerOrder !== room.dealerOrder) {
    sendError(ws, '只有庄家可以声明');
    return;
  }

  const suit = msg.suit;
  const rank = msg.rank;

  // Verify dealer has exactly 2 of this card (same suit+rank)
  const dealer = room.players[room.dealerOrder];
  const matchingCards = dealer.hand.filter(function(c) {
    return c.suit === suit && c.rank === rank;
  });

  if (matchingCards.length !== 2) {
    sendError(ws, '你没有恰好2张 ' + suit + rank);
    return;
  }

  // Store declared card
  room.declaredCard = { suit: suit, rank: rank };

  // Build display string
  var display = '';
  if (SUIT_SYMBOLS[suit]) {
    display = SUIT_SYMBOLS[suit] + (DISPLAY_MAP[rank] || rank);
  } else {
    display = suit + (DISPLAY_MAP[rank] || rank);
  }

  console.log('[Game] Dealer declared: ' + display + ' in room "' + room.id + '"');

  // Broadcast card_declared to all players
  broadcast(room, {
    type: 'card_declared',
    suit: suit,
    rank: rank,
    display: display
  });

  // Send teammate_hint to each player
  for (var i = 0; i < room.players.length; i++) {
    var p = room.players[i];
    if (p.order === room.dealerOrder) continue;

    // Check if this player has a card with the same suit+rank
    var hasCard = false;
    var cardId = null;
    for (var j = 0; j < p.hand.length; j++) {
      if (p.hand[j].suit === suit && p.hand[j].rank === rank) {
        hasCard = true;
        cardId = p.hand[j].id;
        break;
      }
    }

    send(p.ws, {
      type: 'teammate_hint',
      hasCard: hasCard,
      cardId: cardId
    });
  }

  // Transition to playing
  room.state = 'playing';
  // Dealer goes first
  room.currentTurn = room.dealerOrder;
  sendYourTurn(room);
}

function resetRoomToWaiting(room) {
  room.state = 'waiting';
  room.currentTurn = 0;
  room.lastPlay = null;
  room.passCount = 0;
  room.lastPlayOrder = -1;
  room.readyPlayers = new Set();
  room.endVotes = new Set();
  room.playerScores = {};
  room.currentTrickPoints = 0;

  // Remove disconnected players
  room.players = room.players.filter(function(p) { return !p.disconnected; });

  // Clear hands
  for (var i = 0; i < room.players.length; i++) {
    room.players[i].hand = [];
  }

  // Broadcast back to waiting
  broadcast(room, {
    type: 'back_to_waiting',
    players: room.players.map(p => ({ nickname: p.nickname, order: p.order }))
  });

  console.log('[Room] Room "' + room.id + '" back to waiting');
}

function handlePlay(ws, msg) {
  const info = clientToRoom.get(ws);
  if (!info) {
    sendError(ws, '你不在任何房间中');
    return;
  }

  const room = rooms.get(info.roomId);
  if (!room || room.state !== 'playing') {
    sendError(ws, '游戏未在进行中');
    return;
  }

  const player = room.players[info.playerOrder];
  if (!player) {
    sendError(ws, '玩家状态异常');
    return;
  }

  // Check it's this player's turn
  if (room.currentTurn !== player.order) {
    sendError(ws, '还没轮到你出牌');
    return;
  }

  const cardIds = msg.cardIds;
  if (!Array.isArray(cardIds) || cardIds.length === 0) {
    sendError(ws, '请选择要出的牌');
    return;
  }

  if (cardIds.length > 40) {
    sendError(ws, '出牌数量异常'); return;
  }

  // Verify all cardIds exist in player's hand
  const handMap = new Map();
  for (const card of player.hand) {
    handMap.set(card.id, card);
  }

  const actualCards = [];
  for (const id of cardIds) {
    const card = handMap.get(id);
    if (!card) {
      sendError(ws, '你没有这张牌: ' + id);
      return;
    }
    actualCards.push(card);
  }

  // Determine if this play would empty the hand
  const isLastPlay = player.hand.length === cardIds.length;

  // Detect hand type
  const handType = detectHandType(actualCards, isLastPlay);
  if (!handType) {
    sendError(ws, '无效牌型');
    return;
  }

  // Check if must beat last play
  if (room.lastPlay && room.lastPlayOrder !== player.order) {
    if (!canBeat(handType, room.lastPlay.handType)) {
      sendError(ws, '打不过');
      return;
    }
  }

  // Valid play: remove cards from hand
  const playedIds = new Set(cardIds);
  player.hand = player.hand.filter(c => !playedIds.has(c.id));

  // Update room state
  room.lastPlay = {
    order: player.order,
    nickname: player.nickname,
    cards: actualCards,
    handType: handType
  };
  room.lastPlayOrder = player.order;
  room.passCount = 0;

  var pointsInPlay = calcPoints(actualCards);
  room.currentTrickPoints += pointsInPlay;

  const handTypeName = HAND_TYPE_NAMES[handType.type] || handType.type;

  var cardNames = actualCards.map(function(c) { return c.isJoker ? c.display : c.display + c.suit; }).join(',');
  console.log('[Play] "' + player.nickname + '" played ' + handTypeName + ' [' + cardNames + '] ' + player.hand.length + ' remaining | ' + (pointsInPlay > 0 ? '+' + pointsInPlay + 'pts, ' : '') + 'trick=' + room.currentTrickPoints + ' | scores=' + JSON.stringify(room.playerScores));

  // Broadcast play_made to all players
  broadcast(room, {
    type: 'play_made',
    order: player.order,
    nickname: player.nickname,
    cards: actualCards,
    handType: handType,
    cardsLeft: player.hand.length,
    handTypeName: handTypeName,
    pointsInPlay: pointsInPlay,
    currentTrickPoints: room.currentTrickPoints,
    playerScores: room.playerScores
  });

  // Check if this player just emptied their hand
  if (player.hand.length === 0) {
    // Award current trick points to this player
    if (room.currentTrickPoints > 0) {
      room.playerScores[player.order] += room.currentTrickPoints;
      console.log('[Score] "' + player.nickname + '" emptied hand, wins trick: +' + room.currentTrickPoints + 'pts | Scores: ' + JSON.stringify(room.playerScores));
    }
    room.currentTrickPoints = 0;
    room.lastPlay = null;
    room.passCount = 0;

    broadcast(room, {
      type: 'player_finished',
      order: player.order,
      nickname: player.nickname,
      playerScores: room.playerScores
    });

    // Count how many players still have cards
    var playersWithCards = 0;
    var lastPlayerWithCards = null;
    for (var pi = 0; pi < room.players.length; pi++) {
      if (room.players[pi].hand.length > 0) {
        playersWithCards++;
        lastPlayerWithCards = room.players[pi];
      }
    }

    // Game ends when only 1 player has cards left (they lose)
    if (playersWithCards <= 1) {
      console.log('[Game] Game over in room "' + room.id + '" | Last: "' + (lastPlayerWithCards ? lastPlayerWithCards.nickname : 'none') + '" | Scores: ' + JSON.stringify(room.playerScores));
      broadcast(room, {
        type: 'game_over',
        loser: lastPlayerWithCards ? { nickname: lastPlayerWithCards.nickname, order: lastPlayerWithCards.order } : null,
        playerScores: room.playerScores
      });
      room.state = 'finished';
      room.lastWinner = player.order;
      room.restartVotes = new Set();
      return;
    }

    // Game continues — advance to next player who still has cards
    nextTurn(room);
    skipFinishedPlayers(room);
    sendYourTurn(room);
    return;
  }

  // Advance turn
  nextTurn(room);
  sendYourTurn(room);
}

function handlePass(ws) {
  const info = clientToRoom.get(ws);
  if (!info) {
    sendError(ws, '你不在任何房间中');
    return;
  }

  const room = rooms.get(info.roomId);
  if (!room || room.state !== 'playing') {
    sendError(ws, '游戏未在进行中');
    return;
  }

  const player = room.players[info.playerOrder];
  if (!player) {
    sendError(ws, '玩家状态异常');
    return;
  }

  // Check it's this player's turn
  if (room.currentTurn !== player.order) {
    sendError(ws, '还没轮到你');
    return;
  }

  // Can't pass if there's no last play (free play / new round)
  if (!room.lastPlay) {
    sendError(ws, '必须出牌');
    return;
  }

  // Can't pass if you're the last player who played (everyone else already passed)
  if (room.lastPlayOrder === player.order) {
    sendError(ws, '必须出牌');
    return;
  }

  room.passCount++;

  console.log('[Pass] "' + player.nickname + '" passed (passCount=' + room.passCount + ')');

  // Broadcast pass
  const nextOrder = room.passCount === room.players.length - 1
    ? room.lastPlayOrder
    : (room.currentTurn + 1) % room.players.length;
  broadcast(room, {
    type: 'player_passed',
    order: player.order,
    nickname: player.nickname,
    nextOrder: nextOrder
  });

  // Check if everyone else passed
  if (room.passCount === room.players.length - 1) {
    // New round: the last player who played gets free play
    var awardedPoints = room.currentTrickPoints;
    if (awardedPoints > 0) {
      room.playerScores[room.lastPlayOrder] += awardedPoints;
      console.log('[Score] "' + room.players[room.lastPlayOrder].nickname + '" wins trick: +' + awardedPoints + 'pts | Scores: ' + JSON.stringify(room.playerScores));
    }
    room.currentTrickPoints = 0;
    room.lastPlay = null;
    room.passCount = 0;
    room.currentTurn = room.lastPlayOrder;

    broadcast(room, {
      type: 'round_reset',
      starterOrder: room.lastPlayOrder,
      order: room.lastPlayOrder,
      nickname: room.players[room.lastPlayOrder].nickname,
      playerScores: room.playerScores,
      awardedPoints: awardedPoints,
      awardedTo: room.lastPlayOrder
    });

    sendYourTurn(room);
  } else {
    nextTurn(room);
    sendYourTurn(room);
  }
}

function handleDisconnect(ws) {
  const info = clientToRoom.get(ws);
  if (!info) return;

  clientToRoom.delete(ws);

  const room = rooms.get(info.roomId);
  if (!room) return;

  const player = room.players.find(p => p.order === info.playerOrder);
  const nickname = player ? player.nickname : 'Unknown';

  console.log('[Room] "' + nickname + '" disconnected from room "' + room.id + '"');

  if (room.state === 'waiting') {
    // Remove the player
    room.players = room.players.filter(p => p.order !== info.playerOrder);
    room.readyPlayers.delete(info.playerOrder);

    // Notify remaining players
    for (const p of room.players) {
      send(p.ws, {
        type: 'player_left',
        nickname: nickname,
        order: info.playerOrder,
        players: room.players.map(pl => ({ nickname: pl.nickname, order: pl.order })),
        maxPlayers: room.maxPlayers
      });
    }

    // If room empty, delete it
    if (room.players.length === 0) {
      rooms.delete(room.id);
      console.log('[Room] Deleted empty room "' + room.id + '"');
    }
  } else if (room.state === 'playing' || room.state === 'declaring') {
    // Mark player as disconnected, don't remove
    if (player) {
      player.disconnected = true;
      player.ws = null;
    }

    // Remove from endVotes if voted
    room.endVotes.delete(info.playerOrder);

    // Notify remaining players
    broadcast(room, {
      type: 'player_disconnected',
      nickname: nickname,
      order: info.playerOrder
    });

    console.log('[Room] "' + nickname + '" disconnected (kept in game) in room "' + room.id + '"');

    // Check if ALL players disconnected
    var allDisconnected = true;
    for (var i = 0; i < room.players.length; i++) {
      if (!room.players[i].disconnected) { allDisconnected = false; break; }
    }
    if (allDisconnected) {
      rooms.delete(room.id);
      console.log('[Room] All players disconnected, deleted room "' + room.id + '"');
      return;
    }

    // Check vote_end: if all ONLINE players voted, end the game
    var onlineCount = 0;
    for (var i = 0; i < room.players.length; i++) {
      if (!room.players[i].disconnected) onlineCount++;
    }
    if (room.endVotes.size >= onlineCount && onlineCount > 0) {
      broadcast(room, {
        type: 'game_ended_by_vote',
        playerScores: room.playerScores || {}
      });
      console.log('[Game] Room "' + room.id + '" ended by vote (after disconnect) | Scores: ' + JSON.stringify(room.playerScores));
      resetRoomToWaiting(room);
      return;
    }

    // If it was this player's turn, skip to next online player
    if (room.state === 'playing' && room.currentTurn === info.playerOrder) {
      skipDisconnectedTurns(room);
    }
  } else if (room.state === 'finished') {
    // Mark as disconnected, keep in room for potential reconnect
    if (player) {
      player.disconnected = true;
      player.ws = null;
    }

    // Remove restart vote
    if (room.restartVotes) room.restartVotes.delete(info.playerOrder);

    // Notify remaining
    broadcast(room, {
      type: 'player_disconnected',
      nickname: nickname,
      order: info.playerOrder
    });

    console.log('[Room] "' + nickname + '" disconnected (finished) in room "' + room.id + '"');

    // Check if ALL players disconnected
    var allDisconnected = true;
    for (var i = 0; i < room.players.length; i++) {
      if (!room.players[i].disconnected) { allDisconnected = false; break; }
    }
    if (allDisconnected) {
      rooms.delete(room.id);
      console.log('[Room] All players disconnected, deleted room "' + room.id + '"');
      return;
    }

    // Check if remaining online players all voted restart
    if (room.restartVotes && room.restartVotes.size > 0) {
      var onlineCount = 0;
      for (var i = 0; i < room.players.length; i++) {
        if (!room.players[i].disconnected) onlineCount++;
      }
      if (room.restartVotes.size >= onlineCount && onlineCount > 0) {
        resetRoomToWaiting(room);
      }
    }
  }
}

// ============= GAME LOGIC =============

function calcPoints(cards) {
  var pts = 0;
  for (var i = 0; i < cards.length; i++) {
    var card = cards[i];
    if (card.rank === '5') pts += 5;
    else if (card.rank === '10') pts += 10;
    else if (card.rank === 'K') pts += 10;
  }
  return pts;
}

function startGame(room) {
  room.state = 'playing';
  room.currentTurn = 0;
  room.lastPlay = null;
  room.passCount = 0;
  room.lastPlayOrder = -1;
  room.playerScores = {};
  for (var i = 0; i < room.players.length; i++) {
    room.playerScores[i] = 0;
  }
  room.currentTrickPoints = 0;

  // Create and shuffle deck(s)
  // Each deck has 54 cards. For larger player counts we need multiple decks.
  // createDeck() produces 3 decks = 162 cards total (3 * 54)
  const allCards = shuffle(createDeck());

  // Deal according to pattern
  const dealCounts = DEAL_PATTERN.slice(0, room.players.length);
  let cardIndex = 0;

  for (let i = 0; i < room.players.length; i++) {
    const count = dealCounts[i];
    const hand = allCards.slice(cardIndex, cardIndex + count);
    room.players[i].hand = sortHand(hand);
    cardIndex += count;
  }

  console.log('[Game] Started in room "' + room.id + '" (' + room.players.length + ' players)');

  // Dealer mode: select dealer and add bonus cards
  if (room.mode === 'dealer') {
    // Select dealer: first game random, subsequent games: last winner
    if (room.lastWinner != null) {
      room.dealerOrder = room.lastWinner;
    } else {
      room.dealerOrder = Math.floor(Math.random() * room.players.length);
    }

    // Create dealer bonus card (single card representing a straight flush bomb)
    var bonusCards = [{
      id: 'bonus-sf',
      suit: 'none',
      rank: 'bonus_sf',
      deckIndex: -1,
      display: 'J同花顺',
      isJoker: false,
      isRedHeart5: false
    }];

    // Add bonus cards to dealer's hand
    var dealer = room.players[room.dealerOrder];
    dealer.hand = sortHand(dealer.hand.concat(bonusCards));

    // Store bonus card IDs for bomb zone grouping
    room.bonusCardIds = bonusCards.map(function(c) { return c.id; });

    console.log('[Game] Dealer mode: dealer is "' + dealer.nickname + '" (order=' + room.dealerOrder + ')');
  }

  // Send game_start to each player
  for (const player of room.players) {
    var gameStartMsg = {
      type: 'game_start',
      hand: player.hand,
      players: room.players.map(function(p) {
        return {
          nickname: p.nickname,
          cardCount: p.hand.length,
          order: p.order,
          isLandlord: p.order === 0
        };
      }),
      yourOrder: player.order,
      playerScores: room.playerScores,
      mode: room.mode || 'normal'
    };
    if (room.mode === 'dealer') {
      gameStartMsg.dealerOrder = room.dealerOrder;
      gameStartMsg.bonusCardIds = room.bonusCardIds || [];
    }
    send(player.ws, gameStartMsg);
  }

  // In dealer mode, start with declaration phase
  if (room.mode === 'dealer') {
    room.state = 'declaring';
    var dealerPlayer = room.players[room.dealerOrder];
    send(dealerPlayer.ws, {
      type: 'dealer_declare',
      dealerOrder: room.dealerOrder
    });
  } else {
    // Send your_turn to first player (landlord, order=0)
    sendYourTurn(room);
  }

  room.readyPlayers = new Set();
  room.endVotes = new Set();
}

function nextTurn(room) {
  room.currentTurn = (room.currentTurn + 1) % room.players.length;
}

function skipFinishedPlayers(room) {
  // Skip players who have emptied their hand
  for (var i = 0; i < room.players.length; i++) {
    var current = room.players[room.currentTurn];
    if (current && current.hand.length === 0) {
      nextTurn(room);
    } else {
      break;
    }
  }
}

function skipDisconnectedTurns(room) {
  // Skip disconnected players' turns, up to a full cycle
  for (var i = 0; i < room.players.length; i++) {
    var current = room.players[room.currentTurn];
    if (!current || current.disconnected) {
      // Auto-pass for disconnected player if there's a lastPlay
      if (room.lastPlay && room.lastPlayOrder !== room.currentTurn) {
        room.passCount++;
        broadcast(room, {
          type: 'player_passed',
          order: room.currentTurn,
          nickname: current ? current.nickname : 'Unknown',
          nextOrder: (room.currentTurn + 1) % room.players.length,
          autoPass: true
        });

        // Check if everyone else passed
        if (room.passCount === room.players.length - 1) {
          var awardedPoints = room.currentTrickPoints;
          if (awardedPoints > 0) {
            room.playerScores[room.lastPlayOrder] += awardedPoints;
            console.log('[Score] "' + room.players[room.lastPlayOrder].nickname + '" wins trick: +' + awardedPoints + 'pts | Scores: ' + JSON.stringify(room.playerScores));
          }
          room.currentTrickPoints = 0;
          room.lastPlay = null;
          room.passCount = 0;
          room.currentTurn = room.lastPlayOrder;

          broadcast(room, {
            type: 'round_reset',
            starterOrder: room.lastPlayOrder,
            order: room.lastPlayOrder,
            nickname: room.players[room.lastPlayOrder].nickname,
            playerScores: room.playerScores,
            awardedPoints: awardedPoints,
            awardedTo: room.lastPlayOrder
          });

          // Continue skipping if the round winner is also disconnected
          if (room.players[room.currentTurn].disconnected) {
            continue;
          }
          sendYourTurn(room);
          return;
        }
      }
      nextTurn(room);
    } else {
      // Found an online player
      sendYourTurn(room);
      return;
    }
  }
  // If we looped all players, all are disconnected — already handled
}

function sendYourTurn(room) {
  const currentPlayer = room.players[room.currentTurn];
  if (!currentPlayer) return;

  let lastPlayData = null;
  if (room.lastPlay) {
    lastPlayData = {
      nickname: room.lastPlay.nickname,
      cards: room.lastPlay.cards,
      handType: room.lastPlay.handType,
      order: room.lastPlay.order
    };
  }

  send(currentPlayer.ws, {
    type: 'your_turn',
    lastPlay: lastPlayData
  });
}

// ============= UTILITY FUNCTIONS =============

function send(ws, msg) {
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendError(ws, message) {
  send(ws, { type: 'error', message: message });
}

function broadcast(room, msg) {
  const data = JSON.stringify(msg);
  for (const player of room.players) {
    if (player.ws && player.ws.readyState === player.ws.OPEN) {
      player.ws.send(data);
    }
  }
}

// ============= ROOM CLEANUP =============
setInterval(function() {
  var now = Date.now();
  rooms.forEach(function(room, roomId) {
    // Count online players
    var onlineCount = 0;
    for (var i = 0; i < room.players.length; i++) {
      if (!room.players[i].disconnected) onlineCount++;
    }
    // Delete rooms with no online players that have been idle
    if (onlineCount === 0) {
      if (!room._emptyAt) {
        room._emptyAt = now;
      } else if (now - room._emptyAt > 5 * 60 * 1000) {
        rooms.delete(roomId);
        console.log('[Cleanup] Deleted empty room "' + roomId + '"');
      }
    } else {
      room._emptyAt = null;
    }
  });
}, 60 * 1000);

// ============= START SERVER =============

server.listen(PORT, () => {
  console.log('Poker Battle Server running on http://localhost:' + PORT);
});
