# Plan de implementación — Saboria para cafeterías (mesa, cocina, cuenta)

> Archivo vivo. Quien continúe (Claude, opencode u otra persona) debe marcar
> `[x]` lo terminado y seguir con lo siguiente `[ ]`. Cada tarea dice el archivo
> donde vive. Si algo se decidió distinto, anotarlo en "Decisiones".

## Flujo acordado (resumen)

1. **Apertura**: el encargado (mesero/admin) marca lo disponible. Durante el día
   cocina/barra también pueden marcar "Agotado".
2. **Llega el cliente**: el mesero lo sienta y **abre la mesa** (un toque).
3. **Escanea el QR de su mesa** (cada mesa tiene su QR con token propio). Ve el
   menú; sus amigos pueden unirse desde sus teléfonos (cada quien pone su nombre).
4. **Pide**: cada quien agrega lo suyo con notas.
5. **Sin notas/modificaciones** → va directo a cocina/barra (aviso al mesero).
   **Con notas** → queda "pendiente" y el mesero acepta o rechaza.
   **Mesa no abierta por el mesero** → todo queda "pendiente" (anti pedidos desde casa).
   Configurable: `orderApproval = 'special' | 'all'`.
6. **Cocina/barra**: recibido → preparando → listo. Al mesero le llega "Listo mesa N".
   El mesero marca "entregado".
7. **Pedir más / llamar al mesero** desde el mismo QR.
8. **Cuenta**: el cliente la pide, la divide (por persona / partes iguales /
   montos), comparte cada parte por WhatsApp (enlace `/cuenta/:token`), elige propina.
9. **Pago**: efectivo/tarjeta/transferencia fuera de la app; el mesero marca cada
   parte "pagada". Recibo digital ("comprobante de consumo", NO factura fiscal).
   Al pagar todo la mesa se cierra sola.
10. **Después**: sello de fidelidad (si el cliente tiene cuenta), cupón al llegar a la
    meta, invitación a reseña.
11. **Mostrador** (en paralelo): pedido con número → misma cocina → pantalla pública
    "Pedido 23 listo".
12. **Dueño**: panel con ventas, tiempos, lo más pedido, reseñas.

**Ver el menú/reseñas** siempre está abierto (desde casa también). **Pedir** solo
desde QR de mesa (o mostrador).

## Decisiones

- Tiempo real por **polling** (cada 4–5 s) en vez de WebSockets: simple y suficiente
  para un local. Mejora futura: SSE.
- Pago en línea **fuera de alcance** por ahora (requiere procesador: Azul/CardNET).
- 3D descartado: **plano 2D** editable (arrastrar mesas) + **foto de la vitrina del día**.
- Roles en `User.role`: `cliente | admin | mesero | cocina | caja`.
- Los precios en el pedido se copian al momento (snapshot) para que cambiar el
  precio del producto no altere cuentas abiertas.

## Tareas

### Backend (saboria.api)
- [x] Esquema Prisma: `Product.isAvailable`, `Product.station`, marca en `SiteSetting`,
      modelos `DiningTable`, `TableSession`, `Order`, `OrderItem`, `BillSplit`,
      `LoyaltyStamp`, `Coupon` + migración SQL (`prisma/schema.prisma`, `prisma/migrations/…_restaurant_flow`)
- [x] Guard de roles `StaffGuard` + decorador `@Roles()` (`src/auth/roles.guard.ts`)
- [x] Usuarios: permitir roles nuevos (`src/users/users.controller.ts`)
- [x] Ajustes: campos de marca + `orderApproval`, fidelidad, vitrina (`src/settings/dto/update-settings.dto.ts`)
- [x] Disponibilidad: `PUT /api/staff/products/:id/availability` (staff)
- [x] Mesas admin: CRUD + posiciones del plano + regenerar QR (`src/tables/`)
- [x] Mesa pública: `GET /api/mesa/:token`, pedir, llamar mesero, pedir cuenta,
      dividir cuenta (`src/tables/public-table.controller.ts`)
