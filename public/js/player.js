(function () {
  'use strict';

  const {
    LETTERS,
    ballHtml,
    calledGridHtml,
    calledListHtml,
    escapeHtml,
    historyBarHtml,
    letterTileCounts,
    openHistoryPopup,
    patternBoardHtml,
    playBingoSound,
    playRollSound,
    showBallPopup,
    showToast,
    waitingBallHtml,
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
  const historyBar = document.getElementById('historyBar');
  const bingoPopup = document.getElementById('bingoPopup');

  const socket = io();
  let state = null;
  let playerName = readStoredName();
  let clientId = readClientId();
  let joined = false;
  let joining = false;
  let seenGameId = null;
  let seenBingoGameId = null;
  let bingoCallerKey = '';
  let lastRollSeq = 0;
  let animateRollSeq = null;
  let pendingRoll = null;
  let popupKey = '';
  let popupMode = 'main';
  let popupDismissed = false;
  let popupConfetti = '';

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
      if (pendingRoll && state && state.phase === 'playing' && state.game) {
        presentRoll(pendingRoll);
      }
      pendingRoll = null;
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

  function detectNewBingoCall(next) {
    const game = next.game;
    if (next.phase !== 'playing' || !game) {
      seenBingoGameId = null;
      bingoCallerKey = '';
      return false;
    }
    const calls = Array.isArray(next.bingoCalls) ? next.bingoCalls : [];
    const key = calls.map((call) => call.name).join('|');
    if (seenBingoGameId !== game.id) {
      seenBingoGameId = game.id;
      bingoCallerKey = key;
      return false;
    }
    if (key && key !== bingoCallerKey) {
      bingoCallerKey = key;
      return true;
    }
    bingoCallerKey = key;
    return false;
  }

  function presentRoll(roll) {
    animateRollSeq = roll.seq;
    playRollSound();
    showBallPopup(roll.letter, roll.number);
    setTimeout(() => {
      if (animateRollSeq === roll.seq) animateRollSeq = null;
    }, 700);
  }

  function applyState(next) {
    state = next;
    const roll = detectNewRoll(next);
    const newBingo = detectNewBingoCall(next);
    if (!joined) {
      if (roll) pendingRoll = roll;
      else if (next.phase !== 'playing') pendingRoll = null;
      renderBingoPopup();
      return;
    }
    if (newBingo) playBingoSound();
    if (roll) presentRoll(roll);
    render();
  }

  function sendCallBingo(confirm) {
    if (!socket.connected) {
      showToast('You are offline. Reconnecting…', 'error');
      return;
    }
    socket.timeout(5000).emit('player:call-bingo', { confirm }, (error, response) => {
      if (error) {
        showToast('The server did not answer. Try again.', 'error');
        return;
      }
      if (!response || !response.ok) {
        showToast((response && response.error) || 'Could not call bingo.', 'error');
        return;
      }
      if (response.state) applyState(response.state);
    });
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
      </div>
      ${patternBoardHtml(pattern, { label })}
      <div class="pattern-legend">
        <span class="label">Letters in play</span>
        <div class="letter-row">${letterChipsHtml(letters, pattern)}</div>
      </div>`;
  }

  function callsPanelHtml(rolls, options = {}) {
    const live = Boolean(options.live);
    const rolling = Boolean(options.rolling);
    const last = rolls.length ? rolls[rolls.length - 1] : null;
    const title = live ? 'Live calls' : 'Final calls';
    const latestLabel = live ? 'Latest ball' : 'Last ball';
    const emptyText = live ? 'No balls called yet.' : 'No balls were called.';

    return `<section class="panel live-panel" aria-label="${title}">
        <div class="panel-head">
          <h2>${title}</h2>
          <span class="count">${rolls.length}</span>
        </div>
        <div class="live-body">
          <div class="live-last" aria-live="polite">
            ${last ? ballHtml(last.letter, last.number, `ball-lg${rolling ? ' is-rolling' : ''}`) : waitingBallHtml('ball-lg')}
            <div>
              <p class="label">${latestLabel}</p>
              <strong>${last ? `${last.letter}-${last.number}` : 'No balls called yet'}</strong>
            </div>
          </div>
          ${options.pauseHtml || ''}
          <div class="live-recent">
            <p class="label live-recent-label">Latest calls</p>
            <div class="called-list live-calls" aria-label="Latest called balls">${calledListHtml(rolls, emptyText)}</div>
          </div>
          ${calledGridHtml(rolls)}
        </div>
      </section>`;
  }

  function makeConfetti(count = 46) {
    const colors = [
      'var(--ball-b)',
      'var(--ball-i)',
      'var(--ball-n)',
      'var(--ball-g)',
      'var(--ball-o)',
      'var(--gold)',
    ];
    let html = '<div class="confetti" aria-hidden="true">';
    for (let i = 0; i < count; i += 1) {
      const left = (Math.random() * 100).toFixed(1);
      const delay = Math.round(Math.random() * 1200);
      const time = 2400 + Math.round(Math.random() * 1800);
      const drift = Math.round((Math.random() - 0.5) * 160);
      const size = 6 + Math.round(Math.random() * 6);
      const color = colors[i % colors.length];
      const round = i % 3 === 0 ? ' is-round' : '';
      html += `<i class="confetti-piece${round}" style="left:${left}%;--fall-delay:${delay}ms;--fall-time:${time}ms;--drift:${drift}px;--piece:${size}px;background:${color}"></i>`;
    }
    return `${html}</div>`;
  }

  function renderBingoPopup() {
    if (!bingoPopup) return;
    const calls =
      joined && state && state.phase === 'playing' && state.game ? state.bingoCalls || [] : [];
    const key = calls.map((call) => `${call.name}:${call.at}:${call.confirmed ? 1 : 0}`).join('|');
    if (key !== popupKey) {
      popupKey = key;
      popupMode = 'main';
      popupDismissed = false;
      popupConfetti = key ? makeConfetti() : '';
    }

    if (!calls.length || popupDismissed) {
      if (!calls.length) bingoPopup.innerHTML = '';
      bingoPopup.classList.remove('is-visible');
      bingoPopup.hidden = true;
      return;
    }

    const mine = calls.find((call) => call.name === playerName) || null;
    const confirmedMine = Boolean(mine && mine.confirmed);
    const confirmedCalls = calls.filter((call) => call.confirmed);
    const game = state.game;
    const topText = confirmedMine
      ? 'You called bingo'
      : confirmedCalls.length
        ? `${confirmedCalls.map((call) => escapeHtml(call.name)).join(', ')} called bingo`
        : 'Bingo call';
    const nameLine = calls
      .map((call) => (call.name === playerName ? 'You' : escapeHtml(call.name)))
      .join(', ');
    const callButton = `<button type="button" class="btn btn-gold" data-bingo-action="call"${confirmedMine ? ' disabled' : ''}>${confirmedMine ? 'Bingo called' : 'Call Bingo'}</button>`;

    let cardHtml;
    let actionsHtml;
    if (popupMode === 'pattern') {
      cardHtml = `<div class="bingo-popup-head">
          <p class="bingo-popup-top">${topText}</p>
          <h2 id="bingoPopupTitle" class="bingo-popup-title bingo-popup-title-sm">Called balls</h2>
        </div>
        <div class="bingo-popup-calls">${callsPanelHtml(game.rolls, { live: true })}</div>`;
      actionsHtml = `<button type="button" class="btn btn-outline" data-bingo-action="back">Back</button>${callButton}`;
    } else {
      let sub;
      if (confirmedMine) sub = 'Wait for the host to check your card.';
      else if (mine) sub = 'Tap Call Bingo to tell the host.';
      else if (confirmedCalls.length) sub = 'The host is checking the cards.';
      else sub = 'Tap Call Bingo if your card also has bingo.';
      cardHtml = `<p class="bingo-popup-top">${topText}</p>
        <h2 id="bingoPopupTitle" class="bingo-popup-title">BINGO!</h2>
        <p class="bingo-popup-name">${nameLine}</p>
        <p class="bingo-popup-sub">${sub}</p>`;
      actionsHtml = `<button type="button" class="btn btn-outline" data-bingo-action="view">View Pattern</button>${callButton}`;
    }

    bingoPopup.innerHTML = `${popupConfetti}<div class="bingo-popup-card${popupMode === 'pattern' ? ' bingo-popup-wide' : ''}" role="document">
        <button type="button" class="bingo-popup-close" data-bingo-action="close" aria-label="Close">×</button>
        ${cardHtml}
        <div class="bingo-popup-actions">${actionsHtml}</div>
      </div>`;
    bingoPopup.hidden = false;
    if (!bingoPopup.classList.contains('is-visible')) {
      void bingoPopup.offsetWidth;
      bingoPopup.classList.add('is-visible');
    }
  }

  function renderHistory() {
    if (!historyBar) return;
    const history = state && Array.isArray(state.history) ? state.history : [];
    if (!history.length) {
      historyBar.hidden = true;
      historyBar.innerHTML = '';
      return;
    }
    historyBar.hidden = false;
    historyBar.innerHTML = historyBarHtml(history);
  }

  function renderLive() {
    const game = state.game;
    const last = game.rolls.length ? game.rolls[game.rolls.length - 1] : null;
    const rolling = Boolean(last && last.seq === animateRollSeq);
    const pauseHtml = game.pauseReason
      ? `<div class="pause-box"><strong>Paused</strong><span>${escapeHtml(game.pauseReason)}</span></div>`
      : '';
    const myCall = (state.bingoCalls || []).some((call) => call.name === playerName && call.confirmed);

    return `<div class="play-layout">
      <div class="play-main">
        ${callsPanelHtml(game.rolls, { live: true, rolling, pauseHtml })}
      </div>

      <section class="panel pattern-panel" aria-label="Current pattern">
        ${patternSectionHtml(game.pattern, game.letters, 'Current pattern', 'Current pattern')}
      </section>
    </div>
    <div class="call-bingo-bar">
      <button type="button" class="btn btn-gold btn-call-bingo" id="callBingoBtn"${myCall ? ' disabled' : ''}>${myCall ? 'Bingo called' : 'Call Bingo'}</button>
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

    const body = state.phase === 'playing' && state.game ? renderLive() : renderWaiting();

    stage.innerHTML = body;
    renderHistory();
    renderBingoPopup();
  }

  function changeName() {
    if (socket.connected) socket.emit('player:leave', {}, () => {});
    joined = false;
    playerName = '';
    seenGameId = null;
    seenBingoGameId = null;
    bingoCallerKey = '';
    lastRollSeq = 0;
    animateRollSeq = null;
    pendingRoll = null;
    popupKey = '';
    popupMode = 'main';
    popupDismissed = false;
    popupConfetti = '';
    renderBingoPopup();
    if (historyBar) {
      historyBar.hidden = true;
      historyBar.innerHTML = '';
    }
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

  stage.addEventListener('click', (event) => {
    const button = event.target.closest('#callBingoBtn');
    if (!button || button.disabled) return;
    const already = Boolean(
      state && (state.bingoCalls || []).some((call) => call.name === playerName),
    );
    sendCallBingo(already);
  });

  if (historyBar) {
    historyBar.addEventListener('click', (event) => {
      const card = event.target.closest('[data-history-no]');
      if (!card || !state) return;
      const no = Number(card.dataset.historyNo);
      const entry = (state.history || []).find((item) => item.no === no);
      if (entry) openHistoryPopup(entry);
    });
  }

  if (bingoPopup) {
    bingoPopup.addEventListener('click', (event) => {
      if (event.target === bingoPopup) {
        popupDismissed = true;
        renderBingoPopup();
        return;
      }
      const button = event.target.closest('[data-bingo-action]');
      if (!button || button.disabled) return;
      const action = button.dataset.bingoAction;
      if (action === 'close') {
        popupDismissed = true;
        renderBingoPopup();
      } else if (action === 'view') {
        popupMode = 'pattern';
        renderBingoPopup();
      } else if (action === 'back') {
        popupMode = 'main';
        renderBingoPopup();
      } else if (action === 'call') {
        sendCallBingo(true);
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && bingoPopup && !bingoPopup.hidden) {
      popupDismissed = true;
      renderBingoPopup();
    }
  });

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
