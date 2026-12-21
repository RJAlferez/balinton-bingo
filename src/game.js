'use strict';

const LETTERS = Object.freeze(['B', 'I', 'N', 'G', 'O']);
const NUMBER_RANGES = Object.freeze({
  B: [1, 15],
  I: [16, 30],
  N: [31, 45],
  G: [46, 60],
  O: [61, 75],
});
const BALLS_PER_LETTER = 15;
const TILE_COUNT = 25;
const MAX_NAME_LENGTH = 24;
const MAX_PLAYERS = 60;
const MAX_WINNERS = 20;
const SESSION_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

class GameError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GameError';
  }
}

function emptyPattern() {
  return Array(TILE_COUNT).fill(false);
}

function emptyUsed() {
  return Object.fromEntries(LETTERS.map((letter) => [letter, new Set()]));
}

function patternLetters(pattern) {
  const present = new Set();
  pattern.forEach((filled, index) => {
    if (filled) present.add(LETTERS[index % LETTERS.length]);
  });
  return LETTERS.filter((letter) => present.has(letter));
}

function letterTileCounts(pattern) {
  const counts = Object.fromEntries(LETTERS.map((letter) => [letter, 0]));
  pattern.forEach((filled, index) => {
    if (filled) counts[LETTERS[index % LETTERS.length]] += 1;
  });
  return counts;
}

function sanitizeName(raw) {
  if (typeof raw !== 'string') {
    throw new GameError('Enter your name to join.');
  }
  const name = raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const length = Array.from(name).length;
  if (length === 0) {
    throw new GameError('Enter your name to join.');
  }
  if (length > MAX_NAME_LENGTH) {
    throw new GameError(`Keep your name to ${MAX_NAME_LENGTH} characters or fewer.`);
  }
  return name;
}

function pickFrom(list, random) {
  if (!list.length) return null;
  const roll = Number(random());
  const safe = Number.isFinite(roll) ? roll : 0;
  const index = Math.min(list.length - 1, Math.max(0, Math.floor(safe * list.length)));
  return list[index];
}

function pickUnusedNumber(letter, usedSet, random) {
  const [min, max] = NUMBER_RANGES[letter];
  const free = [];
  for (let number = min; number <= max; number += 1) {
    if (!usedSet.has(number)) free.push(number);
  }
  return pickFrom(free, random);
}

function makeSessionCode(random) {
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    code += pickFrom(SESSION_CHARS.split(''), random);
  }
  return code;
}

class BingoRoom {
  constructor(options = {}) {
    this.random = typeof options.random === 'function' ? options.random : Math.random;
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.onChange = null;

    this.draft = {
      pattern: emptyPattern(),
      mode: 'random',
      chosenLetter: null,
    };
    this.players = [];
    this.game = null;
    this.bingoCalls = [];
    this.history = [];
    this.gameCount = 0;
  }

  emitChange() {
    if (typeof this.onChange === 'function') {
      this.onChange(this.getState());
    }
  }

  dispose() {
    this.onChange = null;
  }

  remainingByLetter(game) {
    const letters = patternLetters(game.pattern);
    const remaining = {};
    for (const letter of LETTERS) {
      remaining[letter] = letters.includes(letter)
        ? BALLS_PER_LETTER - game.used[letter].size
        : 0;
    }
    return remaining;
  }

  getState() {
    const now = this.now();
    const game = this.game;

    return {
      serverTime: now,
      phase: game ? game.status : 'idle',
      game: game
        ? {
            id: game.id,
            status: game.status,
            pattern: [...game.pattern],
            rolls: game.rolls.map((roll) => ({ ...roll })),
            startedAt: game.startedAt,
            endedAt: game.endedAt,
            mode: game.mode,
            chosenLetter: game.chosenLetter,
            letters: patternLetters(game.pattern),
            remainingByLetter: this.remainingByLetter(game),
            pauseReason: game.pauseReason,
            no: game.no,
            winners: [...game.winners],
          }
        : null,
      bingoCalls: this.bingoCalls.map((call) => ({
        name: call.name,
        at: call.at,
        confirmed: call.confirmed,
      })),
      history: this.history.map((entry) => ({
        ...entry,
        winners: [...entry.winners],
        pattern: [...entry.pattern],
      })),
      draft: {
        pattern: [...this.draft.pattern],
        mode: this.draft.mode,
        chosenLetter: this.draft.chosenLetter,
        letters: patternLetters(this.draft.pattern),
      },
      players: this.players.map((player) => ({
        name: player.name,
        joinedAt: player.joinedAt,
      })),
    };
  }