- [x] Plano público: `GET /api/plano` (ocupación sin datos personales)
- [x] Staff: abrir/cerrar mesa, aprobar/rechazar pedido, avanzar estado, entregado,
      cobro (marcar partes pagadas), atender llamado (`src/orders/`)
- [x] Cocina: lista por estación (`GET /api/staff/kitchen?station=`)
- [x] Mostrador: crear pedido con número diario + pantalla pública de listos
- [x] Cuenta compartida: `GET /api/cuenta/:token` (parte + recibo)
- [x] Fidelidad: sellos al cerrar mesa, cupón automático, cupones manuales del admin,
      `GET /api/me/beneficios`
- [x] Métricas: `GET /api/admin/metrics` (ventas, top productos, tiempos, reseñas)
- [x] Seed: mesas de ejemplo + usuarios mesero/cocina


> Backend listo y probado con un script de humo (flujo completo mesa → cocina →
> cuenta dividida → pago → cierre → mostrador → agotado → métricas).
> Código: `saboria.api/src/floor/` (floor.service, loyalty.service,
> metrics.service, floor.controller) y `src/auth/roles.guard.ts`.
> Cuentas demo (seed): admin@saboria.do / Saboria2026!,
> mesero@ / cocina@ / caja@saboria.do / Personal2026!

### Frontend (saboria.client)
- [x] Servicio/estado de mesa del cliente (`src/stores/mesa.js`)
- [x] Página `/mesa/:token`: menú con carrito, nombre del comensal, enviar pedido,
      estado de pedidos, llamar mesero, pedir cuenta, dividir, propina, WhatsApp
- [x] Página `/cuenta/:token`: parte de la cuenta + recibo
- [x] Página `/plano`: plano 2D con ocupación
- [x] Página `/pantalla`: números de mostrador listos
- [x] Página `/mis-beneficios`: sellos y cupones
- [x] Home/menú: insignia "Agotado", sección vitrina del día, enlace al plano
- [x] Panel personal `/personal` (layout por rol): Mesas (mesero), Cocina,
      Disponibilidad, Mostrador, Cobro
- [x] Admin: Mesas + editor de plano + QR imprimible, Marca y operación (Textos),
      Beneficios, Métricas, roles en Usuarios, estación en ProductoForm
- [x] Avisos con sonido para mesero/cocina

> Frontend escrito y compila (`npm run build`). Archivos nuevos:
> `src/pages/Mesa.vue`, `Cuenta.vue`, `Plano.vue`, `Pantalla.vue`, `Beneficios.vue`,
> `src/pages/staff/*`, `src/components/staff/StaffLayout.vue`, `src/components/FloorPlan.vue`,
> `src/components/ShowcaseSection.vue`, `src/pages/admin/{Mesas,Metricas,Beneficios}.vue`,
> `src/utils/floor.js` (dinero, polling, beep, roles, homeFor).

### Verificación
- [x] `npm run build` en api y client sin errores
- [x] Migración aplicada y seed corrido contra MySQL local
- [x] Prueba manual del flujo completo (mesa → pedido → cocina → entrega → cuenta → pago) en navegador
- [x] Actualizar README (sección "Flujo de cafetería")

## Pendiente para fases futuras
- Pago en línea (procesador local), pedidos para llevar desde casa con pago previo.
- Fotos 360° del local, SSE/WebSockets, modo sin internet.
- Integración con sistemas de caja existentes / e-CF.
- Reglas avanzadas de cupones (X pedidos con característica Y en mes Z), cumpleaños.

## Bitácora de verificación (2026-12-03)
- Script de humo contra la API: OK en todo el flujo.
- Navegador: QR de la mesa 5 en móvil → nombre → producto con nota → carrito → enviar
  (queda pendiente porque la mesa no estaba abierta) → el mesero lo ve en amarillo, acepta
  → la cocina lo ve con la nota resaltada → listo → el cliente divide "cada quien lo suyo"
  con 10 % de propina → enlace `/cuenta` → el mesero marca pagada → el recibo cambia solo
  a "Pagado". Admin: mesas/QR, guardar textos con los campos nuevos y métricas, todo OK.
