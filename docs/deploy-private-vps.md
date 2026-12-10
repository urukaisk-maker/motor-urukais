# Despliegue privado en un VPS

Esta configuración publica únicamente el editor en `127.0.0.1` del VPS. La API, PostgreSQL y Redis no tienen puertos publicados en el host. Accede al editor mediante un túnel SSH; no abras el puerto web en el firewall ni configures un proxy público.

> Flux sigue siendo un MVP sin autenticación propia y con protecciones SSRF incompletas. Este despliegue está pensado para pruebas privadas y solo para personas de confianza con acceso SSH al servidor. No lo expongas a Internet.

## Requisitos del VPS

- Linux con Docker Engine y el plugin Docker Compose.
- Acceso SSH autenticado, preferiblemente con clave pública.
- Espacio persistente para los volúmenes de PostgreSQL y Redis.
- Firewall configurado para permitir SSH y bloquear conexiones externas a `8080`.

## Instalación

Clona el repositorio ya fusionado en `master` y prepara secretos distintos para PostgreSQL y Redis:

```bash
git clone https://github.com/urukaisk-maker/motor-urukais.git
cd motor-urukais
cp deploy/private.env.example deploy/.env.private
openssl rand -hex 32
openssl rand -hex 32
chmod 600 deploy/.env.private
```

Pega los dos valores hexadecimales generados en `POSTGRES_PASSWORD` y `REDIS_PASSWORD` del archivo `deploy/.env.private`. Déjalos sin comillas y no los compartas ni los añadas a Git. El patrón `.env.*` del `.gitignore` excluye este archivo.

Valida la configuración y arranca el stack:

```bash
docker compose --env-file deploy/.env.private -f deploy/compose.private.yml config --quiet
docker compose --env-file deploy/.env.private -f deploy/compose.private.yml up -d --build
docker compose --env-file deploy/.env.private -f deploy/compose.private.yml ps
```

Comprueba que el firewall del VPS no permite conexiones entrantes a `8080`. El puerto está ligado a la interfaz loopback; no publiques ese binding en una interfaz pública.

## Acceso desde tu ordenador

Desde una terminal local, sustituye `USUARIO` y `HOST_DEL_VPS` por los datos de acceso SSH no secretos:

```bash
ssh -N -L 8080:127.0.0.1:8080 USUARIO@HOST_DEL_VPS
```

Mantén esa conexión abierta y visita <http://localhost:8080>. El túnel cifra el tráfico entre tu ordenador y el VPS. Solo los usuarios autorizados para iniciar sesión por SSH podrán abrir el editor.

## Actualizaciones y datos

Para instalar una versión posterior que ya esté en `master`:

```bash
git pull --ff-only origin master
docker compose --env-file deploy/.env.private -f deploy/compose.private.yml up -d --build
```

Para ver los registros:

```bash
docker compose --env-file deploy/.env.private -f deploy/compose.private.yml logs -f
```

Los datos se conservan en los volúmenes `postgres_data` y `redis_data`. No uses `docker compose down -v` salvo que quieras borrarlos. Prepara y prueba copias de seguridad externas antes de guardar datos importantes.