  addPlayer(socketId, rawName, clientId) {
    const name = sanitizeName(rawName);
    const clientKey =
      typeof clientId === 'string' && clientId.length >= 1 && clientId.length <= 80
        ? clientId
        : socketId;
    const existing = this.players.find(
      (player) => player.clientId === clientKey || player.socketId === socketId,
    );
    if (existing) {
      existing.socketId = socketId;
      existing.clientId = clientKey;
      existing.name = name;
      this.emitChange();
      return existing;
    }
    if (this.players.length >= MAX_PLAYERS) {
      throw new GameError('This room is full. Try again in the next round.');
    }
    const player = { socketId, clientId: clientKey, name, joinedAt: this.now() };
    this.players.push(player);
    this.emitChange();
    return player;
  }

  removePlayer(socketId) {
    const before = this.players.length;
    this.players = this.players.filter((player) => player.socketId !== socketId);
    if (this.players.length !== before) {
      this.emitChange();
    }
  }

  assertEditable() {
    if (this.game && this.game.status === 'playing') {
      throw new GameError('The pattern is locked while a game is in play. End the game to edit it.');
    }
  }

  setPatternCell(index, filled) {
    this.assertEditable();
    if (!Number.isInteger(index) || index < 0 || index >= TILE_COUNT) {
      throw new GameError('That tile is not on the pattern board.');
    }
    if (typeof filled !== 'boolean') {
      throw new GameError('Each tile must be either on or off.');
    }
    if (this.draft.pattern[index] === filled) return;

    this.draft.pattern[index] = filled;
    if (this.draft.chosenLetter) {
      const letters = patternLetters(this.draft.pattern);
      if (!letters.includes(this.draft.chosenLetter)) {
        this.draft.chosenLetter = null;
      }
    }
    this.emitChange();
  }

  clearPattern() {
    this.assertEditable();
    if (!this.draft.pattern.some(Boolean) && this.draft.chosenLetter === null) return;
    this.draft.pattern = emptyPattern();
    this.draft.chosenLetter = null;
    this.emitChange();
  }

  setRollConfig(config = {}) {
    const mode = config.mode;
    const letter = config.letter ?? null;
    if (mode !== 'random' && mode !== 'manual') {
      throw new GameError('Pick either Random or Choose a letter.');
    }

    const playing = Boolean(this.game && this.game.status === 'playing');

    if (!playing) {
      if (mode === 'random') {
        this.draft.mode = 'random';
        this.draft.chosenLetter = null;
      } else {
        const letters = patternLetters(this.draft.pattern);
        if (letter !== null && !letters.includes(letter)) {
          throw new GameError(`Column ${letter} is not in the pattern, so it cannot be rolled.`);
        }
        this.draft.mode = 'manual';
        this.draft.chosenLetter = letter;
      }
      this.emitChange();
      return;
    }

    const game = this.game;
    let nextLetter = null;
    if (mode === 'manual') {
      if (letter === null) {
        throw new GameError('Pick a letter to roll.');
      }
      if (!LETTERS.includes(letter)) {
        throw new GameError('Pick a letter from B, I, N, G or O.');
      }
      if (!patternLetters(game.pattern).includes(letter)) {
        throw new GameError(`Column ${letter} is not in the pattern, so it cannot be rolled.`);
      }
      if (this.remainingByLetter(game)[letter] === 0) {
        throw new GameError(`Column ${letter} has no balls left. Pick another letter or press Roll for random.`);
      }
      nextLetter = letter;
    }

    game.mode = mode;
    game.chosenLetter = nextLetter;
    game.pauseReason = this.rollBlocker(game);
    this.emitChange();
  }

  rollBlocker(game) {
    const letters = patternLetters(game.pattern);
    if (!letters.length) {
      return 'No letters are in the pattern.';
    }

    if (game.mode === 'random') {
      const remaining = this.remainingByLetter(game);
      const available = letters.filter((letter) => remaining[letter] > 0);
      return available.length
        ? null
        : 'All balls for this pattern are called. End the game to start a new round.';
    }

    const letter = game.chosenLetter;
    if (!letter) {
      return 'Pick a letter to call, or press Roll for random.';
    }
    if (!letters.includes(letter)) {
      return `Column ${letter} is not in the pattern. Pick another letter.`;
    }
    if (this.remainingByLetter(game)[letter] === 0) {
      return `Column ${letter} is complete. Pick another letter or press Roll for random.`;
    }
    return null;
  }

