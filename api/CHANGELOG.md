# Changelog · API

Cambios notables del API de Chronos-WMS. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/)
y la numeración, las reglas de versionado del [`CLAUDE.md` raíz](../CLAUDE.md): `vX.Y.Z`; **mayor** para cambios
drásticos de objetivo, lenguaje o stack; **menor** para capacidades, pautas o herramientas nuevas; **parche** para
correcciones y aclaraciones; sufijo `-d` en desarrollo y `-s` en staging.

La versión vive en `package.json` (la devuelve `/auth/version`, y Sentry la usa como `release`).
`desplegar.sh` publica una versión `X.Y.Z-d` como `X.Y.Z` y, si ya no lleva sufijo, sube el parche. Contrato con el
front: [`docs/api/endpoints.md`](../docs/api/endpoints.md). Plan: [`docs/planes/02-api-relacion-movimientos.md`](../docs/planes/02-api-relacion-movimientos.md).

## [2.97.0-d] - Sin publicar

Las áreas asignadas al usuario dejan de presentarse como un filtro de la tabla y ya no se pueden crear artículos en un
área ajena. El front v4.15.2 muestra el aviso nuevo; con un front anterior el listado simplemente deja de decir
«filtrados».

### Añadido

- `POST /groups/activity-list-by-group` devuelve `pagination.fueraDeAlcance`: cuántos movimientos del listado no ve el
  usuario por su área o almacén.
- `exigirAreaPermitida` (`services/alcance.ts`): `PUT /groups/activity-purchase`, `PUT /groups/activity-transform` (si
  el producto nuevo cambia de área) y `PUT /item/edit` (si cambia el área) responden `403` cuando el área no es una de
  las asignadas al usuario. Un usuario sin áreas asignadas sigue sin restricción, como en los listados.
- Pruebas de integración `test/areasDelUsuario.int.test.ts`.

### Corregido

- **M42:** el listado de movimientos de un grupo metía las áreas y almacenes del usuario en `filters`, así que el total
  los contaba como filtro («1 filtrados (2 totales)» sin filtro que quitar) y pisaba un filtro de columna por área o
  almacén. Ahora van en la consulta base: `total` y `totalItems` cuentan solo lo visible.

## [2.96.0-d] - Sin publicar

Búsqueda de texto del catálogo más precisa y bandera para que el front cierre la sesión caducada. El front v4.15.1
aprovecha la bandera (con un API anterior reconoce los mismos casos por el mensaje).

### Añadido

- Los `401` de sesión (token ausente, inválido o expirado, y sesión cerrada) llevan `sesionInvalida: true` en el cuerpo.
  Los demás `401` (falta de rol, login incorrecto) no cambian.
- Pruebas de integración de la búsqueda de texto (`test/busquedaTexto.int.test.ts`): varias palabras, prefijos,
  mayúsculas, acentos, ñ, palabras cortas y signos, contra MariaDB.

### Cambiado

- **Búsqueda de texto del catálogo** (`list-catalog-general`, `-deregister`, `-project` y `create-list-from-catalog*`):
  ahora exige **todas** las palabras (antes bastaba una: "cable hdmi" devolvía todo lo que tuviera "cable" o "hdmi"),
  cada una en el título o en la descripción y como comienzo de palabra ("cab hdm" encuentra "Cable HDMI"). Ignora
  artículos y preposiciones ("cable de red"), y las palabras de dos caracteres ("tv", "4k"), que el índice FULLTEXT no
  guarda y antes no devolvían nada, se buscan con `LIKE`. Sin cambios de esquema (`helpers/filtrosTabla.ts`:
  `condicionBusquedaTexto` sustituye a `textoBusquedaBooleana`).

## [2.95.0-d] - Sin publicar

Cola de reportes y generación en un proceso aparte con recursos limitados (decisión 27). Sin cambios en el front.

### Añadido

- **Cola de reportes** (`services/ReporteService`, `reglas/colaEnSerie`): se genera un solo reporte a la vez; los demás
  esperan su turno. Si hay otros por delante, la respuesta de `POST /reports/*` lo dice («Tu reporte está en cola: hay
  N reportes antes que el tuyo…») y el usuario recibe además la notificación «Reporte en cola».
