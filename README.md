# 🏆 Olimpiadas del Caos

<img width="1917" height="876" alt="image" src="https://github.com/user-attachments/assets/e18fe031-aae3-4229-8c25-b7049a6a31f6" />


**Juego de mesa multijugador caótico en tiempo real (2–6 jugadores)** con 36 criaturas absurdas, fases de draft con narración por voz y un torneo de 4 carreras donde los poderes se encadenan sin piedad.

<p align="center">
  <a href="https://olimpiadas-del-caos.onrender.com">
    <img src="https://img.shields.io/badge/🎮_JUGAR_AHORA_ONLINE-FF6B35?style=for-the-badge&logoColor=white" alt="Jugar ahora online" />
  </a>
</p>

> ⏳ **Nota sobre el servidor:** Está alojado en el plan gratuito de Render. Si nadie ha entrado en los últimos 15 minutos, la primera carga puede tardar unos **30–50 segundos** mientras despierta el servidor. Después va fluido toda la partida.

![React](https://img.shields.io/badge/React_18-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=node.js&logoColor=white)
![Socket.io](https://img.shields.io/badge/Socket.io-010101?style=flat-square&logo=socket.io&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white)

---

## 🎯 ¿Cómo se juega?

1. **Crea una sala o únete por código.** Reúne de 2 a 6 participantes. El anfitrión puede completar la sala con bots o jugar en solitario contra ellos.
2. **Draft de atletas con voz:** Se presentan las criaturas una a una con narración TTS en español y cada jugador arma su equipo de 4 atletas entre **36 criaturas únicas** con poderes activos, pasivos y reactivos.
3. **4 carreras en tablero en "S":** En cada carrera eliges en secreto qué atleta sacar (sin repetir) sobre una pista de 31 casillas con casillas especiales, atajos (`12 → 18`) y reacciones en cadena.
4. **Podio final:** Suma puntos por puesto, casillas de bonificación y habilidades de tus criaturas para coronarte campeón del torneo.

---

## Circuitos y Alerta de Caos

El anfitrión elige el circuito antes de empezar. **Caos Clásico** mantiene las carreras 1 y 3 en la pista normal y las carreras 2 y 4 en Caos. Al elegir **Pista de Hielo**, **Campo Minado** o **Estadio Turbo**, las cuatro carreras se celebran en esa pista. Se conservan las puntuaciones y el orden de salida. El **Bestiario** permite consultar las 36 fichas y sus poderes desde el inicio o la sala.

La Alerta de Caos viene activada en las salas nuevas. Al comenzar las rondas 3, 6, 9 y siguientes múltiplos de tres, la ruleta elige un efecto para esa ronda. Cada participante en pista consume su turno normal incluso si debe levantarse o duerme. Los turnos extra disfrutan del efecto vigente sin avanzar el contador. Una baja o llegada a meta retira al corredor de la rotación.

| Alerta | Efecto |
|---|---|
| Dados Invertidos | Cada cara se convierte en 7 menos su valor antes de resolver los poderes. Un 1 activa los poderes de seis, incluido el Loro. Se invierte también el segundo dado antes de sumar o elegir el mayor. El registro y los Premios Absurdos conservan las caras originales. Las tiradas de orden y la moneda quedan fuera. |
| Pista Mojada | Un 1 en cualquiera de los dados provoca un tropiezo al terminar el movimiento y sus casillas. Se respetan las inmunidades y se evita duplicar una caída. |
| Viento a Favor | Añade una casilla por avance positivo con dado después de los modificadores. No mueve a quien pierde la tirada o usa un avance fijo, ni altera empujones o reacciones. |
| Fiebre del Oro | Cada casilla de puntuación concede dos puntos, incluidos los que se obtengan por desplazamientos reactivos. Los puntos por puesto y poderes se mantienen. |

## ✨ Características principales

* **Multijugador en tiempo real (PC y móvil):** Sin registros ni descargas; entra con el enlace y elige tu avatar y color.
* **36 criaturas y 10 efectos visuales:** Empujones, zancadillas, robos, teletransportes, turnos extra y reacciones encadenadas con protección anti-bucles.
* El motor es determinista con un generador inyectado. La suite automática cubre las reglas del torneo, el servidor y la interfaz.
* **Experiencia fluida:** Dados animados, cola secuencial de animaciones, modales de poder minimizables para inspeccionar el tablero, reconexión automática por sesión y gestión de AFK.

---

## 🏗️ Arquitectura del proyecto

Monorepo en TypeScript organizado en 4 workspaces:

```text
├── packages/
│   ├── shared/   # Tipos, esquemas Zod, catálogo y protocolo de eventos
│   └── engine/   # Motor determinista puro (draft, carreras, 36 poderes)
└── apps/
    ├── server/   # Servidor autoritativo Express + Socket.io y temporizadores
    └── web/      # Frontend en React 18, Vite, Tailwind, Framer Motion y Zustand
```

---

## 💻 Desarrollo local

Requisitos: **Node.js `^20.19.0` o `>=22.12.0`**.

```bash
# 1. Instalar dependencias
npm ci

# 2. Levantar servidor y frontend en paralelo (incluye acceso LAN para móvil)
npm run dev
```

* Frontend local: `http://localhost:5173`
* Backend / Healthcheck: `http://localhost:3000/health`

### Comandos útiles

```bash
npm run typecheck   # Comprobación de tipos en los 4 workspaces
npm test            # Ejecuta la suite completa de tests (Vitest)
npm run build       # Compila shared, engine, server y web
npm start           # Arranca el servidor de producción sirviendo apps/web/dist
```

---

## 🚀 Despliegue (Render)

El servidor sirve tanto los WebSockets como la web compilada en un único puerto (`process.env.PORT || 3000`):

* **Build Command:** `npm ci --include=dev && npm run build`
* **Start Command:** `npm start`
* **Environment Variable:** `NODE_ENV=production`
- En Railway, crea un servicio desde el repositorio. En Settings configura el [comando de build](https://docs.railway.com/builds/build-configuration) y el [comando de inicio](https://docs.railway.com/deployments/start-command). Define [Healthcheck Path](https://docs.railway.com/deployments/healthchecks) como `/health` y pulsa [Generate Domain](https://docs.railway.com/networking/public-networking) para obtener la URL pública.

Comprueba que `/health` devuelve `{"ok":true}` y que dos dispositivos pueden compartir una sala por la URL HTTPS. Las salas y los asientos viven en memoria. Un reinicio o despliegue interrumpe las partidas en curso. Consulta el [contrato del servidor](apps/server/README.md) para los plazos, la reconexión y los eventos.