- Arreglos hechos tras probar: un pedido inválido ya no deja una mesa "ocupada" vacía;
  al cerrar la mesa, los pedidos "listos" pasan a "entregado".

## Plano 3D de mesas (2026-12-03)

- [x] `three` (0.181) añadido a saboria.client. Se carga diferido: solo baja (~150 kB gzip) al abrir la vista 3D.
- [x] `components/FloorPlan3D.vue`: salón 3D (piso de tablas, paredes con ventanas, plantas, alfombras por zona),
      mesas por forma (redonda con pedestal; cuadrada/rectangular con faldón y patas), sillas con cojín y respaldo
      mirando a la mesa, platos/servilletas (libre) o vasos (ocupada), florero, aro de estado y etiqueta flotante.
      Cámara orbital (girar, zoom, inclinar) + botones: vista 3D, desde arriba, lateral, zoom, girar solo.
      El encuadre se aleja en pantallas angostas para que quepa todo el salón.
- [x] `components/FloorPlan.vue` (2D) rehecho como respaldo; mismas props/eventos.
- [x] `components/FloorView.vue`: selector "3D / Plano" (se recuerda en localStorage `saboria_floor_view`;
      si no hay WebGL cae al 2D). Usado en `/plano`, `/personal/salon` y `/admin/mesas`.
- [x] **Arreglo del arrastre**: antes la esquina de la mesa saltaba al cursor y el arrastre se cortaba al salir del plano.
      Ahora se guarda la distancia agarre↔centro, se captura el puntero, y en 3D el `pointerdown` se escucha en
      CAPTURA sobre el contenedor para ganarle a OrbitControls (si no, la cámara giraba en vez de mover la mesa).
- [x] **Ojo:** `posX/posY` ahora significan el CENTRO de la mesa en % (antes la esquina superior izquierda).
      Los planos ya guardados se ven corridos medio tamaño de mesa; basta reacomodar y "Guardar plano".
- [ ] Pendiente: probar el arrastre en celular/tablet táctil (en escritorio ya funciona) y en 3D en un equipo
      sin GPU dedicada (rendimiento con sombras).

- [x] **Avisos (toasts) rediseñados**: tarjeta blanca con franja e ícono de color, título + texto, X para cerrar,
      clic en el aviso lo cierra, barra de tiempo que se pausa con el cursor encima, máximo 4 a la vez.
      Un solo `<ToastHost />` global en `App.vue` (antes cada página/layout montaba el suyo y en varias páginas
      públicas no se veían). Usar `notify('ok'|'error'|'warn'|'info', texto)` de `stores/toasts.js`.

- [x] **Distribución del local** (`utils/floorLayout.js`, la usan el 3D y el 2D): interior (madera) y terraza
      (baldosa, baranda, jardineras y guirnalda de luces) separados por una pared de vidrio con puerta; mostrador
      tipo cabina en la esquina del fondo (barra en L con la franja del color de marca, vitrina de postres, cafetera,
      caja, repisas, pizarra de menú, techo con letrero "MOSTRADOR · PIDE AQUÍ" y lámparas).
      Una zona va a la terraza si su nombre suena a exterior (terraza, patio, jardín, balcón…); las demás, adentro.
- [x] **Límites de las mesas**: no salen de su área, no atraviesan paredes, no se meten en el mostrador, las plantas
      ni la puerta, y no se enciman con otras mesas (al chocar se deslizan por un eje). En el editor, las mesas
      guardadas fuera de su lugar se acomodan solas y aparece "Guardar plano".