- **Proceso de reportes** (`src/reporteProceso.ts`): cada reporte se genera en un proceso hijo del API con el heap
  limitado (`REPORTES_MEMORIA_MB`, 768 por defecto), prioridad mínima, un hilo para imágenes y un tiempo máximo
  (`REPORTES_MINUTOS_MAX`, 30). Si se pasa de memoria o de tiempo se cancela ese proceso y el usuario recibe el aviso
  de error con la causa; el API sigue atendiendo. `REPORTES_PROCESO=interno` lo genera dentro del API.
- El proceso de reportes registra al terminar la memoria que usó (`rssMb`, `heapMb`).

### Cambiado

- Los generadores de reportes se registran por nombre en `helpers/generadoresReporte.ts`; el controlador ya no lanza
  promesas sueltas (antes todos los reportes pedidos a la vez se generaban a la vez dentro del API).

## [2.94.0-d] - Sin publicar

Renombrar listados, mover movimientos entre listados y productos por proveedor (decisiones 24-26). Requiere el front
v4.15.0.

### Añadido

- `PUT /groups/rename` `{ grupoId, nombre }`: cambia el nombre de un listado. Solo `ADMINISTRADOR` (perfiles
  Superadministrador y Administrador). En una compra cambia también el número de la factura. `409` si otro listado ya
  tiene ese nombre.
- `PUT /groups/activity-move` `{ movimientoId, grupoOrigenId, grupoDestinoId }` (`MovimientoService.mover`): mueve un
  movimiento a otro listado **del mismo tipo**, que debe existir y estar activo. La operación toma el proyecto y los
  responsables del listado destino; las existencias no cambian. Solo `ADMINISTRADOR`. `409` si cambiaría de proyecto un
  movimiento relacionado con otros (préstamo con devoluciones, compra con bajas…) o si es de una transformación.
- `POST /groups/list-by-supplier-antd` `{ proveedorId, proyectoId?, …tabla }`: artículos comprados a un proveedor, con
  proyecto opcional. Roles `ADMINISTRADOR` o `GRUPOS-LISTAPORPROVEEDOR`.
- `POST /reports/by-supplier` `{ proveedorId, proyectoId?, conFoto?, sortField?, sortOrder?, filters? }`: Excel de los
  artículos comprados a un proveedor, con el formato del reporte de compras por proyecto (hojas MXN y USD). Se genera
  en segundo plano y llega por notificación y correo. Mismos roles que el listado.
- Migración `RolesProductosPorProveedor`: roles `V-ADMINISTRACION-PROVEEDORESPRODUCTOS` y `GRUPOS-LISTAPORPROVEEDOR`
  (también en el catálogo de carga inicial).

## [2.93.0-d] - Sin publicar

Perfiles de usuario (decisión 22) y usuarios sin correo (decisión 23). Requiere el front v4.14.0.

### Añadido

- `usuario.perfil` (migración `PerfilDeUsuario`): `superadministrador`, `administrador`, `encargado-produccion`, `visita`,
  `sin-acceso` o `personalizado`. Los permisos salen del perfil (`services/perfiles.ts`): `checkRole` y
  `GET /user/current` traducen el perfil a códigos de rol, así que un perfil nunca queda incompleto y no depende de la
  tabla `rol`. Solo `personalizado` (usuarios anteriores) sigue usando sus roles sueltos.
  - **Superadministrador:** todo. **Administrador:** todo menos la Configuración. **Encargado de Producción:** búsqueda
    por proyecto, compras completas, reportes y listados por proyecto de préstamos, devoluciones y bajas con proyecto
    (sin registrarlos). **Visita:** solo el listado de préstamos activos.
  - La migración pasa a `superadministrador` a quien tenía el rol `ADMINISTRADOR`; el resto queda `personalizado`.
- Usuarios **sin correo** (perfil `sin-acceso`): el API inventa `nombre@fake.exogrid.io`, no envía la contraseña, rechaza
  su inicio de sesión y `PUT /user/renewpassword`, y `CorreoService` nunca envía a ese dominio. Siguen saliendo en las
  listas de usuarios para asignarlos como responsables.
- En modo PRODUCCIÓN EXCLUSIVA `POST /groups/list-by-group-antd` solo lista los listados de las producciones del usuario.

