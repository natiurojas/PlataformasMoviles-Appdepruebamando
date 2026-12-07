# Mando WebSocket — Node.js + app Android

Servidor en **Node.js** que recibe por **WebSocket** los comandos de la app Android
`mando` (`com.example.rectangulo_node`) y mueve un rectangulo en una pagina web.

La app ya esta hecha: aqui solo esta la parte de Node y la pagina web.

---

## 1. Requisitos

- Node.js 18 o superior (`node -v`)
- PC y telefono conectados a la **misma red Wi-Fi**
- La app **mando** instalada en el telefono

## 2. Instalar y ejecutar

Abre una terminal en esta carpeta (`servidor-node`) y ejecuta:

```bash
npm install
npm start
```

Veras algo asi:

```text
  Mando WebSocket iniciado
  Web:       http://localhost:3000
  WebSocket: ws://localhost:3000
```

Abre en el navegador del PC:

```text
http://localhost:3000
```

## 3. Conectar el telefono

1. Averigua la IP local del PC:

   ```powershell
   ipconfig
   ```

   Busca la IPv4 de tu adaptador Wi-Fi, por ejemplo `192.168.1.50`.

2. En la app abre **Configuracion** y escribe:
   - **IP:** la IP del PC (ej. `192.168.1.50`)
   - **Puerto:** `3000`

   > La app trae por defecto `192.168.1.38:3000`. Cambiala por la IP de tu PC.

3. Entra a **Mando digital** o **Mando analogico** desde el menu.
4. La app mostrara el mensaje **"Conectado al servidor"** cuando logre conectarse.

Tambien puedes abrir la pagina desde el telefono con `http://IP_DEL_PC:3000`
para ver el rectangulo en la pantalla del telefono.

## 4. Permitir el puerto en el firewall de Windows

Si el telefono no conecta, abre **PowerShell como administrador** y ejecuta:

```powershell
New-NetFirewallRule -DisplayName "Mando WebSocket 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
```

Tambien puedes aceptar el aviso de Windows la primera vez que arranca Node
("Permitir acceso" en redes privadas).

## 5. Probar sin el telefono

Con el servidor corriendo, en otra terminal:

```bash
npm run simular
```

El simulador mueve el rectangulo con los cuatro botones y luego dibuja un circulo
con el joystick analogico. Tambien puedes usar las flechas o `W A S D` en la
pagina web, o los botones de la seccion **"Probar sin el mando"**.

---

## Protocolo que usa la app

La app se conecta a:

```text
ws://IP_DEL_PC:3000
```

### Mando digital

Cada boton envia un JSON de una sola linea:

```json
{"action":"UP"}
{"action":"DOWN"}
{"action":"LEFT"}
{"action":"RIGHT"}
```

### Mando analogico

Mientras se arrastra el joystick envia:

```json
{"x":0.42,"y":-0.17}
```

- `x` y `y` van de `-1` a `1`.
- `y` positivo es **arriba**.
- Al soltar el dedo la app envia `{"x":0,"y":0}` y el movimiento se detiene.

### Mensajes extra del servidor

El servidor tambien acepta estos comandos (no los envia la app, pero sirven para
probar):

```json
{"action":"STOP"}
{"action":"RESET"}
```

El servidor responde a los navegadores con mensajes de estado:

```json
{
  "type": "state",
  "x": 0.5,
  "y": 0.5,
  "ax": 0,
  "ay": 0,
  "lastAction": "INICIO",
  "clients": 1,
  "updatedAt": 1730000000000
}
```

`x` e `y` son la posicion del rectangulo en coordenadas `0..1`.
`ax` y `ay` son el vector actual del joystick.

---

## Estructura del proyecto

```text
servidor-node/
|-- server.js          Servidor HTTP + WebSocket y logica de movimiento
|-- simulador.js       Cliente de prueba (sin telefono)
|-- package.json
|-- public/
|   |-- index.html     Pagina web
|   |-- styles.css
|   `-- app.js         Conexion WebSocket y dibujo del rectangulo
`-- README.md
```

## Como funciona

- El servidor escucha en el puerto `3000` (`0.0.0.0`, accesible desde la red local).
- El mismo puerto sirve la pagina web y acepta la conexion WebSocket.
- El estado del rectangulo vive en el servidor: asi todos los navegadores ven lo mismo.
- Los botones digitales mueven `0.06` unidades por pulsacion.
- El joystick analogico mueve a `0.45` unidades por segundo segun el vector `x/y`.
- Si el telefono se desconecta con el joystick inclinado, el servidor detiene el movimiento.

Puedes cambiar esos valores al inicio de `server.js`:

```js
const STEP = 0.06;
const SPEED = 0.45;
```

## Problemas comunes

| Problema | Solucion |
| --- | --- |
| La app dice "Failed to connect" | Revisa la IP y el puerto en **Configuracion**. |
| No conecta desde el telefono | PC y telefono deben estar en la misma Wi-Fi; permite el puerto 3000 en el firewall. |
| La pagina no carga desde otro dispositivo | Usa `http://IP_DEL_PC:3000`, no `localhost`. |
| El rectangulo no se mueve | Abre la consola del navegador (F12) y revisa la conexion WebSocket. |
| `npm start` falla | Ejecuta primero `npm install`. |
| El puerto 3000 esta ocupado | Arranca con otro puerto: `$env:PORT=3001; npm start` (y configura ese puerto en la app). |

## Notas

- Se usa el paquete [`ws`](https://www.npmjs.com/package/ws), no Socket.IO: la app
  Android abre un WebSocket normal contra la raiz `/`.
- Esta pensado para una red local de clase; no tiene autenticacion.
