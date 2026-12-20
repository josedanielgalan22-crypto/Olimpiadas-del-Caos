# Olimpiadas del Caos

Juego de mesa multijugador para 2 a 6 personas. Cada participante elige cuatro criaturas en dos drafts y usa una distinta en cada carrera. La sala comparte la pista en directo y el servidor resuelve las tiradas, los poderes y el podio.

## Desarrollo local

Usa Node.js 22.12 o posterior y npm. Desde la raíz del repositorio ejecuta

```sh
npm ci
npm run dev
```

Abre [Vite](http://localhost:5173) en dos pestañas. Crea una sala en una y escribe el código de cuatro letras en la otra. El anfitrión inicia la partida y puede avanzar una carta por pulsación durante cada presentación.

Para jugar desde un móvil, conecta ambos dispositivos a la misma Wi-Fi y abre la URL `Network` que imprime Vite. Permite el puerto 5173 en la red privada si el cortafuegos lo bloquea. Vite reenvía `/socket.io` y `/health` al servidor local del puerto 3000. El cliente siempre usa el mismo origen. El modo de desarrollo permite CORS abierto y está pensado para redes de confianza.

## Comprobaciones y arranque de producción

```sh
npm run typecheck
npm test
npm run build
npm start
```

El build compila en orden los paquetes compartidos, el motor, el servidor y la web. El arranque activa `NODE_ENV=production` y sirve `apps/web/dist`, las rutas de navegación de la SPA y Socket.io en un solo proceso. Escucha en `0.0.0.0` y toma el puerto de `PORT` o usa 3000. Detén el servidor de desarrollo si ya ocupa ese puerto. Prueba [la aplicación](http://localhost:3000) y [la comprobación de salud](http://localhost:3000/health).

## Despliegue en un único servicio

Usa la raíz del monorepo como directorio del servicio. Configura Node.js 22.12 o posterior, `NODE_ENV=production` y una sola instancia. Deja que la plataforma asigne `PORT`. La compilación requiere las dependencias de desarrollo, incluidos TypeScript y Vite.

| Plataforma | Instalación y build | Arranque |
| --- | --- | --- |
| Render | `npm ci --include=dev && npm run build` | `npm start` |
| Railway | `npm ci --include=dev && npm run build` | `npm start` |

- En [Render](https://render.com/docs/web-services), crea un **Web Service** con runtime Node, conecta el repositorio y rellena Build Command y Start Command. Configura `/health` como ruta de salud.
- En Railway, crea un servicio desde el repositorio. En Settings configura el [comando de build](https://docs.railway.com/builds/build-configuration) y el [comando de inicio](https://docs.railway.com/deployments/start-command). Define [Healthcheck Path](https://docs.railway.com/deployments/healthchecks) como `/health` y pulsa [Generate Domain](https://docs.railway.com/networking/public-networking) para obtener la URL pública.

Comprueba que `/health` devuelve `{"ok":true}` y que dos dispositivos pueden compartir una sala por la URL HTTPS. Las salas y los asientos viven en memoria. Un reinicio o despliegue interrumpe las partidas en curso. Consulta el [contrato del servidor](apps/server/README.md) para los plazos, la reconexión y los eventos.