### Cambiado

- ⚠ `/config` (salvo `/config/public*`) exige `CONFIGURACION-EDITAR`; `ADMINISTRADOR` ya no basta.
- ⚠ `POST /user/new` exige `perfil` y ya no acepta `rolesIds`; `PUT /user/edit` acepta `perfil` (sin él conserva el
  actual) y al asignar uno retira los roles sueltos. `correo` solo puede faltar con `sin-acceso`.
- Solo un Superadministrador asigna o edita a un Superadministrador (403) y nadie cambia su propio perfil (400).
- La carga inicial (`sembrar`) crea al primer administrador con perfil `superadministrador`.

### Corregido

- Rol `OPERACION-BAJASPORGRUPO` (el front lo pedía mal escrito y no existía): lo crea la migración y está en el catálogo.

## [2.92.1-d] - Sin publicar

Roles que faltaban en el catálogo de carga inicial (hallazgo F23).

### Corregido

- En una base sembrada con `src/semilla/catalogo.json` (p. ej. un cliente nuevo), un usuario que no fuera ADMINISTRADOR
  no podía abrir casi ninguna pantalla: faltaban 102 códigos de rol que exigen el front (`<ACL>`, menú) o rutas del API
  (`MOVIMIENTO-HISTORIAL`, `MOVIMIENTO-DETALLE`, `COMENTARIO-NUEVO`…). La migración `RolesFaltantes` los crea donde no
  existan (no asigna roles a nadie) y el catálogo ya los incluye.
- Prueba `semilla/rolesDelCatalogo.test.ts`: falla si una ruta del API o una pantalla del front usa un rol que no está
  en el catálogo.

## [2.92.0-d] - Sin publicar

Plan 04 · bloque C: transformación de productos (decisión 20).

### Añadido

- `PUT /groups/activity-transform` (rol `GRUPOS-TRANSFORMAR`): `cantidad` unidades del artículo `codigo`, que tiene la
  producción `proyectoId`, se transforman en uno o más `productos` nuevos (`titulo`, `descripcion`, `cantidad` y,
  opcionales, `productoTipoId`, `areaId`, `precio`; lo que falta se hereda del original). Todo en una transacción.
  Responde `{ origen, derivados }`.
- Tipos de movimiento **18 TRANSFORMACIÓN** (descuenta del pendiente de la producción las unidades usadas, como una baja
  por cantidad) y **19 ALTA POR TRANSFORMACIÓN** (crea el producto nuevo a cargo de la producción, como una compra: se
  devuelve al almacén con una devolución). Relación `transformacion` en `movimiento_relacion` entre el 18 y cada 19
  (`GET /activity/:id/chain` la devuelve). Migración `Transformacion`.
- `GET /activity/transformations-by-inventory/:inventarioActualId` (rol `MOVIMIENTO-HISTORIAL`): `{ origenes, derivados }`,
  los artículos de los que salió un producto y los productos creados a partir de él.
- Los listados de tipo 18 admiten líneas 18 y 19. En modo producción exclusiva, los productos creados por transformación
  cuentan como comprados por la producción.

### Restricciones

- Solo se transforma lo que tiene la producción (prestado o comprado por ella); lo que está en el almacén se presta antes.
- Los tipos 18 y 19 solo se registran desde `activity-transform` y **no se deshacen** (409): se corrige con bajas.

## [2.91.0-d] - Sin publicar

Plan 04 · bloque B: modos de visibilidad por usuario (decisión 21).

### Añadido

- `usuario.modoVisibilidad` (`general`, `produccion`, `usuario`; migración `UsuarioModoVisibilidad`, por defecto `general`).
  `POST /user/new` y `PUT /user/edit` aceptan `modoVisibilidad` (en la edición, sin indicarlo se conserva) y
  `GET /user/current` lo devuelve.
- **Producción exclusiva** (`produccion`): el usuario solo ve los artículos que compró alguno de sus proyectos asignados
  o cuyo último movimiento es de uno de ellos. Solo opera a nombre de esos proyectos (403 con otro).