- [x] El 2D ahora usa medidas reales (proporción 16:10, mismas medidas que el 3D).
- [x] **Confirmación antes de toda acción** (`confirmAction` en `stores/confirm.js`, modal global en `App.vue`;
      Enter confirma, Esc cancela): salón (abrir/confirmar mesa, aprobar/rechazar pedido, entregado, llamado
      atendido, dividir, cobrar parte), cocina (empezar, listo), mostrador (enviar, cobrar, entregado, canjear
      cupón), disponibilidad (agotado/disponible, vitrina), mesa del cliente (pedir, llamar mesero, pedir cuenta,
      dividir), admin (guardar mesa/plano/textos/producto/categoría, ocultar/mostrar, destacar, cupones).
- [ ] Propuesto, sin hacer: rediseño visual del sistema interno (panel del personal y admin) y de las reseñas
      (ver respuesta en la conversación del 2026-12-03).

- [x] Plano 3D, ronda 3: sin techo en el mostrador (letrero en el frente de la barra, contra-barra, tapete y
      lámparas de pared); las paredes del fondo/izquierda se ocultan si la cámara queda detrás; sin alfombras de
      zona (cortaban mesas y tapaban los aros; los aros se dibujan siempre encima). Espacio libre mínimo:
      45 cm a paredes/baranda, 70 cm al mostrador, 60 cm entre mesas; `arrange()` separa mesas encimadas.
- [x] Modal de confirmación: bloquea el scroll y el fondo cubre toda la ventana (antes quedaban franjas blancas).
- [x] Botones que se sienten botones (`style.css`): mano, brillo al pasar, se hunden al presionar, anillo de foco;
      `.btn-raise` (relieve) en los botones principales y `.card-tap` en tarjetas tocables. "Disponible hoy" usa
      un interruptor en vez de una pastilla que parecía etiqueta.
- [x] **Vitrina 3D** (`components/Vitrina3D.vue`): nevera con puerta de vidrio (bebidas/helados), vitrina de
      repostería iluminada (postres/panadería) y estante de madera (lo demás). Cada foto PNG recortada se vuelve
      una figura con grosor (capas apiladas) que mira a la cámara, en un platito con su precio; agotados en gris.
      Tocar = agregar. Selector "Lista / Vitrina 3D" (localStorage `saboria_menu_view`) en el mostrador del
      personal y en el menú de la mesa del cliente. Clasificación por nombre/categoría (regex FRIDGE/PASTRY).

## Reseñas mejoradas + arreglos (2026-12-03)

- [x] **Foto en la reseña**: `Review.photoUrl` (migración `20261203171400_review_photo`),
      `POST /api/reviews/photo` (con sesión, máx. 5 MB, reutiliza `imageUploadOptions`).
      El servicio solo acepta URLs `/uploads/...`. En `PUT` sin `photoUrl` la foto no se toca.
- [x] **Insignia "Pidió aquí"** (`verified`): el autor tiene un pedido (no pendiente/cancelado)
      con ese producto. Solo cuenta si pidió con sesión iniciada (`Order.userId`).
- [x] **Respuesta del local destacada**: `user.isStaff` (admin/mesero/cocina/caja; el rol no se
      expone). Se muestra siempre, con borde de marca, como "Respuesta de {negocio}"; las demás
      respuestas siguen plegadas.
- [x] **Resumen por estrellas** (`summary.dist`) con barras; tocar una barra filtra por esa estrella.
- [x] **Orden**: Recientes / Mejor valoradas / Más bajas / Con foto (en el cliente).
- [x] **"¿Qué tal estuvo?"** en la pantalla de gracias de la mesa: lista lo pedido con 5 estrellas;
      cada estrella lleva a `/producto/:id?calificar=N` con el formulario ya calificado.
      (Sin probar de punta a punta: requiere pagar una mesa.)
- [x] Parpadeo (z-fighting) quitado: esquina de las paredes del plano 3D (las piezas se topan,
      no se enciman) y zócalo/paneles de la nevera y el estante en la Vitrina 3D. Regla: dos cajas
      nunca deben compartir una cara en el mismo plano. Plantas sin sombra.
