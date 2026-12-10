# Arquitectura

Flux es un monorepo pequeño en TypeScript para automatizaciones visuales y secuenciales. El alcance inicial se limita a un disparador webhook, seguido de nodos de transformación y solicitudes HTTP. No se admiten ramas, subflujos ni código proporcionado por el usuario.

## Componentes

- `apps/web`: editor visual e historial de ejecuciones en React + Vite. El navegador usa rutas relativas `/api`; Vite las redirige a la API.
- `apps/api`: API Fastify para definiciones de flujos, recepción de webhooks y consulta de ejecuciones. Valida los flujos antes de guardarlos o ejecutarlos.
- `apps/worker`: consumidor BullMQ. La cola transporta IDs de ejecución; las cargas y resultados parciales se guardan en el almacén.
- `packages/engine`: validador de grafos e intérprete secuencial con pocas dependencias. Sus pruebas no necesitan PostgreSQL, Redis, navegador ni red.
- `packages/runtime`: coordinación de ejecuciones y solicitudes HTTP salientes con controles iniciales.
- `packages/store`: persistencia PostgreSQL cuando se configura `DATABASE_URL`; el modo rápido `npm run dev` usa un adaptador en memoria.

## Ciclo de ejecución

1. Un cliente envía JSON a `POST /api/webhooks/:flowId`.
2. La API rechaza flujos inactivos o no válidos, guarda una ejecución en estado `queued` y añade su ID a Redis.
3. El worker marca la ejecución como `running`, registra el inicio, resultado y salida de cada nodo y, al final, guarda `succeeded` o `failed`.
4. La interfaz consulta `GET /api/executions` y `GET /api/executions/:id` para mostrar el progreso y los resultados parciales.

Los flujos son actualmente grafos acíclicos lineales: exactamente un webhook, sin ciclos, una conexión entrante por nodo posterior y como máximo una conexión saliente por nodo. Las expresiones de transformación solo interpolan `{{path.to.value}}`; no ejecutan JavaScript. La API guarda una instantánea del flujo en cada ejecución, por lo que los cambios posteriores no alteran una ejecución ya encolada.

## Modos locales

- Inicio rápido en el host (`npm run dev`): la API usa almacenamiento en memoria y una cola integrada para desarrollo. Los datos se pierden al reiniciar y no hay un worker independiente.
- Docker Compose: PostgreSQL guarda flujos y ejecuciones; Redis y BullMQ distribuyen los trabajos al worker independiente.

El job `compose-smoke` de GitHub Actions construye este stack en un runner con Docker, envía un flujo de un solo webhook a través de Redis y del worker, detiene y recrea todos los servicios sin borrar los volúmenes y comprueba que el flujo y la ejecución sigan disponibles.

Los reintentos automáticos de la cola están desactivados (`attempts: 1`). Se conservan los resultados de cada nodo si una ejecución falla. `POST /api/executions/:id/retry` permite un reintento manual explícito: crea una ejecución nueva con la instantánea y la carga originales y avisa que los efectos externos HTTP podrían repetirse si el servicio receptor no admite idempotencia.