  startGame() {
    if (this.game && this.game.status === 'playing') {
      throw new GameError('A game is already in play. End it before starting a new one.');
    }

    const pattern = [...this.draft.pattern];
    const letters = patternLetters(pattern);
    if (!letters.length) {
      throw new GameError('Select at least one tile before starting a game.');
    }

    let chosenLetter = null;
    if (this.draft.mode === 'manual') {
      chosenLetter = this.draft.chosenLetter;
      if (!chosenLetter || !letters.includes(chosenLetter)) {
        throw new GameError('Choose a letter that is in the pattern, or switch to Random.');
      }
    }

    this.gameCount += 1;
    this.bingoCalls = [];
    this.game = {
      id: makeSessionCode(this.random),
      no: this.gameCount,
      status: 'playing',
      pattern,
      rolls: [],
      startedAt: this.now(),
      endedAt: null,
      winners: [],
      mode: this.draft.mode,
      chosenLetter,
      used: emptyUsed(),
      pauseReason: null,
    };
    this.game.pauseReason = this.rollBlocker(this.game);

    this.emitChange();
    return this.game;
  }

  rollNow() {
    const game = this.game;
    if (!game || game.status !== 'playing') {
      throw new GameError('There is no game in play to roll.');
    }

    const blocker = this.rollBlocker(game);
    if (blocker) {
      throw new GameError(blocker);
    }

    let letter;
    if (game.mode === 'random') {
      const remaining = this.remainingByLetter(game);
      const available = patternLetters(game.pattern).filter(
        (candidate) => remaining[candidate] > 0,
      );
      letter = pickFrom(available, this.random);
    } else {
      letter = game.chosenLetter;
    }

    const number = pickUnusedNumber(letter, game.used[letter], this.random);
    game.used[letter].add(number);
    const roll = {
      seq: game.rolls.length + 1,
      letter,
      number,
      at: this.now(),
    };
    game.rolls.push(roll);

    if (game.mode === 'manual' && this.remainingByLetter(game)[letter] === 0) {
      game.mode = 'random';
      game.chosenLetter = null;
    }
    game.pauseReason = this.rollBlocker(game);

    this.emitChange();
    return roll;
  }

  callBingo(socketId, confirm = false) {
    const game = this.game;
    if (!game || game.status !== 'playing') {
      throw new GameError('Bingo can only be called during a game.');
    }
    const player = this.players.find((candidate) => candidate.socketId === socketId);
    if (!player) {
      throw new GameError('Join the game before calling bingo.');
    }

    const existing = this.bingoCalls.find((call) => call.clientId === player.clientId);
    if (existing) {
      existing.name = player.name;
      if (confirm && !existing.confirmed) {
        existing.confirmed = true;
        existing.at = this.now();
        this.emitChange();
      }
      return existing;
    }

    const call = {
      name: player.name,
      clientId: player.clientId,
      at: this.now(),
      confirmed: Boolean(confirm),
    };
    this.bingoCalls.push(call);
    this.emitChange();
    return call;
  }

  continueGame() {
    if (!this.game || this.game.status !== 'playing') {
      throw new GameError('There is no game in play.');
    }
    if (!this.bingoCalls.length) {
      throw new GameError('There is no bingo call to continue from.');
    }
    this.bingoCalls = [];
    this.emitChange();
  }

  clearHistory() {
    if (!this.history.length && this.gameCount === 0) return;
    this.history = [];
    this.gameCount = 0;
    this.emitChange();
  }

  endGame(winnersInput) {
    if (!this.game || this.game.status !== 'playing') {
      throw new GameError('There is no game in play to end.');
    }

    let rawWinners = [];
    if (Array.isArray(winnersInput)) rawWinners = winnersInput;
    else if (typeof winnersInput === 'string' && winnersInput.trim() !== '') rawWinners = [winnersInput];
    else if (winnersInput !== undefined && winnersInput !== null && typeof winnersInput !== 'string') {
      throw new GameError('Pick winners from the players or type a name.');
    }

    const winners = [];
    const seen = new Set();
    for (const raw of rawWinners) {
      if (typeof raw !== 'string' || raw.trim() === '') continue;
      const name = sanitizeName(raw);
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      winners.push(name);
    }
    if (winners.length > MAX_WINNERS) {
      throw new GameError(`Save ${MAX_WINNERS} winners or fewer for one game.`);
    }

    const game = this.game;
    game.status = 'ended';
    game.endedAt = this.now();
    game.pauseReason = null;
    game.winners = winners;
    this.bingoCalls = [];
    this.history.push({
      no: game.no,
      id: game.id,
      winners: [...winners],
      pattern: [...game.pattern],
      rolls: game.rolls.length,
      endedAt: game.endedAt,
    });

    this.draft = {
      pattern: [...game.pattern],
      mode: game.mode,
      chosenLetter: game.mode === 'manual' ? game.chosenLetter : null,
    };

    this.emitChange();
  }
}

module.exports = {
  BALLS_PER_LETTER,
  BingoRoom,
  GameError,
  LETTERS,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MAX_WINNERS,
  NUMBER_RANGES,
  TILE_COUNT,
  emptyPattern,
  letterTileCounts,
  patternLetters,
  sanitizeName,
};