- **Usuario exclusivo** (`usuario`): solo ve los artículos en cuyos movimientos es responsable o quien registró.
- El alcance se aplica en el servidor (`services/alcance.ts`): catálogos, listados de movimientos, préstamos activos,
  creación de listados desde búsquedas, reportes, detalle e historial (404), edición de artículo e inventario (404),
  escaneo por código (mismo 400 que un código inexistente), agregar operación y deshacer (404).
- El rol ADMINISTRADOR ignora el modo. Los usuarios existentes quedan en `general`: nada cambia para ellos.

### Limitaciones conocidas

- Las cabeceras de los listados (`/groups/list-antd`, `/groups/:id`) no se filtran: muestran nombre, proyecto y número de
  líneas, pero sus líneas sí se filtran. Los archivos (`/file/:id`) se sirven por id solo con token.

## [2.90.0-d] - Sin publicar

Plan 04 · bloque A: expendables y bajas por cantidad (decisiones 18 y 19).

### Añadido

- **Expendables:** los productos de tipo CONSUMIBLE (`producto_tipo` 2) se dan por consumidos al prestarse (bajan la
  existencia disponible y la total) y no dejan pendiente de devolución: no aparecen en préstamos activos ni generan avisos
  de vencimiento. Lo que se devuelve vuelve a sumar. Una COMPRA de expendable no suma existencias; un ALTA sí. No se
  transfieren (7, 12). Detalle en `docs/api/tipos-de-movimiento.md`.
- `movimiento.consumible`, `movimiento.efectoCantidad` y `movimiento.efectoAlmacen` (migración
  `ConsumiblesYBajasPorCantidad`, que además asegura el tipo CONSUMIBLE y recrea `v_movimiento_saldo` sin consumibles).
  Los movimientos los devuelven en sus respuestas.

### Cambiado

- **Bajas por cantidad:** una baja descuenta solo las unidades indicadas (antes dejaba el artículo en 0/0 con cualquier
  cantidad). El artículo queda dado de baja al llegar a cero. Las bajas nuevas se deshacen aunque haya movimientos
  posteriores.
- `PUT /item/edit`: `productoTipoId` es opcional (sin él se conserva el tipo) y cambiarlo exige que todas las unidades
  estén en el almacén.

## [2.89.0-d] - Sin publicar

Carga inicial de una base nueva y Sentry con entorno y cliente (preparación del despliegue de AMZ con Caddy).

### Añadido

- Carga inicial de una base nueva: `node build/sembrar.js --admin-correo <correo> --admin-nombre "<nombre>"` (en desarrollo,
  `npm run semilla:run`) siembra los catálogos de Sony (`src/semilla/catalogo.json`, con los ids fijos de los tipos de
  movimiento) y crea un administrador con contraseña temporal. Es idempotente y se niega si la base ya tiene movimientos
  (`api/README.md`, "Base nueva").
- Sentry: variables `SENTRY_ENVIRONMENT` (`staging` o `produccion`; si falta, `NODE_ENV`) y `CLIENTE` (p. ej. `amz`), que
  se envía como etiqueta `cliente` del evento. Sin `SENTRY_DSN` sigue sin inicializarse. El `release` no cambia
  (`almacen-api@<versión>`).

## [2.88.0-d] - Sin publicar

Plan 03, fase 5: exportar/importar la configuración y retirada del logo histórico. Procedimiento de despliegue en
`docs/api/procedimiento-migracion-produccion.md` ("Plan 03"); configuración de Sony lista en `infra/clientes/sony/`.

### Añadido

- `GET /config/export` (sin secretos, imágenes en base64) y `POST /config/import` (todo o nada en la validación;
  conserva la contraseña SMTP del destino), para copiar la configuración entre entornos y dar de alta clientes.

### Cambiado

- Los reportes ya no buscan el logo histórico en `ARCHIVOS_AUXILIARES`: el de cada cliente se carga por configuración
  (el de Sony, con la importación del procedimiento). La prueba-guardia ya no tiene excepciones.
- Las imágenes de marca se aceptan por su contenido (PNG, JPEG o WebP), no por el tipo MIME declarado.

### Corregido

- Staging: `update-staging.sh` leía la versión de `GET /`, que desde v2.83.3 ya no la devuelve (L3): ahora usa
  `/auth/version`. Además fija `SMTP_ANULAR=mailpit:2525`, genera su `CONFIG_CLAVE` y se detiene si el correo no va
  a mailpit.

