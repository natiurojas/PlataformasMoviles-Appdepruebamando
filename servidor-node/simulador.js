'use strict';

/**
 * Simulador del mando (para probar sin el telefono).
 *
 * Uso:
 *   npm run simular
 *   WS_URL=ws://192.168.1.50:3000 npm run simular
 *
 * En Windows PowerShell:
 *   $env:WS_URL="ws://192.168.1.50:3000"; npm run simular
 */

const WebSocket = require('ws');

const url = process.env.WS_URL || 'ws://localhost:3000';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ws = new WebSocket(url);

ws.on('open', async () => {
  console.log(`Conectado a ${url}`);
  console.log('Enviando secuencia de prueba...\n');

  // Botones digitales
  for (const action of ['UP', 'RIGHT', 'DOWN', 'LEFT']) {
    ws.send(JSON.stringify({ action }));
    console.log(`-> {"action":"${action}"}`);
    await wait(550);
  }

  // Joystick analogico: un circulo completo.
  console.log('\n-> joystick analogico (circulo)');
  const steps = 120;
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    ws.send(
      JSON.stringify({
        x: Math.cos(angle),
        y: Math.sin(angle),
      })
    );
    await wait(20);
  }

  // Soltar el joystick (la app envia 0,0 al levantar el dedo).
  ws.send(JSON.stringify({ x: 0, y: 0 }));
  console.log('-> {"x":0,"y":0}');
  console.log('\nSecuencia terminada.');

  await wait(300);
  ws.close();
});

ws.on('error', (error) => {
  console.error(`No se pudo conectar a ${url}: ${error.message}`);
  console.error('Verifica que el servidor este corriendo (npm start).');
  process.exitCode = 1;
});
