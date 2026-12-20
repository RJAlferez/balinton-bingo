(function () {
  'use strict';

  const {
    LETTERS,
    ballHtml,
    calledListHtml,
    escapeHtml,
    letterTileCounts,
    patternBoardHtml,
    pluralize,
    showBallPopup,
    showToast,
  } = window.BingoUI;

  const STORAGE_KEY = 'balintonBingo.playerName';
  const CLIENT_KEY = 'balintonBingo.playerId';

  const loginView = document.getElementById('loginView');
  const playerView = document.getElementById('playerView');
  const stage = document.getElementById('stage');
  const loginForm = document.getElementById('loginForm');
  const nameInput = document.getElementById('nameInput');
  const loginError = document.getElementById('loginError');
  const submitBtn = document.getElementById('joinBtn');
  const playerNameLabel = document.getElementById('playerNameLabel');
  const changeNameBtn = document.getElementById('changeNameBtn');

  const socket = io();
  let state = null;
  let playerName = readStoredName();
  let clientId = readClientId();
  let joined = false;
  let joining = false;
  let seenGameId = null;
  let lastRollSeq = 0;
  let animateRollSeq = null;

  function readStoredName() {
    try {
      return sessionStorage.getItem(STORAGE_KEY) || '';
    } catch (error) {
      return '';
    }
  }

  function storeName(name) {
    try {
      if (name) sessionStorage.setItem(STORAGE_KEY, name);
      else sessionStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      // The game still works when storage is blocked.
    }
  }

  function makeClientId() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    return `player-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function readClientId() {
    try {
      const stored = sessionStorage.getItem(CLIENT_KEY);
      if (stored) return stored;
      const created = makeClientId();
      sessionStorage.setItem(CLIENT_KEY, created);
      return created;
    } catch (error) {
      return makeClientId();
    }
  }

  function setJoinButton() {
    const offline = !socket.connected;
    submitBtn.disabled = joining || offline;
    submitBtn.textContent = joining ? 'Joining…' : offline ? 'Connecting…' : 'Join the game';
  }

  function showPlayerView() {
    loginView.classList.add('hidden');
    playerView.classList.remove('hidden');
    playerNameLabel.textContent = playerName;
  }

  function showLoginView() {
    playerView.classList.add('hidden');
    loginView.classList.remove('hidden');
  }

  function joinCurrent(rawName, options = {}) {
    const silent = Boolean(options.silent);
    if (joining) return;
    if (!socket.connected) {
      if (!silent) loginError.textContent = 'Still connecting. Try again in a moment.';
      setJoinButton();
      return;
    }

    joining = true;
    setJoinButton();

    socket.timeout(6000).emit('player:join', { name: rawName, clientId }, (error, response) => {
      joining = false;
      setJoinButton();

      if (error || !response || !response.ok) {
        joined = false;
        if (silent) {
          storeName('');
          nameInput.value = String(rawName || '');
          playerName = '';
        }
        loginError.textContent =
          (response && response.error) ||
          (error ? 'The server did not answer. Try again.' : 'Could not join the game.');
        showLoginView();
        return;
      }

      joined = true;
      playerName = response.player.name;
      storeName(playerName);
      loginError.textContent = '';
      playerNameLabel.textContent = playerName;
      showPlayerView();
      render();
    });
  }

  function detectNewRoll(next) {
    const game = next.game;
    if (!game) {
      seenGameId = null;
      lastRollSeq = 0;
      return null;
    }
    const last = game.rolls.length ? game.rolls[game.rolls.length - 1] : null;
    if (seenGameId !== game.id) {
      seenGameId = game.id;
      lastRollSeq = last ? last.seq : 0;
      return null;
    }
    if (last && last.seq !== lastRollSeq) {
      lastRollSeq = last.seq;
      return last;
    }
    return null;
  }

  function applyState(next) {
    state = next;
    if (!joined) return;
    const roll = detectNewRoll(next);
    if (roll) {
      animateRollSeq = roll.seq;
      showBallPopup(roll.letter, roll.number);
      setTimeout(() => {
        if (animateRollSeq === roll.seq) animateRollSeq = null;
      }, 700);
    }
    render();
  }

  function letterChipsHtml(letters, pattern) {
    const active = new Set(letters || []);
    const counts = letterTileCounts(pattern);
    return LETTERS.map((letter) => {
      const on = active.has(letter);
      const count = counts[letter] || 0;
      return `<span class="letter-stat">
          <span class="letter-chip ${on ? `is-on letter-${letter}` : 'is-off'}" aria-label="${letter} ${on ? 'is in play' : 'is not in the pattern'}">${letter}</span>
          ${on && count > 0 ? `<span class="letter-count" aria-label="${count} tile${count === 1 ? '' : 's'}">${count}</span>` : ''}
        </span>`;
    }).join('');
  }

  function patternSectionHtml(pattern, letters, title, label) {
    return `<div class="panel-head">
        <h2>${escapeHtml(title)}</h2>
        <span class="label">Session ${escapeHtml(state.game.id)}</span>
      </div>
      ${patternBoardHtml(pattern, { label })}
      <div class="pattern-legend">
        <span class="label">Letters in play</span>
        <div class="letter-row">${letterChipsHtml(letters, pattern)}</div>
      </div>`;
  }

  function renderLive() {
    const game = state.game;
    const rolls = game.rolls;
    const last = rolls.length ? rolls[rolls.length - 1] : null;

    const rolling = Boolean(last && last.seq === animateRollSeq);
    const latestVisual = last
      ? ballHtml(last.letter, last.number, `ball-xl${rolling ? ' is-rolling' : ''}`)
      : '<div class="bingo-ball ball-waiting ball-xl" aria-hidden="true"><span class="ball-letter">?</span><span class="ball-number">••</span></div>';

    const nextBlock = game.pauseReason
      ? `<div class="pause-box"><strong>Paused</strong><span>${escapeHtml(game.pauseReason)}</span></div>`
      : `<p class="now-wait">${last ? 'Waiting for the host to roll the next ball.' : 'Waiting for the host to roll the first ball.'}</p>`;

    const callMarkup = last
      ? `<p class="call">${last.letter}-${last.number}</p>`
      : '<p class="call call-text">Waiting for first ball</p>';

    const subcopy = last ? `Ball ${rolls.length} of this game` : 'The host rolls each ball.';

    return `<div class="play-layout">
      <div class="play-main">
        <section class="panel now-panel" aria-label="Latest ball">
          <div class="now-meta">
            <span class="live-tag"><span class="live-dot" aria-hidden="true"></span>Live</span>
            <span>Session ${escapeHtml(game.id)}</span>
            <span>${escapeHtml(pluralize(state.players.length, 'player'))}</span>
          </div>
          <div class="now-body">
            ${latestVisual}
            <div class="now-copy" aria-live="polite">
              <p class="label">${last ? 'Latest ball' : 'Get ready'}</p>
              ${callMarkup}
              <p class="now-sub">${escapeHtml(subcopy)}</p>
              ${nextBlock}
            </div>
          </div>
        </section>

        <section class="panel calls-panel" aria-label="Called balls">
          <div class="panel-head">
            <h2>Called balls</h2>
            <span class="count">${rolls.length}</span>
          </div>
          <div class="called-list">${calledListHtml(rolls, 'No balls called yet.')}</div>
        </section>
      </div>

      <section class="panel pattern-panel" aria-label="Current pattern">
        ${patternSectionHtml(game.pattern, game.letters, 'Current pattern', `Current pattern for session ${game.id}`)}
      </section>
    </div>`;
  }

  function renderEnded() {
    const game = state.game;
    return `<div class="play-layout">
      <div class="play-main">
        <section class="panel ended-panel" aria-label="Game ended">
          <p class="label">Session ${escapeHtml(game.id)} ended</p>
          <h1>Game over.</h1>
          <p class="muted">You're still in as ${escapeHtml(playerName)}. The next game will show up here.</p>
        </section>

        <section class="panel calls-panel" aria-label="Called balls">
          <div class="panel-head">
            <h2>Called balls</h2>
            <span class="count">${game.rolls.length}</span>
          </div>
          <div class="called-list">${calledListHtml(game.rolls, 'No balls were called.')}</div>
        </section>
      </div>

      <section class="panel pattern-panel" aria-label="Pattern played">
        ${patternSectionHtml(game.pattern, game.letters, 'Pattern played', `Pattern played in session ${game.id}`)}
      </section>
    </div>`;
  }

  function renderWaiting() {
    const balls = LETTERS.map(
      (letter) => `<span class="mini-ball ball-${letter}" aria-hidden="true">${letter}</span>`,
    ).join('');

    return `<section class="panel waiting-panel" aria-live="polite">
        <div class="mini-balls" aria-hidden="true">${balls}</div>
        <p class="label">You're in as ${escapeHtml(playerName)}</p>
        <h1>Waiting for the host to start.</h1>
        <p class="muted">The balls and pattern will show up here.</p>
      </section>`;
  }

  function render() {
    if (!joined || !state) return;
    playerNameLabel.textContent = playerName;

    let body;
    if (state.phase === 'playing' && state.game) body = renderLive();
    else if (state.phase === 'ended' && state.game) body = renderEnded();
    else body = renderWaiting();

    stage.innerHTML = body;
  }

  function changeName() {
    if (socket.connected) socket.emit('player:leave', {}, () => {});
    joined = false;
    playerName = '';
    seenGameId = null;
    lastRollSeq = 0;
    animateRollSeq = null;
    storeName('');
    stage.innerHTML = '';
    playerNameLabel.textContent = '';
    nameInput.value = '';
    loginError.textContent = '';
    showLoginView();
    setJoinButton();
    nameInput.focus();
  }

  loginForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (joining) return;
    loginError.textContent = '';
    const rawName = nameInput.value;
    if (!rawName.trim()) {
      loginError.textContent = 'Enter your name to join.';
      nameInput.focus();
      return;
    }
    joinCurrent(rawName, { silent: false });
  });

  nameInput.addEventListener('input', () => {
    if (loginError.textContent) loginError.textContent = '';
  });

  changeNameBtn.addEventListener('click', changeName);

  socket.on('connect', () => {
    setJoinButton();
    if (playerName) joinCurrent(playerName, { silent: true });
  });

  socket.on('disconnect', () => {
    const wasJoined = joined;
    joined = false;
    setJoinButton();
    if (wasJoined) showToast('Connection lost. Reconnecting…', 'error');
  });

  socket.on('connect_error', () => {
    setJoinButton();
  });

  socket.on('state', applyState);

  if (playerName) nameInput.value = playerName;
  setJoinButton();
})();