## [2.87.0-d] - Sin publicar

Plan 03, fase 2: correo y logo de reportes desde la configuración. Variable nueva `SMTP_ANULAR`.

### Añadido

- Los correos usan el remitente (`"nombre" <correo>`) y las plantillas de la sección `correo` (con `{{variables}}`;
  sin plantilla propia, las del producto) y el nombre de la marca, sin reiniciar al cambiarlos.
- Transporte SMTP: `SMTP_ANULAR` (`host:puerto`, staging y desarrollo) gana sobre todo y no lleva credenciales; si no,
  el de la configuración (contraseña descifrada con `CONFIG_CLAVE`); si no, las variables `SMTP_*` de siempre. Al
  arrancar se registra cuál se usa (`bd`, `anulado` o `entorno`).
- `POST /config/correo/prueba`: correo de prueba al usuario que lo pide (502 con el error SMTP si falla).
- El logo de los reportes sale de `reportes.logoId`; sin él, el histórico de `ARCHIVOS_AUXILIARES` (temporal) o el de
  Chronos WMS.

## [2.86.0-d] - Sin publicar

Plan 03, fase 1: configuración por cliente servida por el API. **Migración nueva** `1794338006363-Configuracion`
(tabla `configuracion` con los valores por defecto y rol `CONFIGURACION-EDITAR`). Variable nueva `CONFIG_CLAVE`.

### Añadido

- Recurso `/config` (contrato en `docs/api/endpoints.md`): `GET /config/public` y `/config/public/logo|favicon` sin
  token (lo que muestra el login, con `ETag`); `GET /config`, `PUT /config/:seccion` (`{ version, valor }`, 400 por
  esquema, 409 si otra persona guardó antes) y subida de logo, favicon y logo de reportes, con `ADMINISTRADOR` o
  `CONFIGURACION-EDITAR`.
- La contraseña SMTP se guarda cifrada (AES-256-GCM con `CONFIG_CLAVE`, 32 bytes en base64) y nunca sale en una
  respuesta (`tieneContrasena`). Sin `CONFIG_CLAVE`, guardar una contraseña responde 400.
- Si una sección falta o no valida se usan los valores por defecto de Chronos WMS (la app no deja de arrancar).

### Seguridad

- La auditoría (`LogFuncionamiento`) enmascara `password` y `contrasena*`: el hash bcrypt del usuario se registraba al
  guardar una contraseña.

## [2.85.0-d] - Sin publicar

Plan 03, fase 0: identidad por defecto "Chronos WMS". **No desplegar a producción solo**: los usuarios del cliente
verían "Chronos WMS" hasta que la fase 5 cargue su marca por configuración.

### Cambiado

- Correos con asuntos y cuerpos de "Chronos WMS"; correo de soporte desde `SOPORTE_CORREO` (por defecto
  `soporte@exogrid.io`); el remitente por defecto (`SMTP_FROM` ausente) ya no lleva el nombre de un cliente. Si el
  servidor no define `SMTP_FROM`, defínelo antes de desplegar para conservar el remitente verificado.
- Logo de los reportes: el de Chronos WMS va empaquetado en el código; el logo histórico de `ARCHIVOS_AUXILIARES` se
  sigue usando si existe (alternativa temporal hasta la fase 5).

### Pruebas

- `sinMarcaDeCliente.test.ts` falla si aparece el nombre de un cliente en `src/`; `reportes.int.test.ts` comprueba el
  logo por defecto.

## [2.84.0-d] - Sin publicar

Contraseña temporal con cambio obligatorio (hallazgo L2). **Migración nueva** `1794336939132-PasswordTemporal` (dos
columnas en `usuario`); el front necesita v4.3.0 para el cambio obligatorio.

### Añadido

- Al dar de alta un usuario o regenerarle la contraseña (`PUT /user/renewpassword`), la contraseña que se envía por
  correo es **temporal**: vence a las `HORAS_PASSWORD_TEMPORAL` horas (72 por defecto) y hay que cambiarla al entrar.
- `POST /auth/login` con una contraseña temporal responde `{ t, cambiarPassword: true }`. Ese token (`cp`) solo admite
  `PUT /user/password`, `GET /user/current` y `POST /auth/logout`; el resto responde 403 con `cambiarPassword: true`.
  Con la temporal vencida, 401.
