# Flux — estudio visual de flujos

![Ilustración del estudio Flux: automatizaciones conectadas en una interfaz oscura con acentos naranjas](apps/web/public/workflow-glow.png)

**Flux** es un MVP de automatización visual hecho con TypeScript. Diseña un flujo secuencial que recibe un webhook, transforma datos JSON y envía una petición HTTP. Actívalo, envía un evento de prueba e inspecciona el estado y el resultado parcial de cada nodo.

**Autor:** Manuel Casimiro Carrasco · **Licencia:** MIT · **Estado:** MVP de portafolio

> **Alcance del MVP:** nodos webhook, transformación y petición HTTP. No incluye ramas, subflujos, código arbitrario ni almacén de credenciales. Los reintentos son manuales; una petición HTTP externa puede repetirse y no se garantiza entrega exactamente una vez.

## El flujo de ejemplo

![Diagrama conceptual del flujo webhook, transformación JSON y petición HTTP](docs/images/flux-flow-example.png)

El ejemplo reproducible está en [`examples/webhook-transform-http.json`](examples/webhook-transform-http.json). El destino HTTP de muestra es `api.example.com`, un valor de ejemplo: cámbialo por un endpoint público que controles antes de enviar una petición real.

## Funcionalidades y criterios del MVP

- Editar visualmente un flujo secuencial **webhook → transformación → petición HTTP**.
- Validar IDs de nodos, conexiones, disparador, ciclos y conexiones entrantes.
- Ejecutar nodos en orden y conservar resultados por nodo tanto si la ejecución termina bien como si falla.
- Procesar ejecuciones con Redis/BullMQ y workers en Docker Compose.
- Guardar flujos y ejecuciones en PostgreSQL en el modo Compose.
- Guardar una instantánea del flujo con cada ejecución.
- Reintentar manualmente una ejecución fallida como una nueva ejecución; las acciones externas pueden duplicarse.

**Antes de un despliegue multiusuario:** faltan autenticación, autorización, aislamiento entre usuarios y credenciales cifradas. No expongas esta versión a usuarios no confiables.

## Arquitectura y estructura

- `apps/web/` — editor y visor de ejecuciones: React + Vite.
- `apps/api/` — API Fastify y recepción de webhooks.
- `apps/worker/` — worker de ejecución BullMQ.
- `packages/engine/` — validador del grafo e intérprete secuencial, probado sin infraestructura.
- `packages/runtime/` — ejecución de nodos y peticiones HTTP con controles iniciales contra SSRF.
- `packages/store/` — persistencia PostgreSQL y adaptador en memoria para desarrollo.
- `examples/` — flujo de ejemplo.
- `docs/architecture.md` y `docs/security.md` — arquitectura, límites y riesgos conocidos.

La ilustración de cabecera y el diagrama del flujo son recursos visuales del proyecto; no son capturas de una instancia en producción.

## Arrancar en local desde la terminal

Requisitos: Node.js 20 o posterior y npm 10 o posterior.

```bash
npm install
npm run dev
```

Abre la URL de Vite que se muestra en la terminal (normalmente `http://localhost:5173`). Este modo rápido usa almacenamiento en memoria y un ejecutor integrado; **los datos se pierden al reiniciar**. El flujo de ejemplo se crea automáticamente.

## Arrancar el stack completo con Docker Compose

Con Docker Engine y el plugin Docker Compose instalados:

```bash
cp .env.example .env
docker compose up --build
```

Abre `http://localhost:5173`. Compose configura la web, API, worker independiente, PostgreSQL y Redis. Los datos se guardan en el volumen `postgres_data`. Para detenerlo sin borrar los datos:

```bash
docker compose down
```

Para eliminar también los volúmenes y los datos locales de prueba, usa `docker compose down -v`.

Para un VPS privado, usa la configuración separada de producción en [`docs/deploy-private-vps.md`](docs/deploy-private-vps.md). Publica el editor solo en la interfaz local del servidor y accede mediante un túnel SSH; Flux todavía no está preparado para exponerse a Internet.

La sandbox de desarrollo donde se preparó este README no tiene Docker instalado, por lo que aquí no se pudo arrancar Compose manualmente. En cambio, el workflow de GitHub Actions **sí valida Compose en un runner con Docker**: construye el stack, ejecuta un flujo webhook a través de Redis y el worker, baja y recrea los servicios sin borrar los volúmenes y comprueba que los datos persistan.

## Comprobaciones

```bash
npm test
npm run typecheck
npm run build
```

Las pruebas del motor sustituyen las peticiones HTTP; no llaman a servicios externos. Para probar una petición real, configura un endpoint público que controles, guarda el flujo, actívalo y pulsa **Test workflow**. El editor envía un evento JSON de muestra; consulta la sección de ejecuciones para ver los resultados de cada nodo.

## API rápida

- `GET /api/flows` — listar flujos.
- `POST /api/flows` — validar y guardar un flujo.
- `PATCH /api/flows/:id` — activar o pausar un flujo.
- `POST /api/webhooks/:id` — ejecutar un flujo activo con un cuerpo JSON; responde `202` y devuelve el ID de ejecución.
- `GET /api/executions` y `GET /api/executions/:id` — consultar el estado y los resultados por nodo.
- `POST /api/executions/:id/retry` — crear una nueva ejecución a partir de una ejecución fallida; puede repetir efectos externos.
- `GET /health` — estado del proceso y de la cola.

## Seguridad y límites conocidos

Flux es un MVP educativo, no un servicio listo para producción. La protección SSRF del nodo HTTP es incompleta, no hay autenticación para la API ni para los webhooks, y todavía no existe un almacén cifrado de credenciales. No lo expongas a Internet ni lo uses con cargas no confiables. Consulta [`docs/security.md`](docs/security.md) antes de probar integraciones reales.

## Autoría y licencia

© 2026 Manuel Casimiro Carrasco. Publicado bajo la licencia [MIT](LICENSE).
