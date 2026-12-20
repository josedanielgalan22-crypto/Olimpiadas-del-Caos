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

1. **Crea una sala o únete por código:** El host crea una partida, comparte el código de 4 letras y se unen entre **2 y 6 jugadores** desde PC o móvil.
2. **Draft de atletas con voz:** Se presentan las criaturas una a una con narración TTS en español y cada jugador arma su equipo de 4 atletas entre **36 criaturas únicas** con poderes activos, pasivos y reactivos.
3. **4 carreras en tablero en "S":** En cada carrera eliges en secreto qué atleta sacar (sin repetir) sobre una pista de 31 casillas con casillas especiales, atajos (`12 → 18`) y reacciones en cadena.
4. **Podio final:** Suma puntos por puesto, casillas de bonificación y habilidades de tus criaturas para coronarte campeón del torneo.

---

## ✨ Características principales

* **Multijugador en tiempo real (PC y móvil):** Sin registros ni descargas; entra con el enlace y elige tu avatar y color.
* **36 criaturas y 10 efectos visuales:** Empujones, zancadillas, robos, teletransportes, turnos extra y reacciones encadenadas con protección anti-bucles.
* **Motor 100 % determinista:** Toda la lógica del juego está desacoplada de la red y validada con **182 tests automatizados**.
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