- `PUT /user/password` exige una contraseña nueva distinta de la actual, quita la marca y responde `{ t }` (también en
  la cabecera `t`): el token normal de la misma sesión.
- `GET /user/current` incluye `cambiarPassword: true` mientras el cambio está pendiente.

### Cambiado

- Los correos de alta y de contraseña nueva avisan de que es temporal, cuándo vence y que se pedirá cambiarla.
- Las cuentas existentes no cambian (sin contraseña temporal) hasta que el administrador les regenere la contraseña.

## [2.83.4-d] - Sin publicar

Limpieza de código (hallazgos L6, L7 y L11). Sin cambios de contrato ni migraciones.

### Cambiado

- ≈ 1 000 líneas menos de código muerto: imports y variables sin uso (`noUnusedLocals` limpio fuera de las pruebas),
  funciones que nadie llamaba (`reporteGeneral2`, `reporteMaquillajeGeneral` y sus consultas, tres consultas de
  `Grupo.Controller`, `queryBusquedaFacturas`) y ≈ 370 líneas de código comentado.
- `excelFunctions.ts`: de 2 739 a 1 808 líneas. Un solo mapeo de renglones por tipo de reporte, una función de fotos
  con el tamaño como parámetro y un solo reporte por grupo con variante normal o de foto grande. Entra en
  `tsconfig.estricto.json`. Los 7 reportes salen idénticos (`reportes.int.test.ts`).
- Los TODO obsoletos se quitan; los pendientes reales dicen que responden 501.

### Corregido

- Los nombres de los reportes usan un sufijo único (milisegundos + aleatorio); antes `Math.random() * 1e6` podía
  repetirse y sobrescribir el reporte de otra persona.
- Un reporte de un proyecto inexistente responde 404 (antes un `TypeError`).

### Pruebas

- `reportes.int.test.ts`: caracterización de los 7 reportes Excel (hojas, celdas, celdas combinadas, imágenes y alturas
  de fila).

## [2.83.3-d] - Sin publicar

Fallos abiertos de `docs/hallazgos-codigo.md` y dependencias. Sin migraciones.

### Corregido

- **M14:** `filtered` es siempre el conteo filtrado. Los catálogos de inventario (`list-catalog-*`) devolvían el
  tamaño de la página y `active-activity-list` el total sin filtrar. `POST /user/list-antd` hace un `COUNT` menos si no
  hay filtros.
- **L19:** los listados con joins (`/groups/list-antd`…) respondían 500 sin `sortField` o con un campo sin alias
  (`"id"`): un campo sin alias se refiere ahora a la entidad principal del listado.
- **L12:** `GET /project/list-names-outbound` e `-inbound` filtran por `esExterno` en la consulta (antes cargaban todos
  los proyectos y filtraban en JS).
- **L3:** `GET /` responde `{ estado: "ok" }` (antes nombre y versión) y `GET /auth/version` solo `{ version }`, sin el
  nombre del paquete. La versión sigue pública: la pantalla de login la muestra y `desplegar.sh` la usa.

### Dependencias

- `npm audit --omit=dev`: **0 avisos** (antes `uuid` 8 de exceljs, moderado; `overrides` a `uuid` ^11.1.1: exceljs solo
  usa `v4`). En desarrollo, `npm audit fix` resolvió babel, brace-expansion, browserslist, js-yaml, minimatch,
  picomatch y diff; queda `deepmerge` (de jest, sin versión corregida, solo en pruebas).
- @sentry/node 11.12, ts-jest 29.4, autocannon 9. Se dejan para más adelante jest 30 y TypeScript 7 (cambios mayores
  sin beneficio de seguridad; TypeScript 7 cuando TypeORM confirme los decoradores) y `@types/node` 26 (el runtime es
  Node 24).

## [2.83.2-d] - Sin publicar

### Corregido

- Las rutas con barras repetidas vuelven a funcionar (`//file/thumbnail/:id` → `/file/thumbnail/:id`, middleware
  `unirBarrasRepetidas`, hallazgo M39). Express 4 las aceptaba; con Express 5 respondían 404, y el front hasta v4.2.1 pide
  así las miniaturas de los listados de movimientos y la subida de archivos (`/file/file`). Necesario para desplegar
  este API mientras siga en producción un front anterior a v4.2.2.

