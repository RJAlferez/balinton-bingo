(function () {
  'use strict';

  const {
    LETTERS,
    ballHtml,
    calledGridHtml,
    calledListHtml,
    escapeHtml,
    letterTileCounts,
    patternBoardHtml,
    showBallPopup,
    showToast,
    waitingBallHtml,
  } = window.BingoUI;

  const els = {
    statusBar: document.getElementById('statusBar'),
    playersBar: document.getElementById('playersBar'),
    builderHint: document.getElementById('builderHint'),
    builderGrid: document.getElementById('builderGrid'),
    clearBtn: document.getElementById('clearBtn'),
    eligibleRow: document.getElementById('eligibleRow'),
    rollCard: document.getElementById('rollCard'),
    actionCard: document.getElementById('actionCard'),
    liveCard: document.getElementById('liveCard'),
    historyBar: document.getElementById('historyBar'),
  };

  const socket = io();
  let state = null;
  let busy = false;
  let busyAction = null;
  let seenGameId = null;
  let lastRollSeq = 0;
  let animateRollSeq = null;
  let winnerDraft = '';
  let winnerDraftKey = '';

  function pluralLetters(count) {
    return `${count} letter${count === 1 ? '' : 's'}`;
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

  function sendAction(payload) {
    if (busy) return;
    if (!socket.connected) {
      showToast('You are offline. Reconnecting…', 'error');
      return;
    }

    busy = true;
    busyAction = payload.action;
    render();

    socket.timeout(6000).emit('admin:action', payload, (error, response) => {
      busy = false;
      busyAction = null;

      if (error) {
        showToast('The server did not answer. Try again.', 'error');
        render();
        return;
      }
      if (!response || !response.ok) {
        showToast((response && response.error) || 'Could not complete that action.', 'error');
        render();
        return;
      }
      if (response.state) applyState(response.state);
      else render();
    });
  }

  function render() {
    if (!state) {
      els.statusBar.innerHTML =
        '<div class="status-left"><span class="state-mark" aria-hidden="true"></span><strong>Connecting…</strong></div>';
      return;
    }
    if (!state.bingoCall) {
      winnerDraft = '';
      winnerDraftKey = '';
    }
    const active = document.activeElement;
    const typingWinner = Boolean(active && active.id === 'winnerInput');
    const caret = typingWinner ? active.selectionStart : null;

    renderStatus();
    renderPlayersBar();
    renderHistory();
    renderBuilder();
    renderRollCard();
    renderActionCard();
    renderLiveCard();

    if (typingWinner) {
      const input = document.getElementById('winnerInput');
      if (input) {
        input.focus();
        try {
          if (caret !== null) input.setSelectionRange(caret, caret);
        } catch (error) {
          // Some input states do not support caret placement.
        }
      }
    }
  }

  function renderHistory() {
    if (!els.historyBar) return;
    const history = Array.isArray(state.history) ? state.history : [];
    if (!history.length) {
      els.historyBar.hidden = true;
      els.historyBar.innerHTML = '';
      return;
    }
    els.historyBar.hidden = false;
    const items = history
      .slice()
      .reverse()
      .map(
        (entry) => `<div class="history-chip${entry.winner ? '' : ' is-empty'}" role="listitem">
          <span class="history-no">Game ${entry.no}</span>
          <strong class="history-winner">${entry.winner ? escapeHtml(entry.winner) : 'No winner'}</strong>
          <span class="history-meta">${entry.rolls} ball${entry.rolls === 1 ? '' : 's'} called</span>
        </div>`,
      )
      .join('');
    els.historyBar.innerHTML = `<div class="history-box">
        <div class="history-head">
          <span class="label">Games played</span>
          <span class="count">${history.length}</span>
        </div>
        <div class="history-track" role="list" tabindex="0" aria-label="Games played">${items}</div>
      </div>`;
  }

  function renderStatus() {
    const playing = state.phase === 'playing';
    const game = state.game;
    const pattern = playing ? game.pattern : state.draft.pattern;
    const tiles = pattern.filter(Boolean).length;
    const playerWord = state.players.length === 1 ? 'player' : 'players';

    let mark = '';
    let title = 'No game in play';
    let sub = 'Tap tiles to build the pattern.';
    let stats = [
      `<span><b>${state.players.length}</b> ${playerWord}</span>`,
      `<span><b>${tiles}</b> tiles</span>`,
    ];

    if (playing) {
      mark = 'is-live';
      title = `Live · Session ${escapeHtml(game.id)}`;
      sub = 'Pattern locked';
      stats = [
        `<span><b>${state.players.length}</b> ${playerWord}</span>`,
        `<span><b>${tiles}</b> tiles</span>`,
        `<span><b>${game.rolls.length}</b> called</span>`,
      ];
    } else if (state.phase === 'ended' && game) {
      mark = 'is-ended';
      title = `Ended · Session ${escapeHtml(game.id)}`;
      sub = 'Pattern unlocked';
      stats = [
        `<span><b>${state.players.length}</b> ${playerWord}</span>`,
        `<span><b>${game.rolls.length}</b> balls called</span>`,
      ];
    }

    if (playing && state.bingoCall) {
      stats = [
        ...stats,
        `<span class="bingo-stat"><b>${escapeHtml(state.bingoCall.name)}</b> called Bingo</span>`,
      ];
    }
    els.statusBar.classList.toggle('is-bingo', Boolean(playing && state.bingoCall));

    els.statusBar.innerHTML = `<div class="status-left">
        <span class="state-mark ${mark}" aria-hidden="true"></span>
        <strong>${title}</strong>
        <span class="status-sub">${escapeHtml(sub)}</span>
      </div>
      <div class="host-stats">${stats.join('')}</div>`;
  }

  function renderPlayersBar() {
    const names = state.players.map((player) => player.name);
    const list = names.length
      ? `<div class="player-list">${names.map((name) => `<span class="player-chip">${escapeHtml(name)}</span>`).join('')}</div>`
      : '<span class="players-empty">No players have joined yet.</span>';

    els.playersBar.innerHTML = `<span class="label">Players</span><span class="count">${names.length}</span>${list}`;
  }

  function renderBuilder() {
    const playing = state.phase === 'playing';
    const pattern = playing ? state.game.pattern : state.draft.pattern;
    const tiles = pattern.filter(Boolean).length;
    const counts = letterTileCounts(pattern);

    els.clearBtn.disabled = playing || busy || tiles === 0;
    els.clearBtn.textContent = busy && busyAction === 'clear-pattern' ? 'Clearing…' : 'Clear';

    els.builderHint.innerHTML = playing
      ? `<span class="lock-tag">Locked</span>Pattern is locked for Session ${escapeHtml(state.game.id)}. End the game to edit it.`
      : tiles === 0
        ? 'Tap tiles to add them to the pattern.'
        : 'Tap tiles to add or remove them. Only letters with a tile are called.';

    els.builderGrid.innerHTML = patternBoardHtml(pattern, {
      interactive: true,
      disabled: playing || busy,
      showCoords: false,
      label: 'Editable bingo pattern',
    });
    els.builderGrid.classList.toggle('is-locked', playing);

    els.eligibleRow.innerHTML = LETTERS.map((letter) => {
      const count = counts[letter];
      const active = count > 0;
      const title = active
        ? `${count} tile${count === 1 ? '' : 's'} in column ${letter}`
        : `No ${letter} tiles`;
      return `<span class="letter-stat">
          <span class="letter-chip ${active ? `is-on letter-${letter}` : 'is-off'}" title="${escapeHtml(title)}">${letter}</span>
          ${active ? `<span class="letter-count" aria-label="${count} tile${count === 1 ? '' : 's'}">${count}</span>` : ''}
        </span>`;
    }).join('');
  }

  function renderRollCard() {
    const playing = state.phase === 'playing';
    const game = state.game;
    const draft = state.draft;
    const mode = playing ? game.mode : draft.mode;
    const chosen = playing ? game.chosenLetter : draft.chosenLetter;
    const letters = playing ? game.letters : draft.letters;
    const remaining = playing ? game.remainingByLetter : null;
    const counts = letterTileCounts(playing ? game.pattern : draft.pattern);
    const usableLetters = letters.filter((letter) => !playing || remaining[letter] > 0);

    const randomSelected = mode === 'random';
    const bingoBlocked = Boolean(playing && state.bingoCall);

    let help;
    if (bingoBlocked) {
      help = `Bingo called by ${state.bingoCall.name}. Check the card, then continue or end the game.`;
    } else if (randomSelected) {
      if (playing) {
        help = usableLetters.length
          ? `Press Roll to call a random ball from letters with balls left: ${usableLetters.join(', ')}. Other letters are skipped.`
          : 'All balls for this pattern are called. End the game to start a new round.';
      } else {
        help = 'Roll picks a random ball from the letters in the pattern. Other letters are skipped.';
      }
    } else if (!chosen) {
      help = 'Pick a letter below, or press Roll for random letters.';
    } else {
      help = playing
        ? `Press Roll to call a ${chosen} ball. ${remaining[chosen]} left. Click ${chosen} again to return to random.`
        : `Press Roll to call only ${chosen} balls. Click ${chosen} again to return to random.`;
    }

    const warn =
      playing && game.pauseReason
        ? `<p class="warn-text">${escapeHtml(game.pauseReason)}</p>`
        : '';

    const letterButtons = LETTERS.map((letter) => {
      const inPattern = letters.includes(letter);
      const left = playing ? remaining[letter] : null;
      const usable = inPattern && (!playing || left > 0);
      const selected = mode === 'manual' && chosen === letter;
      let meta;
      if (!inPattern) meta = 'Not in pattern';
      else if (playing) meta = left > 0 ? `${left} left` : 'All called';
      else meta = `${counts[letter]} tile${counts[letter] === 1 ? '' : 's'}`;

      const aria = playing
        ? `Call only ${letter}${inPattern ? `, ${left} ball${left === 1 ? '' : 's'} left` : ', not in pattern'}`
        : `Call only ${letter}${inPattern ? '' : ', not in pattern'}`;

      return `<button type="button" class="letter-pick letter-${letter}${selected ? ' is-selected' : ''}${usable ? '' : ' is-unusable'}" data-letter="${letter}" aria-pressed="${selected}" aria-label="${escapeHtml(aria)}"${!usable || busy || bingoBlocked ? ' disabled' : ''}>
          <span class="pick-ball" aria-hidden="true">${letter}</span>
          <span class="pick-meta">${escapeHtml(meta)}</span>
        </button>`;
    }).join('');

    const randomDisabled =
      busy || bingoBlocked || (playing && (usableLetters.length === 0 || Boolean(game.pauseReason)));
    els.rollCard.innerHTML = `<div class="panel-head">
        <h2>2. Roll</h2>
        <button type="button" class="roll-choice${randomSelected ? ' is-selected' : ''}" data-choice="random" aria-pressed="${randomSelected}" aria-label="${playing ? 'Roll the next ball' : 'Roll random balls from the pattern'}"${randomDisabled ? ' disabled' : ''}>Roll</button>
      </div>
      <div class="letter-picker" role="group" aria-label="Choose how balls are rolled">
        ${letterButtons}
      </div>
      <p class="hint">${escapeHtml(help)}</p>
      ${warn}`;
  }

  function renderBingoCallCard(call) {
    const key = `${call.name}|${call.at}`;
    if (key !== winnerDraftKey) {
      winnerDraftKey = key;
      winnerDraft = call.name;
    }
    const names = state.players.map((player) => player.name);
    if (call.name && !names.includes(call.name)) names.unshift(call.name);

    return `<p class="label">Bingo call</p>
      <h2>${escapeHtml(call.name)} called Bingo!</h2>
      <p class="call-copy">${call.confirmed ? 'The player confirmed the call. ' : ''}Check the card first. Then continue the game, or end it and pick the winner.</p>
      <label class="winner-label" for="winnerInput">Winner name</label>
      <input id="winnerInput" class="name-input winner-input" type="text" maxlength="24" autocomplete="off" list="winnerOptions" value="${escapeHtml(winnerDraft)}" placeholder="Type or pick a name">
      <datalist id="winnerOptions">${names.map((name) => `<option value="${escapeHtml(name)}"></option>`).join('')}</datalist>
      <div class="call-actions">
        <button type="button" class="btn btn-gold btn-block" id="endWinnerBtn"${busy ? ' disabled' : ''}>${busy && busyAction === 'end-game' ? 'Ending…' : 'End game & save winner'}</button>
        <button type="button" class="btn btn-outline btn-block" id="continueBtn"${busy ? ' disabled' : ''}>${busy && busyAction === 'continue-game' ? 'Continuing…' : 'Continue game'}</button>
      </div>
      <p class="footnote">Ending the game saves the winner to the history at the top of the page.</p>`;
  }

  function renderActionCard() {
    const playing = state.phase === 'playing';
    const game = state.game;
    const draft = state.draft;
    const starting = busy && busyAction === 'start-game';
    const ending = busy && busyAction === 'end-game';
    const call = state.bingoCall;

    let html;

    if (playing && game && call) {
      html = renderBingoCallCard(call);
    } else if (playing && game) {
      const tiles = game.pattern.filter(Boolean).length;
      const facts = `<div class="facts">
          <span><b>${game.rolls.length}</b> called</span>
          <span><b>${tiles}</b> tiles</span>
          <span><b>${state.players.length}</b> players</span>
        </div>`;
      const endButton = `<button type="button" class="btn btn-end btn-block" id="endBtn"${busy ? ' disabled' : ''}>${ending ? 'Ending…' : 'End game & unlock pattern'}</button>`;

      if (game.pauseReason) {
        html = `<p class="label">Live · Session ${escapeHtml(game.id)}</p>
          <h2>Rolls paused</h2>
          <div class="pause-box"><strong>Paused</strong><span>${escapeHtml(game.pauseReason)}</span></div>
          ${facts}
          ${endButton}`;
      } else {
        let summary;
        if (game.mode === 'random') {
          summary = 'Press Roll to call a random ball from pattern letters that still have balls.';
        } else {
          const left = game.remainingByLetter[game.chosenLetter] || 0;
          summary = `Press Roll to call only ${game.chosenLetter}. ${left} ball${left === 1 ? '' : 's'} left. Click ${game.chosenLetter} again to return to random.`;
        }

        html = `<p class="label">Live · Session ${escapeHtml(game.id)}</p>
          <h2>Manual roll</h2>
          <p class="call-copy">${escapeHtml(summary)}</p>
          ${facts}
          ${endButton}`;
      }
    } else {
      const tiles = draft.pattern.filter(Boolean).length;
      const letters = draft.letters;
      let problem = '';
      if (tiles === 0) problem = 'Pick at least one tile to start.';
      else if (draft.mode === 'manual' && !draft.chosenLetter) {
        problem = 'Pick a letter to call, or press Roll for random letters.';
      }

      const canStart = !problem && !busy && socket.connected;
      const ready =
        draft.mode === 'manual'
          ? `Only ${draft.chosenLetter} balls will be called.`
          : `Random calls using ${letters.join(', ')}.`;

      html = `<p class="label">3. Start</p>
        <h2>${state.phase === 'ended' ? 'Start the next game' : 'Start the game'}</h2>
        <p class="call-copy">${escapeHtml(problem || ready)}</p>
        <div class="facts">
          <span><b>${tiles}</b> tiles</span>
          <span><b>${pluralLetters(letters.length)}</b></span>
          <span><b>${state.players.length}</b> waiting</span>
        </div>
        <button type="button" class="btn btn-gold btn-block" id="startBtn"${canStart ? '' : ' disabled'}>${starting ? 'Starting…' : 'Start game'}</button>
        <p class="footnote">Rolls are manual. Press Roll during the game to call each ball. Pattern locks until you end the game.</p>`;
    }

    els.actionCard.innerHTML = html;
  }

  function renderLiveCard() {
    const game = state.game;
    if (!game) {
      els.liveCard.hidden = true;
      els.liveCard.innerHTML = '';
      return;
    }
    els.liveCard.hidden = false;

    const last = game.rolls.length ? game.rolls[game.rolls.length - 1] : null;
    const live = game.status === 'playing';

    const rolling = Boolean(last && last.seq === animateRollSeq);
    els.liveCard.innerHTML = `<div class="panel-head">
        <h2>${live ? 'Live calls' : 'Final calls'}</h2>
        <span class="count">${game.rolls.length}</span>
      </div>
      <div class="live-body">
        <div class="live-last">
          ${last ? ballHtml(last.letter, last.number, `ball-lg${rolling ? ' is-rolling' : ''}`) : waitingBallHtml('ball-lg')}
          <div>
            <p class="label">${live ? 'Latest ball' : 'Last ball'}</p>
            <strong>${last ? `${last.letter}-${last.number}` : 'No balls called yet'}</strong>
          </div>
        </div>
        <div class="live-recent">
          <p class="label live-recent-label">Latest calls</p>
          <div class="called-list live-calls" aria-label="Latest called balls">${calledListHtml(game.rolls, 'No balls called yet.')}</div>
        </div>
        ${calledGridHtml(game.rolls)}
      </div>`;
  }

  els.builderGrid.addEventListener('click', (event) => {
    const tile = event.target.closest('button.tile[data-index]');
    if (!tile || busy || !state || state.phase === 'playing') return;
    const index = Number(tile.dataset.index);
    if (!Number.isInteger(index)) return;
    sendAction({ action: 'set-cell', index, filled: !state.draft.pattern[index] });
  });

  els.clearBtn.addEventListener('click', () => {
    if (busy || !state || state.phase === 'playing') return;
    sendAction({ action: 'clear-pattern' });
  });

  els.rollCard.addEventListener('click', (event) => {
    const button = event.target.closest('[data-letter], [data-choice]');
    if (!button || busy || button.disabled || !state) return;
    const playing = state.phase === 'playing';
    const config = playing ? state.game : state.draft;

    if (button.dataset.choice === 'random') {
      if (playing) {
        sendAction({ action: 'roll-now' });
        return;
      }
      if (config.mode === 'random') return;
      sendAction({ action: 'set-roll-mode', mode: 'random' });
      return;
    }

    const letter = button.dataset.letter;
    if (config.mode === 'manual' && config.chosenLetter === letter) {
      sendAction({ action: 'set-roll-mode', mode: 'random' });
      return;
    }
    sendAction({ action: 'set-roll-mode', mode: 'manual', letter });
  });

  els.actionCard.addEventListener('input', (event) => {
    if (event.target && event.target.id === 'winnerInput') winnerDraft = event.target.value;
  });

  els.actionCard.addEventListener('click', (event) => {
    const startButton = event.target.closest('#startBtn');
    if (startButton) {
      if (busy || startButton.disabled) return;
      sendAction({ action: 'start-game' });
      return;
    }
    const continueButton = event.target.closest('#continueBtn');
    if (continueButton) {
      if (busy || continueButton.disabled) return;
      sendAction({ action: 'continue-game' });
      return;
    }
    const endWinnerButton = event.target.closest('#endWinnerBtn');
    if (endWinnerButton) {
      if (busy || endWinnerButton.disabled) return;
      const input = document.getElementById('winnerInput');
      const name = String((input && input.value) || '').trim();
      if (!name) {
        showToast('Type or pick a winner name first.', 'error');
        if (input) input.focus();
        return;
      }
      winnerDraft = name;
      sendAction({ action: 'end-game', winner: name });
      return;
    }
    const endButton = event.target.closest('#endBtn');
    if (endButton) {
      if (busy || endButton.disabled) return;
      sendAction({ action: 'end-game' });
    }
  });

  socket.on('connect', () => {
    if (state) render();
  });

  socket.on('disconnect', () => {
    busy = false;
    busyAction = null;
    if (state) render();
  });

  socket.on('state', applyState);

  render();
})();
