# Seguridad y límites del MVP

Flux es un proyecto educativo, no un servicio multiusuario reforzado. No lo expongas a usuarios no confiables ni a Internet sin una revisión adicional.

## Solicitudes HTTP salientes y SSRF

El runtime solo admite URLs HTTP(S) sin credenciales incrustadas, bloquea localhost y rangos privados/reservados conocidos tras resolver DNS, desactiva redirecciones, aplica un límite de 10 segundos y acota el texto de error. Son medidas iniciales de defensa en profundidad, no una garantía completa contra SSRF: DNS puede cambiar entre la validación y la conexión (DNS rebinding), y el editor todavía no aplica una lista de destinos permitidos. Para producción, fija las direcciones resueltas en la capa de conexión, aplica políticas de salida de red fuera del proceso y, preferiblemente, permite solo destinos aprobados. No ejecutes workers en una red que permita alcanzar metadatos de nube, planos de control o servicios administrativos internos.

## Secretos y autenticación

El MVP no tiene autenticación, aislamiento entre usuarios, almacén de credenciales ni cifrado de secretos. No pongas secretos en las definiciones de flujo, salidas de nodos, cuerpos de petición, registros ni ejemplos. Antes de exponer la gestión de webhooks o el historial, añade autenticación y autorización. Si se incorporan credenciales, cífralas con una clave gestionada fuera de PostgreSQL (por ejemplo, mediante un KMS o un secreto inyectado), ocúltalas de registros/resultados y define un proceso de rotación.

## Efectos duplicados y reintentos

La cola está configurada para un intento. Aun así, un cliente puede repetir un webhook o un worker puede perder su confirmación después de realizar el efecto externo; por tanto, una petición HTTP puede entregarse más de una vez. Flux no garantiza efectos exactamente una vez. Usa una clave de idempotencia si el destino la admite y trata el ID de ejecución como identificador de auditoría. El reintento manual solo está disponible para ejecuciones fallidas y crea una ejecución nueva con el flujo y la carga originales; puede repetir efectos externos. Úsalo con cuidado.

## Otras medidas operativas

- Restringe `CORS_ORIGIN` en despliegues compartidos. El modo local de desarrollo permite orígenes de vista previa.
- Añade firmas/autenticación de webhook, límites de tamaño y de frecuencia por flujo, cuotas por usuario, registros de auditoría y límites de retención antes de producción.
- Trata Redis y PostgreSQL como servicios privados de confianza; en entornos alojados, usa TLS, autenticación y secretos gestionados.
- La ejecución de código, las ramas, los subflujos, los encabezados arbitrarios y la gestión de credenciales quedan fuera del alcance del MVP.