## [2.83.1-d] - Sin publicar

### Corregido

- **Fechas en UTC** (`timezone: "Z"` en `data-source.ts`, hallazgo M38). El driver usaba la zona del proceso: con Node en
  hora local (desarrollo), las fechas que pone MariaDB (`DEFAULT CURRENT_TIMESTAMP`, p. ej. `notificacion.fecha`) se
  leían 6 h en el futuro ("en 6 horas") y las que escribe Node se guardaban en hora local. En staging y producción
  (contenedores en UTC) no cambia nada.
- El suscriptor de auditoría reconoce la entidad por `event.metadata`: con `repo.update(criterio, cambios)` recibía un
  objeto plano y, al marcar notificaciones como leídas, intentaba auditarlas y registraba
  `Field 'idOrigen' doesn't have a default value`.
- `docker-compose.test.yml` tiene su propio nombre de proyecto (`almacen-api-test`): `npm run test:int:up` reemplazaba el
  contenedor de la BD de desarrollo (mismo proyecto `api` y servicio `mariadb`; los datos del volumen se conservaban).

## [2.83.0-d] - Sin publicar

Fase 7 del plan 02: notificaciones propias (sustituyen a MagicBell). **Migración nueva** `1794327605255-Notificacion`
(solo crea la tabla `notificacion`): aplícala con `docs/api/procedimiento-migracion-produccion.md`.

### Añadido

- Recurso `/notifications` (solo token, cada usuario ve las suyas): `GET /notifications?unread=1&page=N` (arreglo, 50
  por página), `GET /notifications/count` (`{ noLeidas }`), `PUT /notifications/:id/read`,
  `PUT /notifications/read-all` (`{ actualizadas }`) y `GET /notifications/stream` (Server-Sent Events; acepta el
  token en `?auth=` porque `EventSource` no envía cabeceras). Contrato en `docs/api/endpoints.md`.
- Los reportes (`/reports/by-group`, `/by-project`, `/by-project-final`) notifican al solicitante al terminar, con el
  enlace `/file/report/<nombre>`, o al fallar, con el error (cierra el pendiente de H8). El correo se sigue enviando.
- Tarea al arrancar y cada 6 h: aviso de préstamos y rentas externas con saldo abierto registrados hace más de
  `DIAS_CUARENTENA` días (120 por defecto), a los usuarios de la operación, una sola vez por movimiento; y retención:
  borra las notificaciones leídas de más de 90 días. Los movimientos legados no se avisan.

### Corregido

- `GET /file/report/:nombre` no encontraba los reportes con espacios o acentos en el nombre (casi todos): el nombre se
  "limpiaba" a `Alta_Proyecto_A.xlsx` y la descarga daba 404, también desde el enlace del correo de reportes de más de
  8 MiB. Ahora se usa el nombre base tal cual (sin directorios, ocultos ni caracteres de control).

### Seguridad

- El token de `?auth=` ya no aparece en los registros (pino-http y `pasada`).

## [2.82.0-d] - Sin publicar

Fase 6 del plan 02: TypeORM 1.x. Sin cambios de esquema ni migraciones nuevas.

### Cambiado

- **TypeORM 1.1.2** (antes 0.2.45) y `reflect-metadata` 0.2. `src/data-source.ts` (`AppDataSource`, `conectarORM`)
  sustituye a `conexionORM.ts` y `ormconfig.js`; desaparecen `getRepository`/`getConnection`/`getManager` globales.
  Consultas con `findOneBy`/`findBy`/`In`, y `relations`/`select` como objetos (`helpers/opcionesFind.ts` convierte las
  listas de los helpers genéricos).
- `npm run migration:show|run|revert` usan `src/migrar.ts` (el mismo código que `node build/migrar.js` en la imagen);
  ya no se usa la CLI de TypeORM.
- Se retira el parche de rendimiento de TypeORM 0.2 (`helpers/parcheTypeorm.ts`): TypeORM 1.x ya no tiene ese coste
  y los listados van igual o más rápido sin él (`docs/api/rendimiento.md`).