- [x] Vitrina 3D ronda 2: letrero NEVERA delante del techo (parpadeaba); precios parados encima
      de la repisa; las figuras ya no giran hacia la cámara (siempre al frente); la cámara no baja
      del piso ni se sale del local (límite de objetivo + polar máx. 0.47π); rueda con zoomToCursor;
      clic en un mueble (nevera/repostería/estante) acerca la cámara a ese mueble.
- [x] Aviso "X agregado (van N)" al agregar un producto en Mostrador y en la mesa.
- [x] Plano 3D: las paredes ya no proyectan sombra al piso (franja oscura junto a la pared izquierda).
- [x] Modales: se quitó `backdrop-blur` del fondo (se desvanecía en los bordes y dejaba franjas
      claras); ahora fondo oscuro sólido en ConfirmModal y ReviewsModal.

## Tamaño del local y límite por área (2026-12-03)

- [x] `SiteSetting.floorInteriorW / floorTerraceW / floorDepth` (m; migración `floor_size`),
      validados en `UpdateSettingsDto` (salón 7–25, terraza 3–15, fondo 6–20).
- [x] `floorLayout.js`: W, D, WALL_X, DOOR, AREAS, PLANTS, OBSTACLES son `export let` y se
      recalculan con `setFloorSize()`; `sizeFromSettings(siteTexts)`. FloorView aplica el tamaño
      (prop `size` o el guardado) y vuelve a montar los planos con `:key` al cambiar.
- [x] `arrange()` marca `overflow` si no hay hueco; `overflowOf`, `fitsOne`, `areaSummary`.
      En el editor las mesas que no caben salen en rojo ("No cabe") y no se mueven solas.
- [x] Admin → Mesas: aviso de mesas que no caben, tarjeta por área (m², mesas, puestos,
      Lleno/Hay espacio) y panel "Tamaño del local" (−/+ 0.5 m, número y barra; vista previa
      en vivo con 250 ms de espera; Guardar tamaño con confirmación / Deshacer).
      Crear o cambiar una mesa que no cabe se bloquea con aviso.
- [x] 3D: ventanas y jardineras se reparten según el ancho; encuadre de cámara según tamaño.
      2D: proporción del tablero = W/D.
- [ ] Pendiente: local sin terraza (hoy la terraza mínima es 3 m).

## Pruebas automáticas (2026-12-03)

Sin dependencias nuevas: runner integrado de Node 24 (`node --test`, ejecuta TS directo).

| Comando | Qué prueba |
|---|---|
| `saboria.client`: `npm test` | Reglas del plano (`floorLayout.js`): áreas, mostrador/plantas/puerta, arrastre sin encimar, `arrange`, "no cabe", tamaño del local. 9 pruebas. |
| `saboria.api`: `npm test` | `floor.util.ts`: reparto de la cuenta (`distribute`), estados del pedido, tokens y cupones. 5 pruebas. |
| `saboria.api`: `npm run test:e2e` | Punta a punta contra la base **`<base>_test`** (se borra y se recrea; se niega si el nombre no termina en `_test`), API en el puerto 3099: permisos, pedido por QR → mesero → cocina → entrega, cuenta (iguales/montos/persona), no cerrar sin cobrar, cobro y sello, cupón por meta y canje único, reseñas ("Pidió aquí", foto, respuesta del local), mostrador. 13 pruebas. `--no-build` para no recompilar. |

- Se comprobó que las pruebas fallan si se rompe una regla (pedido recibido → entregado).
- Arreglo hallado por las pruebas: el choque entre cajas ahora tolera redondeo (`EPS`),
  tocarse justo en el borde ya no cuenta como choque.
- Pendiente: pruebas del cliente en navegador (Playwright) para el carrito y los modales.

## Ideas para seguir (no hechas)
- Pantallas de Disponibilidad, Mostrador y Beneficios: el backend está probado, pero en
  el navegador solo se revisó que compilen (falta una pasada visual).
- Cuando el pedido está listo, avisar al cliente con una notificación push (hoy solo suena
  si tiene la página abierta).
- Reemplazar el polling por SSE para bajar la carga del servidor.
- Tests automáticos (no hay comando `test` en ningún proyecto).
