(function (global) {
  'use strict';

  const LETTERS = ['B', 'I', 'N', 'G', 'O'];
  const HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };

  const THEME_KEY = 'balintonBingo.theme';
  const root = global.document.documentElement;
  const themeQuery =
    typeof global.matchMedia === 'function'
      ? global.matchMedia('(prefers-color-scheme: dark)')
      : null;

  function readStoredTheme() {
    try {
      const value = global.localStorage.getItem(THEME_KEY);
      return value === 'dark' || value === 'light' ? value : null;
    } catch (error) {
      return null;
    }
  }

  function systemTheme() {
    return themeQuery && themeQuery.matches ? 'dark' : 'light';
  }

  function currentTheme() {
    return root.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    const meta = global.document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1726' : '#f5efe2');
    global.document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      const isDark = theme === 'dark';
      button.setAttribute('aria-pressed', String(isDark));
      button.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      button.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    });
  }

  function setTheme(theme) {
    applyTheme(theme);
    try {
      global.localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
      // The theme still works when storage is blocked.
    }
  }

  function toggleTheme() {
    setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  }

  applyTheme(readStoredTheme() || systemTheme());

  function wireThemeToggles() {
    applyTheme(currentTheme());
    global.document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      if (button.dataset.themeBound) return;
      button.dataset.themeBound = '1';
      button.addEventListener('click', toggleTheme);
    });
  }

  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', wireThemeToggles);
  } else {
    wireThemeToggles();
  }

  if (themeQuery) {
    const onSystemThemeChange = (event) => {
      if (!readStoredTheme()) applyTheme(event.matches ? 'dark' : 'light');
    };
    if (typeof themeQuery.addEventListener === 'function') {
      themeQuery.addEventListener('change', onSystemThemeChange);
    } else if (typeof themeQuery.addListener === 'function') {
      themeQuery.addListener(onSystemThemeChange);
    }
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
  }

  function pluralize(count, singular, plural) {
    const word = count === 1 ? singular : plural || `${singular}s`;
    return `${count} ${word}`;
  }

  function letterTileCounts(pattern) {
    const counts = Object.fromEntries(LETTERS.map((letter) => [letter, 0]));
    (pattern || []).forEach((filled, index) => {
      if (filled) counts[LETTERS[index % LETTERS.length]] += 1;
    });
    return counts;
  }

  function patternBoardHtml(pattern, options = {}) {
    const cells = pattern || [];
    const interactive = Boolean(options.interactive);
    const disabled = Boolean(options.disabled);
    const showCoords = Boolean(options.showCoords);
    const label = options.label || 'Bingo pattern';
    const extraClass = options.className ? ` ${options.className}` : '';

    let html = `<div class="pattern-board${extraClass}" role="${interactive ? 'group' : 'img'}" aria-label="${escapeHtml(label)}">`;
    html += '<div class="pattern-grid-letters" aria-hidden="true">';
    html += LETTERS.map((letter) => `<span class="grid-letter letter-${letter}">${letter}</span>`).join('');
    html += '</div><div class="pattern-grid">';

    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const index = row * 5 + col;
        const on = Boolean(cells[index]);
        const letter = LETTERS[col];
        const aria = `${letter} column, row ${row + 1}${on ? ', in pattern' : ', not in pattern'}`;
        const classes = `tile letter-${letter} ${on ? 'on' : 'off'}`;
        const inner = showCoords
          ? `<span class="tile-coord" aria-hidden="true">${letter}${row + 1}</span>`
          : '';

        if (interactive) {
          html += `<button type="button" class="${classes}" data-index="${index}" aria-pressed="${on}" aria-label="${aria}"${disabled ? ' disabled' : ''}>${inner}</button>`;
        } else {
          html += `<div class="${classes}" aria-hidden="true">${inner}</div>`;
        }
      }
    }

    html += '</div></div>';
    return html;
  }

  function ballHtml(letter, number, extraClass = '') {
    const classes = `bingo-ball ball-${letter}${extraClass ? ` ${extraClass}` : ''}`;
    return `<div class="${classes}" role="img" aria-label="Ball ${letter} ${number}"><span class="ball-letter" aria-hidden="true">${letter}</span><span class="ball-number" aria-hidden="true">${number}</span></div>`;
  }

  function waitingBallHtml(extraClass = '') {
    const classes = `bingo-ball ball-waiting${extraClass ? ` ${extraClass}` : ''}`;
    return `<div class="${classes}" aria-hidden="true"><span class="ball-letter">?</span><span class="ball-number">••</span></div>`;
  }

  function calledGridHtml(rolls) {
    const called = new Set((rolls || []).map((roll) => `${roll.letter}-${roll.number}`));
    const ranges = {
      B: [1, 15],
      I: [16, 30],
      N: [31, 45],
      G: [46, 60],
      O: [61, 75],
    };

    const columns = LETTERS.map((letter) => {
      const [min, max] = ranges[letter];
      const cells = [];
      for (let number = min; number <= max; number += 1) {
        const on = called.has(`${letter}-${number}`);
        cells.push(
          `<span class="call-cell${on ? ' is-called' : ''}" aria-label="${letter} ${number}${on ? ' called' : ''}">${number}</span>`,
        );
      }
      return `<div class="call-col letter-${letter}">
          <span class="call-col-letter" aria-hidden="true">${letter}</span>
          <div class="call-cells">${cells.join('')}</div>
        </div>`;
    }).join('');

    return `<div class="call-board" role="group" aria-label="Bingo called numbers">${columns}</div>`;
  }

  function calledListHtml(rolls, emptyText) {
    if (!rolls || !rolls.length) {
      return `<p class="empty-note">${escapeHtml(emptyText || 'No balls called yet.')}</p>`;
    }
    return rolls
      .slice()
      .reverse()
      .map(
        (roll) =>
          `<span class="called-chip ball-${roll.letter}"><span class="chip-letter">${roll.letter}</span><span class="chip-number">${roll.number}</span></span>`,
      )
      .join('');
  }

  function countdownHtml(label) {
    return `<div class="next-ball" data-countdown><div class="next-row"><span data-countdown-label>${escapeHtml(label)}</span></div><div class="progress" aria-hidden="true"><span class="progress-fill" data-countdown-bar></span></div></div>`;
  }

  function updateCountdownDom(root, deadlinePerf, intervalMs, labels = {}) {
    if (!root || deadlinePerf === null || deadlinePerf === undefined) return;
    const label = root.querySelector('[data-countdown-label]');
    const bar = root.querySelector('[data-countdown-bar]');
    if (!label || !bar) return;

    const interval = Number(intervalMs) > 0 ? Number(intervalMs) : 5000;
    const remaining = Math.max(0, deadlinePerf - performance.now());
    const prefix = labels.prefix || 'Next ball in';
    const rolling = labels.rolling || 'Rolling…';

    label.textContent = remaining <= 30 ? rolling : `${prefix} ${Math.ceil(remaining / 1000)}s`;
    const percent = Math.max(0, Math.min(100, (remaining / interval) * 100));
    bar.style.width = `${percent}%`;
  }

  let ballPopupTimer = null;
  let ballPopupHideTimer = null;

  function showBallPopup(letter, number, duration = 2500) {
    const popup = global.document.getElementById('ballPopup');
    if (!popup) return;

    popup.innerHTML = `<div class="ball-popup-card letter-${escapeHtml(letter)}" aria-label="${escapeHtml(letter)}-${escapeHtml(number)}">
        <span class="ball-popup-letter" aria-hidden="true">${escapeHtml(letter)}</span>
        <span class="ball-popup-number" aria-hidden="true">${escapeHtml(number)}</span>
      </div>`;
    popup.hidden = false;
    popup.classList.remove('is-visible');
    void popup.offsetWidth;
    popup.classList.add('is-visible');

    clearTimeout(ballPopupTimer);
    clearTimeout(ballPopupHideTimer);
    ballPopupTimer = setTimeout(() => {
      popup.classList.remove('is-visible');
      ballPopupHideTimer = setTimeout(() => {
        if (!popup.classList.contains('is-visible')) popup.hidden = true;
      }, 200);
    }, duration);
  }

  function showToast(message, tone = 'info') {
    let stack = document.getElementById('toastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'toastStack';
      stack.className = 'toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${tone}`;
    toast.textContent = message;
    stack.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    setTimeout(() => {
      toast.classList.remove('is-visible');
      setTimeout(() => toast.remove(), 250);
    }, 3400);
  }

  global.BingoUI = {
    LETTERS,
    ballHtml,
    calledGridHtml,
    calledListHtml,
    countdownHtml,
    escapeHtml,
    letterTileCounts,
    patternBoardHtml,
    pluralize,
    showBallPopup,
    showToast,
    updateCountdownDom,
    waitingBallHtml,
    currentTheme,
    setTheme,
    toggleTheme,
  };
})(window);