- `checkRole` carga roles y áreas con QueryBuilder: con TypeORM 1.x, `findOne` con relaciones a-muchos hace dos
  consultas en lugar de una.
- `Movimiento.grupos` declara `onDelete/onUpdate: "NO ACTION"`: es la FK que ya existe en producción; TypeORM 1.x
  usaría `CASCADE` por defecto en el lado inverso de un `@ManyToMany`.
- `engines.node`: `^22.13.0 || >=24.11.0` (lo exige TypeORM 1.x).

### Corregido

- `POST /groups/new-details` con `proyectoId: null` (bajas sin proyecto) asignaba el listado al **primer proyecto**:
  `findOneOrFail(null)` de TypeORM 0.2 devolvía la primera fila. Ahora el listado queda sin proyecto.
- Ids ausentes o inválidos en el cuerpo de `item/edit`, `item-code/*`, `item-spec/*`, `user/edit`, los reportes por
  proyecto y las altas (tipo de producto, área, bodega, proveedor, tipo de factura, tipo de movimiento) responden
  `400 "<campo> inválido"`. Con TypeORM 0.2 un id ausente cargaba la primera fila de la tabla.
- La auditoría usa `event.dataSource` (el registro se escribe sin esperar a la transacción que lo dispara).

### Seguridad

- `npm audit --omit=dev`: desaparece el aviso crítico de `typeorm` 0.2. Quedan dos transitivos moderado/bajo
  (`uuid` 8 de exceljs y `diff` del ts-node que typeorm 1.1.2 declara como dependencia).

### Pruebas

- `formaRespuestas.int.test.ts`: instantánea de las claves y tipos del JSON de 30 endpoints (detalles, listados y
  escrituras de movimientos) grabada con TypeORM 0.2; la migración la conserva sin cambios.
- Suites verdes en Node 22 y 24; `migration:generate` no encuentra diferencias.

## [2.81.0-d] - Sin publicar

Fase 5 del plan 02: dependencias de runtime.

### Cambiado

- **Express 5.3** (antes 4). Las rutas `:id([0-9]+)` pasan a `:id` con el middleware `soloDigitos`, que conserva el
  comportamiento (un id no numérico sigue sin casar). `req.body` vale `{}` cuando no hay cuerpo, como antes. Las
  promesas rechazadas de los manejadores llegan solas al manejador de errores.
- El parser de consulta por defecto de Express 5 es el simple: `req.query` ya no convierte `a[b]=1` en objetos
  anidados (ningún endpoint los usaba).
- helmet 8, jsonwebtoken 9, bcryptjs 3 (acepta los hashes existentes), multer 2.5, sharp 0.35, nodemailer 10,
  pino 10, pino-http 11, cors, express-rate-limit y dotenv al día; tipos de Node 24.
- Correo: la cabecera de Postmark se envía en cada mensaje, la verificación SMTP se hace al arrancar y `correoHTML`
  envía HTML (hallazgo M22).
- `desplegar.sh` entiende los sufijos `-d`/`-s` del versionado.

### Corregido

- `POST /groups/create-list-from-report-use` y `/create-list-from-report-activity` se quedaban colgadas (manejador
  vacío): ahora responden `501`.
- `POST /current-inventory/get-activity-inventory` con un id inválido se quedaba colgada: ahora responde `400`.

### Seguridad

- `npm audit --omit=dev` sin avisos altos. Queda `typeorm` 0.2 (crítico), que se resuelve con TypeORM 1.x (fase 6).

### Pruebas

- `rutas.int.test.ts` recorre las 141 rutas (ninguna da el 404 de Express ni se cuelga) y
  `humoArchivosReportes.int.test.ts` cubre subida, miniaturas y un reporte Excel con fotos.

## [2.80.0] - 2026-11-09

Fases 3 y 4 del plan 02 y decisiones 10-14 (PR #2): migraciones en lugar de `synchronize`, relación origen→derivado
entre movimientos (`movimiento_relacion`), operaciones transaccionales con bloqueo, deshacer por efecto inverso,
limpieza de código y dependencias, pino, Node 24 e imagen multietapa, listados del tipo que contienen, sin inventario
físico ni tipos 6/9/10, sin depreciación. Detalle en `docs/planes/02-api-relacion-movimientos.md` y
`docs/api/endpoints.md`.
