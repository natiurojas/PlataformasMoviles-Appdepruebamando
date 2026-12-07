'use strict';

const stage = document.getElementById('stage');
const object = document.getElementById('object');
const statusEl = document.getElementById('status');
const statusText = document.getElementById('statusText');
const clientsEl = document.getElementById('clients');
const posXEl = document.getElementById('posX');
const posYEl = document.getElementById('posY');
const lastActionEl = document.getElementById('lastAction');
const lastActionTopEl = document.getElementById('lastActionTop');
const analogDot = document.getElementById('analogDot');
const analogValue = document.getElementById('analogValue');
const wsUrlEl = document.getElementById('wsUrl');

const state = {
  x: 0.5,
  y: 0.5,
  ax: 0,
  ay: 0,
  lastAction: 'INICIO',
};

let socket = null;
let reconnectTimer = null;
let keyThrottle = 0;

const proto = location.protocol === 'https:' ? 'wss' : 'ws';
const wsUrl = `${proto}://${location.host}`;
wsUrlEl.textContent = wsUrl;

// ---------------------------------------------------------------------------
// Conexion WebSocket con reconexion automatica
// ---------------------------------------------------------------------------
function setStatus(kind, text) {
  statusEl.className = `status status--${kind}`;
  statusText.textContent = text;
}

function connect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;

  setStatus('connecting', 'Conectando...');

  const ws = new WebSocket(wsUrl);
  socket = ws;

  ws.addEventListener('open', () => {
    setStatus('on', 'Servidor conectado');
  });

  ws.addEventListener('message', (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    handleMessage(message);
  });

  ws.addEventListener('close', () => {
    if (socket !== ws) return;
    socket = null;
    setStatus('off', 'Sin conexion');
    clientsEl.textContent = '0 conexiones';
    reconnectTimer = setTimeout(connect, 1500);
  });

  ws.addEventListener('error', () => {
    // El evento close se encarga de reconectar.
    ws.close();
  });
}

function handleMessage(message) {
  if (message.type === 'hello') {
    setStatus('on', 'Servidor conectado');
    return;
  }

  if (message.type === 'clients') {
    updateClients(message.clients);
    return;
  }

  if (message.type !== 'state') return;

  if (typeof message.x === 'number') state.x = message.x;
  if (typeof message.y === 'number') state.y = message.y;
  if (typeof message.ax === 'number') state.ax = message.ax;
  if (typeof message.ay === 'number') state.ay = message.ay;
  if (typeof message.lastAction === 'string') state.lastAction = message.lastAction;

  render();

  if (typeof message.clients === 'number') updateClients(message.clients);
}

function updateClients(count) {
  clientsEl.textContent = count === 1 ? '1 conexion' : `${count} conexiones`;
}

// ---------------------------------------------------------------------------
// Dibujo del rectangulo y del joystick
// ---------------------------------------------------------------------------
function render() {
  const width = stage.clientWidth;
  const height = stage.clientHeight;

  const px = state.x * width;
  const py = state.y * height;

  object.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%)`;

  posXEl.textContent = `${(state.x * 100).toFixed(1)}%`;
  posYEl.textContent = `${(state.y * 100).toFixed(1)}%`;
  lastActionEl.textContent = state.lastAction;
  lastActionTopEl.textContent = state.lastAction;

  const maxOffset = 31;
  const offsetX = state.ax * maxOffset;
  const offsetY = -state.ay * maxOffset;
  analogDot.style.transform = `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`;

  analogValue.textContent = `x ${state.ax.toFixed(2)} \u00b7 y ${state.ay.toFixed(2)}`;
}

window.addEventListener('resize', render);

// ---------------------------------------------------------------------------
// Botones de prueba y teclado
// ---------------------------------------------------------------------------
function send(message) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
    return true;
  }
  return false;
}

document.querySelectorAll('[data-action]').forEach((button) => {
  button.addEventListener('click', () => {
    send({ action: button.dataset.action });
  });
});

const KEY_ACTIONS = {
  ArrowUp: 'UP',
  KeyW: 'UP',
  ArrowDown: 'DOWN',
  KeyS: 'DOWN',
  ArrowLeft: 'LEFT',
  KeyA: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyD: 'RIGHT',
  KeyR: 'RESET',
};

window.addEventListener('keydown', (event) => {
  const action = KEY_ACTIONS[event.code];
  if (!action) return;

  event.preventDefault();

  // La repeticion del teclado se envia como maximo cada 70 ms.
  const now = performance.now();
  if (event.repeat && now - keyThrottle < 70) return;
  keyThrottle = now;

  send({ action });
});

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
render();
connect();
