'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  BingoRoom,
  GameError,
  LETTERS,
  letterTileCounts,
  patternLetters,
  sanitizeName,
} = require('../src/game');

function patternFromRows(rows) {
  const pattern = [];
  for (const row of rows) {
    for (const character of row) pattern.push(character === 'X');
  }
  return pattern;
}

const BN_COLUMNS = patternFromRows([
  'X.X..',
  'X.X..',
  'X.X..',
  'X.X..',
  'X.X..',
]);

const DIAGONAL = patternFromRows([
  'X....',
  '.X...',
  '..X..',
  '...X.',
  '....X',
]);

function fillPattern(room, pattern) {
  pattern.forEach((filled, index) => {
    if (filled) room.setPatternCell(index, true);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('pattern letters follow the column of each tile', () => {
  assert.deepEqual(patternLetters(BN_COLUMNS), ['B', 'N']);
  assert.deepEqual(patternLetters(DIAGONAL), LETTERS);
  assert.deepEqual(patternLetters(Array(25).fill(false)), []);
  assert.deepEqual(letterTileCounts(BN_COLUMNS), { B: 5, I: 0, N: 5, G: 0, O: 0 });
});

test('player names are trimmed and validated', () => {
  assert.equal(sanitizeName('  Maria   Lopez  '), 'Maria Lopez');
  assert.throws(() => sanitizeName('   '), GameError);
  assert.throws(() => sanitizeName(123), GameError);
  assert.throws(() => sanitizeName('x'.repeat(25)), GameError);
});

test('balls are only rolled when the host rolls manually', async () => {
  const room = new BingoRoom();
  try {
    room.setPatternCell(0, true);
    room.startGame();
    await sleep(40);
    const state = room.getState();
    assert.equal(state.phase, 'playing');
    assert.equal(state.game.rolls.length, 0, 'no ball is rolled automatically');
    assert.equal(state.game.pauseReason, null);
    assert.equal('msUntilNextRoll' in state, false);

    const roll = room.rollNow();
    assert.ok(roll && LETTERS.includes(roll.letter));
    assert.equal(room.getState().game.rolls.length, 1);
  } finally {
    room.dispose();
  }
});

test('pattern is locked while playing and becomes editable after the game ends', () => {
  const room = new BingoRoom();
  try {
    fillPattern(room, BN_COLUMNS);
    room.startGame();
    const livePattern = [...room.getState().game.pattern];

    assert.throws(() => room.setPatternCell(2, true), /locked/i);
    assert.throws(() => room.clearPattern(), /locked/i);

    room.endGame();
    const ended = room.getState();
    assert.equal(ended.phase, 'ended');
    assert.deepEqual(ended.game.pattern, livePattern, 'ended session keeps its final pattern');

    room.setPatternCell(2, true);
    const edited = room.getState();
    assert.equal(edited.draft.pattern[2], true);
    assert.deepEqual(edited.game.pattern, livePattern, 'editing the draft does not change the ended session');
  } finally {
    room.dispose();
  }
});

test('manual mode rejects letters outside the pattern', () => {
  const room = new BingoRoom();
  try {
    fillPattern(room, BN_COLUMNS);

    assert.throws(
      () => room.setRollConfig({ mode: 'manual', letter: 'I' }),
      /not in the pattern/i,
    );

    room.setRollConfig({ mode: 'manual', letter: null });
    assert.throws(() => room.startGame(), /choose a letter/i);

    room.setRollConfig({ mode: 'manual', letter: 'N' });
    room.startGame();
    assert.equal(room.getState().game.chosenLetter, 'N');

    assert.throws(
      () => room.setRollConfig({ mode: 'manual', letter: 'G' }),
      /not in the pattern/i,
    );
    assert.throws(
      () => room.setRollConfig({ mode: 'manual', letter: 'I' }),
      /not in the pattern/i,
    );
  } finally {
    room.dispose();
  }
});

test('manual mode rolls only the chosen letter, then returns to random', () => {
  const room = new BingoRoom();
  try {
    fillPattern(room, BN_COLUMNS);
    room.setRollConfig({ mode: 'manual', letter: 'B' });
    room.startGame();

    for (let i = 0; i < 15; i += 1) {
      assert.equal(room.rollNow().letter, 'B');
    }
    const state = room.getState();
    assert.equal(state.phase, 'playing');
    assert.equal(state.game.rolls.length, 15);
    assert.ok(state.game.rolls.every((roll) => roll.letter === 'B'));
    assert.equal(new Set(state.game.rolls.map((roll) => roll.number)).size, 15);
    assert.equal(state.game.mode, 'random', 'a finished column returns to random');
    assert.equal(state.game.chosenLetter, null);
    assert.equal(state.game.pauseReason, null);

    assert.throws(
      () => room.setRollConfig({ mode: 'manual', letter: 'B' }),
      /no balls left/i,
    );
    assert.throws(
      () => room.setRollConfig({ mode: 'manual', letter: 'I' }),
      /not in the pattern/i,
    );

    room.setRollConfig({ mode: 'manual', letter: 'N' });
    assert.equal(room.getState().game.rolls.length, 15, 'switching letters does not roll immediately');
    assert.equal(room.rollNow().letter, 'N');
    assert.equal(room.getState().game.rolls.length, 16);
  } finally {
    room.dispose();
  }
});

test('random mode calls only pattern letters, never repeats, and stops when done', () => {
  const room = new BingoRoom();
  try {
    fillPattern(room, BN_COLUMNS);
    room.startGame();

    for (let i = 0; i < 30; i += 1) room.rollNow();
    const state = room.getState();
    assert.equal(state.game.rolls.length, 30);
    assert.ok(state.game.rolls.every((roll) => ['B', 'N'].includes(roll.letter)));
    assert.equal(new Set(state.game.rolls.map((roll) => `${roll.letter}-${roll.number}`)).size, 30);
    assert.deepEqual(state.game.remainingByLetter, { B: 0, I: 0, N: 0, G: 0, O: 0 });
    assert.match(state.game.pauseReason, /All balls/i);
    assert.throws(() => room.rollNow(), /All balls/i);
  } finally {
    room.dispose();
  }
});

test('ending a game stops rolling and unlocks the next pattern', () => {
  const room = new BingoRoom();
  try {
    fillPattern(room, DIAGONAL);
    room.startGame();
    room.endGame();

    const ended = room.getState();
    assert.equal(ended.phase, 'ended');
    assert.equal(ended.game.rolls.length, 0);
    assert.throws(() => room.rollNow(), /no game in play/i);

    room.clearPattern();
    fillPattern(room, patternFromRows(['X....', 'X....', 'X....', 'X....', 'X....']));
    assert.deepEqual(room.getState().draft.letters, ['B']);

    room.startGame();
    const next = room.getState();
    assert.equal(next.phase, 'playing');
    assert.notEqual(next.game.id, ended.game.id);
    assert.deepEqual(next.game.letters, ['B']);
    assert.equal(room.rollNow().letter, 'B');
  } finally {
    room.dispose();
  }
});

test('players join by name, reconnect by replacing their socket, and leave cleanly', () => {
  const room = new BingoRoom();
  try {
    const first = room.addPlayer('socket-1', '  Maria ');
    assert.equal(first.name, 'Maria');
    room.addPlayer('socket-2', 'Jon');
    assert.deepEqual(room.getState().players.map((player) => player.name), ['Maria', 'Jon']);

    room.addPlayer('socket-1', 'Maria Lopez');
    assert.deepEqual(room.getState().players.map((player) => player.name), ['Maria Lopez', 'Jon']);

    room.removePlayer('socket-1');
    assert.deepEqual(room.getState().players.map((player) => player.name), ['Jon']);
    assert.throws(() => room.addPlayer('socket-3', '   '), GameError);

    room.addPlayer('socket-a', 'Maria', 'browser-tab-1');
    room.addPlayer('socket-b', 'Maria', 'browser-tab-1');
    assert.equal(room.getState().players.length, 2, 'the same tab replaces its old entry after a reload');
    room.removePlayer('socket-a');
    assert.deepEqual(room.getState().players.map((player) => player.name), ['Jon', 'Maria']);
  } finally {
    room.dispose();
  }
});

test('many players can call bingo, winners can be several, and history keeps the pattern', () => {
  const room = new BingoRoom();
  try {
    fillPattern(room, BN_COLUMNS);
    room.addPlayer('socket-1', 'Maria');
    room.addPlayer('socket-2', 'Jon');
    room.addPlayer('socket-3', 'Ana');
    room.startGame();

    assert.throws(() => room.callBingo('missing'), /join the game/i);

    room.callBingo('socket-1');
    let state = room.getState();
    assert.equal(state.bingoCalls.length, 1);
    assert.equal(state.bingoCalls[0].name, 'Maria');
    assert.equal(state.bingoCalls[0].confirmed, false);

    room.callBingo('socket-1', true);
    room.callBingo('socket-2', true);
    state = room.getState();
    assert.deepEqual(state.bingoCalls.map((call) => [call.name, call.confirmed]), [
      ['Maria', true],
      ['Jon', true],
    ]);

    room.rollNow();
    room.endGame(['Maria', 'Jon', 'maria', '  ', 'Guest']);
    state = room.getState();
    assert.equal(state.phase, 'ended');
    assert.deepEqual(state.game.winners, ['Maria', 'Jon', 'Guest']);
    assert.deepEqual(state.bingoCalls, []);
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].no, 1);
    assert.equal(state.history[0].id, state.game.id);
    assert.deepEqual(state.history[0].winners, ['Maria', 'Jon', 'Guest']);
    assert.deepEqual(state.history[0].pattern, BN_COLUMNS);
    assert.equal(state.history[0].rolls, 1);

    room.startGame();
    assert.equal(room.getState().game.no, 2);
    assert.deepEqual(room.getState().bingoCalls, []);
    room.callBingo('socket-3', true);
    assert.deepEqual(room.getState().bingoCalls.map((call) => call.name), ['Ana']);
    room.continueGame();
    assert.deepEqual(room.getState().bingoCalls, []);
    assert.equal(room.getState().phase, 'playing');
    assert.throws(() => room.continueGame(), /no bingo call/i);

    room.endGame();
    state = room.getState();
    assert.equal(state.history.length, 2);
    assert.deepEqual(state.history[1].winners, []);
    assert.equal(state.history[1].rolls, 0);

    room.clearHistory();
    state = room.getState();
    assert.deepEqual(state.history, []);
    assert.equal(state.phase, 'ended');
    room.clearHistory();
    assert.deepEqual(room.getState().history, []);

    room.startGame();
    assert.equal(room.getState().game.no, 1, 'clearing recent winners restarts the game number');
    room.endGame(['Ana']);
    state = room.getState();
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].no, 1);
  } finally {
    room.dispose();
  }
});
