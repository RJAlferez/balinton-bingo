'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const { BingoRoom, GameError } = require('./src/game');

const requestedPort = Number(process.env.PORT);
const PORT = Number.isInteger(requestedPort) && requestedPort > 0 ? requestedPort : 3000;
const useLan = process.argv.includes('--lan');
const HOST = useLan ? '0.0.0.0' : process.env.HOST || '127.0.0.1';
const DEFAULT_ADMIN_PATH = '/host/balinton-7k4q9m2x';

function resolveAdminPath(raw) {
  if (!raw) return DEFAULT_ADMIN_PATH;
  const trimmed = String(raw).trim();
  if (!trimmed) return DEFAULT_ADMIN_PATH;
  const adminPath = `/${trimmed.replace(/^\/+|\/+$/g, '')}`;
  if (adminPath === '/' || /^\/(api|socket\.io|js|css|admin(?:\.html)?)(\/|$)/i.test(adminPath)) {
    console.warn('ADMIN_PATH uses a reserved path. Using the default private host path.');
    return DEFAULT_ADMIN_PATH;
  }
  return adminPath;
}

const ADMIN_PATH = resolveAdminPath(process.env.ADMIN_PATH);
const HOST_PAGE = path.join(__dirname, 'host', 'admin.html');
const isDocker = (() => {
  try {
    return fs.existsSync('/.dockerenv');
  } catch {
    return false;
  }
})();

function resolvePublicHost(raw) {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  return trimmed.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/\/+$/, '');
}

const PUBLIC_HOST = resolvePublicHost(process.env.PUBLIC_HOST);

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 5000 });
const room = new BingoRoom();
const publicDir = path.join(__dirname, 'public');

app.disable('x-powered-by');
app.use(express.static(publicDir));

app.get(ADMIN_PATH, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.sendFile(HOST_PAGE);
});

app.get('/api/state', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(room.getState());
});

function broadcastState(state = room.getState()) {
  io.emit('state', state);
}

room.onChange = broadcastState;

function reply(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}

function handleAdminAction(payload = {}) {
  switch (payload.action) {
    case 'set-cell':
      room.setPatternCell(payload.index, payload.filled);
      break;
    case 'clear-pattern':
      room.clearPattern();
      break;
    case 'set-roll-mode':
      room.setRollConfig({ mode: payload.mode, letter: payload.letter });
      break;
    case 'start-game':
      room.startGame();
      break;
    case 'roll-now':
      room.rollNow();
      break;
    case 'end-game':
      room.endGame();
      break;
    default:
      throw new GameError('Unknown host action.');
  }
}

io.on('connection', (socket) => {
  socket.emit('state', room.getState());

  socket.on('state:get', (ack) => {
    reply(ack, { ok: true, state: room.getState() });
  });

  socket.on('player:join', (payload, ack) => {
    try {
      const player = room.addPlayer(
        socket.id,
        payload && payload.name,
        payload && payload.clientId,
      );
      reply(ack, { ok: true, player: { name: player.name } });
    } catch (error) {
      if (!(error instanceof GameError)) console.error(error);
      reply(ack, {
        ok: false,
        error: error instanceof GameError ? error.message : 'Could not join the game.',
      });
    }
  });

  socket.on('player:leave', (payload, ack) => {
    room.removePlayer(socket.id);
    reply(ack, { ok: true, state: room.getState() });
  });

  socket.on('admin:action', (payload, ack) => {
    try {
      handleAdminAction(payload && typeof payload === 'object' ? payload : {});
      reply(ack, { ok: true, state: room.getState() });
    } catch (error) {
      if (!(error instanceof GameError)) console.error(error);
      reply(ack, {
        ok: false,
        error:
          error instanceof GameError ? error.message : 'Could not complete that action.',
      });
    }
  });

  socket.on('disconnect', () => {
    room.removePlayer(socket.id);
  });
});

function getLanAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address);
    }
  }
  return addresses;
}

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Set PORT to a free port and try again.`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  BALINTON BINGO is ready.');
  console.log(`  Players:  http://localhost:${PORT}`);
  console.log(`  Host:     http://localhost:${PORT}${ADMIN_PATH}`);
  if (HOST === '0.0.0.0' || HOST === '::') {
    if (PUBLIC_HOST) {
      console.log('  Other devices on the same Wi-Fi can open:');
      console.log(`    http://${PUBLIC_HOST}:${PORT}`);
      console.log(`    http://${PUBLIC_HOST}:${PORT}${ADMIN_PATH}`);
    } else if (isDocker) {
      console.log('  Other devices: use this computer\'s Wi-Fi address, not the container address.');
      console.log('  Find it with ipconfig (IPv4 Address), for example 192.168.1.20.');
      console.log(`  Then open http://<that-address>:${PORT} on each device.`);
      console.log('  To show the full links here, set PUBLIC_HOST=<that-address>.');
    } else {
      const addresses = getLanAddresses();
      if (addresses.length) {
        console.log('  Phones on the same Wi-Fi can open:');
        for (const address of addresses) {
          console.log(`    http://${address}:${PORT}`);
        }
      } else {
        console.log('  No network address was found. Check this computer\'s Wi-Fi connection.');
      }
      console.log('  If phones cannot connect, allow Node.js through your firewall.');
    }
  }
  console.log('');
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  room.dispose();
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
