'use strict';

/**
 * Servidor del mando (Node.js + WebSocket)
 * ----------------------------------------
 * - Sirve la pagina web en http://IP_DEL_PC:3000
 * - Acepta WebSocket en ws://IP_DEL_PC:3000  (la app Android se conecta a la raiz)
 * - Recibe los mensajes de la app:
 *      {"action":"UP"} / DOWN / LEFT / RIGHT
 *      {"x":0.45,"y":-0.20}          (joystick analogico, rango -1..1)
 * - Mantiene el estado del rectangulo y lo envia a todos los navegadores conectados.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------------------------------------------------------------------------
// Configuracion del movimiento
// ---------------------------------------------------------------------------
const STEP = 0.06; // cuanto avanza el rectangulo con cada boton digital (0..1)
const SPEED = 0.45; // velocidad del joystick analogico (unidades por segundo)
const TICK_MS = 1000 / 60; // logica a 60 fps
const SEND_MS = 1000 / 20; // estado al navegador a 20 fps mientras se mueve

// ---------------------------------------------------------------------------
// Estado compartido (coordenadas normalizadas 0..1)
// ---------------------------------------------------------------------------
const state = {
  x: 0.5,
  y: 0.5,
  ax: 0, // vector analogico X (-1..1)
  ay: 0, // vector analogico Y (-1..1), positivo = arriba
  lastAction: 'INICIO',
  lastMessage: '',
  updatedAt: Date.now(),
};

const ACTIONS = new Set(['UP', 'DOWN', 'LEFT', 'RIGHT']);
let analogOwner = null;
let lastTick = Date.now();
let lastSent = 0;
let dirty = true;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clamp01 = (value) => clamp(value, 0, 1);
const round = (value) => Math.round(value * 10000) / 10000;

// ---------------------------------------------------------------------------
// Utilidades HTTP
// ---------------------------------------------------------------------------
const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.ico', 'image/x-icon'],
  ['.webmanifest', 'application/manifest+json'],
]);

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function serveStatic(req, res, pathname) {
  let requested = pathname;
  if (requested === '/') requested = '/index.html';

  let decoded;
  try {
    decoded = decodeURIComponent(requested);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Ruta no valida');
    return;
  }

  const relative = path.normalize(decoded).replace(/^([/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, relative);

  // Evita salir de la carpeta public/
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Acceso denegado');
    return;
  }

  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><meta charset="utf-8"><title>404</title>' +
          '<body style="font-family:system-ui;background:#0b1020;color:#e8ecff;padding:40px">' +
          '<h1>404</h1><p>No existe <code>' +
          String(pathname).replace(/[<>&"]/g, '') +
          '</code>.</p><p><a style="color:#7aa2ff" href="/">Volver al inicio</a></p>'
      );
      return;
    }

    const extension = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES.get(extension) || 'application/octet-stream',
      'Content-Length': stats.size,
      'Cache-Control': 'no-store',
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    fs.createReadStream(filePath).pipe(res);
  });
}

// ---------------------------------------------------------------------------
// Servidor HTTP + WebSocket (comparten el mismo puerto)
// ---------------------------------------------------------------------------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // Endpoint util para comprobar el estado desde el navegador o con curl.
  if (url.pathname === '/health') {
    sendJson(res, 200, { ok: true, ...snapshot() });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Metodo no permitido' });
    return;
  }

  serveStatic(req, res, url.pathname);
});

const wss = new WebSocketServer({ server });

function snapshot() {
  return {
    type: 'state',
    x: round(state.x),
    y: round(state.y),
    ax: round(state.ax),
    ay: round(state.ay),
    lastAction: state.lastAction,
    clients: wss.clients.size,
    updatedAt: state.updatedAt,
  };
}

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(payload) {
  const data = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(data);
  }
}

function moveWithAction(action) {
  switch (action) {
    case 'UP':
      state.y = clamp01(state.y - STEP);
      break;
    case 'DOWN':
      state.y = clamp01(state.y + STEP);
      break;
    case 'LEFT':
      state.x = clamp01(state.x - STEP);
      break;
    case 'RIGHT':
      state.x = clamp01(state.x + STEP);
      break;
    default:
      break;
  }
}

function handleRawMessage(raw, ws) {
  const text = raw.toString('utf8').trim();
  if (!text) return;

  let message;
  try {
    message = JSON.parse(text);
  } catch {
    // Tambien aceptamos comandos de texto plano: "UP", "DOWN", ...
    message = { action: text };
  }

  if (!message || typeof message !== 'object') return;

  let handled = false;
  let isAnalog = false;

  if (typeof message.action === 'string') {
    const action = message.action.trim().toUpperCase();

    if (ACTIONS.has(action)) {
      moveWithAction(action);
      state.lastAction = action;
      handled = true;
    } else if (action === 'STOP') {
      state.ax = 0;
      state.ay = 0;
      state.lastAction = 'STOP';
      analogOwner = null;
      handled = true;
    } else if (action === 'RESET' || action === 'CENTER') {
      state.x = 0.5;
      state.y = 0.5;
      state.ax = 0;
      state.ay = 0;
      state.lastAction = 'RESET';
      analogOwner = null;
      handled = true;
    }
  }

  // Mensaje del joystick analogico: {"x":0.12,"y":-0.80}
  if (typeof message.x === 'number' && typeof message.y === 'number') {
    state.ax = clamp(message.x, -1, 1);
    state.ay = clamp(message.y, -1, 1);
    state.lastAction = state.ax === 0 && state.ay === 0 ? 'ANALOGICO:STOP' : 'ANALOGICO';
    analogOwner = ws;
    handled = true;
    isAnalog = true;
  }

  if (!handled) {
    console.log('[?] Mensaje ignorado:', JSON.stringify(text.slice(0, 120)));
    return;
  }

  state.lastMessage = text.slice(0, 160);
  state.updatedAt = Date.now();
  dirty = true;

  // El analogico llega muchas veces por segundo: el bucle de 20 fps se encarga
  // de reenviarlo. Los botones y comandos puntuales se avisan al instante.
  if (!isAnalog) broadcast(snapshot());
}

wss.on('connection', (ws, req) => {
  const remote = req.socket.remoteAddress || 'desconocido';
  console.log(`[+] Cliente conectado (${remote}). Total: ${wss.clients.size}`);

  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  send(ws, {
    ...snapshot(),
    type: 'hello',
    mensaje: 'Conectado al servidor del mando',
  });
  send(ws, snapshot());

  ws.on('message', (data, isBinary) => {
    if (!isBinary) handleRawMessage(data, ws);
  });

  ws.on('close', () => {
    if (analogOwner === ws) {
      analogOwner = null;
      state.ax = 0;
      state.ay = 0;
      dirty = true;
    }
    console.log(`[-] Cliente desconectado. Total: ${wss.clients.size}`);
    broadcast({ type: 'clients', clients: wss.clients.size });
  });

  ws.on('error', (error) => {
    console.error('[!] Error de WebSocket:', error.message);
  });

  broadcast({ type: 'clients', clients: wss.clients.size });
});

// Detecta clientes "zombi" que se desconectaron sin cerrar el socket.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

wss.on('close', () => clearInterval(heartbeat));

// ---------------------------------------------------------------------------
// Bucle de simulacion: aplica el joystick analogico y avisa a los navegadores
// ---------------------------------------------------------------------------
setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - lastTick) / 1000, 0.1);
  lastTick = now;

  if (state.ax !== 0 || state.ay !== 0) {
    state.x = clamp01(state.x + state.ax * SPEED * dt);
    state.y = clamp01(state.y - state.ay * SPEED * dt);
    state.updatedAt = now;
    dirty = true;
  }

  if (dirty && now - lastSent >= SEND_MS) {
    lastSent = now;
    dirty = false;
    if (wss.clients.size > 0) broadcast(snapshot());
  }
}, TICK_MS);

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  Mando WebSocket iniciado');
  console.log(`  Web:       http://localhost:${PORT}`);
  console.log(`  WebSocket: ws://localhost:${PORT}`);
  console.log('');
  console.log('  En el telefono configura la IP del PC y el puerto ' + PORT + '.');
  console.log('  (ipconfig para ver la IP; ambos equipos en la misma Wi-Fi)');
  console.log('');
});

function shutdown() {
  console.log('\nCerrando servidor...');
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1001, 'Servidor apagado');
  wss.close(() => server.close(() => process.exit(0)));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
