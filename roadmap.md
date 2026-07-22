# Roadmap — Modernización del portal web de Horos

> **Nota:** este archivo vivía antes en la copia de Dropbox del proyecto. Desde el 21/jul/2026 la fuente de verdad es `~/horos-build` (con git, submódulos y todos los cambios reales) — la copia en Dropbox se quedó desactualizada desde varias piezas atrás y además tuvo bloqueos de permisos intermitentes de macOS/Dropbox hacia las herramientas de esta sesión. Se conserva la copia de Dropbox tal cual (respaldo), pero el trabajo activo es aquí.

## Meta

Horos es un visor DICOM de escritorio (macOS, fork de OsiriX) que trae un servidor web embebido ("Web Portal"). Metas del proyecto:

1. Modificar y mejorar el portal web.
2. Hacerlo mucho más visual e intuitivo.
3. Añadir una versión de Weasis (visor DICOM) que no requiera Java.

## Decisión de arquitectura

- Reemplazo del frontend **in-place** (no una SPA separada): se editan directamente las plantillas de `Horos/Resources/WebServicesHTML/` y se añade un visor nuevo, sin tocar de más el backend Obj-C.
- Visor DICOM sin Java: **Cornerstone3D** corriendo en el navegador, consumiendo el endpoint `/wado` que Horos ya expone (WADO-URI). Auto-hosteado (sin CDN), compilado con Vite.
- Weasis: se conserva como **fallback nativo** vía protocolo `weasis://` (Weasis 4.7.1, JRE embebido, sin JNLP/Java Web Start), para quien ya lo tenga instalado — y ahora también con instalador empacado para quien no lo tenga (ver abajo).

## Identidad visual

- Paleta extraída del ícono oficial `Horos.icns`: degradado cian → azul (`#18C0F2` → `#0B60DB`), halcón blanco.
- Tema oscuro en todo el portal (login, home, study list, visor).
- (Se probaron y descartaron antes de la paleta oficial: `#2563eb`, `#14b8a6`, `#66CDAA`, `#5e9ea1`).

## Qué se cambió

### Backend (Obj-C, `Horos/Sources/`)
- `WebPortalConnection+Data.mm` → `processSeriesListJson`: cada serie ahora incluye `xid`, `modality`, `seriesDescription`, `studyInstanceUID`.
- `WebPortalConnection.mm` → whitelist de rutas públicas (`isPasswordProtected:`): se agregó `/viewer/`, `/weasis-installer.pkg`.
- `WebPortalResponse.mm` → `DicomStudyTransformer`: nuevo método `weasisLaunchURI` que arma y percent-encode la URI `weasis://?$dicom:get -w "..."` completa en una sola pasada (ver sección Weasis abajo). `InfoTransformer`: nuevo `weasisAppInstalled` (detecta si Weasis está instalado vía `NSWorkspace` + bundle ID `org.weasis.launcher`).
- `WebPortalConnection+Data.mm` → nuevo `processWeasisInstallerPkg` + `isAppleSiliconHardware` (detecta hardware real vía `sysctlbyname("hw.optional.arm64")`, funciona aunque corra bajo Rosetta): sirve el `.pkg` de Weasis correcto (ARM o Intel) empacado dentro de la app.

### Frontend server-rendered (`Horos/Resources/WebServicesHTML/`)
- `style.css`: reescrito completo con el tema oscuro + acento cian de marca.
- `English/studyList.html`: cada fila de estudio tiene 4 acciones:
  - **Halcón** → abrir en Horos nativo (`osirix://`, funcionalidad original, solo cambiado el ícono). **Sin verificar en vivo todavía** (ver pendientes).
  - **Descarga** → ZIP del estudio (ya existía).
  - **Ojo** (blanco sobre fondo oscuro) → abre el visor nuevo (`/viewer/index.html?xid=...&sid=...`).
  - **Weasis** → si está instalado, `%Study.weasisLaunchURI%` (deep link nativo). Si no, ícono atenuado + descarga `/weasis-installer.pkg` (el correcto según arquitectura).
- `images/`: agregados `eye.png`, `horos.png`.

### Visor nuevo (`Horos/Resources/WebServicesHTML/viewer/`)
- Proyecto Vite + Cornerstone3D, compilado a bundle estático self-hosted.
- Modo embebido (`?xid=&sid=`): salta directo al visor de ese estudio.
- Botón "← Estudios" siempre visible; en modo embebido regresa al Study List real de Horos.
- Sin parpadeo de login al abrir (fix: `<body>` ya no arranca con `data-view="login"` fijo; un script síncrono decide la vista inicial antes del primer pintado).

### Instalador de Weasis empacado (nuevo)
- Ambos instaladores (`Weasis-4.7.1-aarch64.pkg` ARM, `Weasis-4.7.1-x86-64.pkg` Intel, ~130MB juntos) viven en `Horos/Resources/WeasisInstaller/` (folder reference nueva en el proyecto Xcode, igual patrón que `WebServicesHTML`).
- Pensado para distribución a terceros: quien reciba este Horos modificado y no tenga Weasis ve el ícono atenuado y descarga automáticamente el instalador correcto para su Mac.
- **Excluidos del repo git (2026-07-22)**: los 3 instaladores (~290MB, incluyendo la copia duplicada en `weasis/`) se publicaron como [GitHub Release `weasis-installers-4.7.1`](https://github.com/delmoralmb-s8/horos/releases/tag/weasis-installers-4.7.1) en vez de commitearse, para no inflar el historial de git. `Horos/Resources/WeasisInstaller/` y `weasis/` están en `.gitignore`.
- [ ] **Pendiente: enganchar la descarga al build.** Falta un paso en el build (script de Xcode o `Makefile`) que descargue los 3 archivos del Release antes de empacar `Horos.app`, ya que ahora no viven en el repo. Mientras tanto, quien compile localmente necesita bajarlos manualmente del Release y colocarlos en `Horos/Resources/WeasisInstaller/`.

## Build: cómo se compiló Horos (Xcode 26 / macOS 26)

El fork (`frnext/horos`, branch `horos`) es código de ~2020; hubo que parchear 8 dependencias C++ vendored para que compilen con clang 21 / SDK macOS 26.5. Resumen:

- Compilar **fuera de Dropbox** (`~/horos-build`) — los submódulos (ITK/VTK/GDCM/DCMTK/...) pesan ~1.8GB y saturan la sincronización, y además Dropbox mostró bloqueos de permisos intermitentes hacia las herramientas de esta sesión.
- `CMAKE_POLICY_VERSION_MINIMUM=3.5` (cmake 4.x rechaza `cmake_minimum_required` viejos).
- Parches de `<fp.h>` → `<math.h>` (header eliminado hace años) en libpng vendored de OpenJPEG/VTK/ITK.
- Parches de `#define fdopen NULL` (guardas de Mac clásico) en zlib vendored de OpenJPEG/ITK.
- `BUILD_CODEC=OFF` en OpenJPEG y Grok (sus ejecutables CLI fallan por libtiff; Horos solo usa la librería).
- Fix de ruta de includes de OpenJPEG en GDCM/CMake.sh.
- Fix de bug de Eigen (`trt.derived()` → `trt`) en VTK, incompatible con clang nuevo.
- `DCMTK_ENABLE_CXX11=ON` (si no, usa una ruta de compatibilidad pre-C++11 con bug).

Resultado: `~/horos-build/build/Build/Products/Debug/Horos.app` — build exitoso, ~319MB (incluye los dos instaladores de Weasis).

### App Sandbox: hallazgos críticos post-build

- El `.app` compilado necesita re-firma con entitlements `com.apple.security.network.server` + `network.client` (además del `app-sandbox` que ya traía) — **sin esto, Web Server y DICOM Listener fallan con "puerto en uso" aunque el puerto esté libre**. Comando (repetir tras cada rebuild, se pierde):
  ```
  codesign --force --sign - --entitlements /tmp/horos-ents.plist Horos.app
  ```
  (ver plist de entitlements usado: app-sandbox, network.server, network.client, automation.apple-events, cs.disable-library-validation, get-task-allow, files.user-selected.read-write)
- **La UI de escritorio se ve rota (íconos gigantes, paneles encimados) si no se aplica este segundo parche, también tras cada rebuild** (ver hallazgo completo en "Validado hasta ahora"): Xcode 26 graba SDK 26.5 en el binario, disparando el render "Liquid Glass" de macOS 26 sobre un XIB de 2015 que nunca lo esperó. Spoofear el SDK al valor que usa la build de producción que sí se ve bien (13.3) arregla el render sin tocar el XIB:
  ```
  vtool -set-build-version macos 11.0 13.3 -replace -output Contents/MacOS/Horos Contents/MacOS/Horos
  ```
  Hacer esto ANTES de re-firmar (el parche invalida la firma anterior).
- Efecto colateral del sandbox: el proceso corre con `~` (home) redirigido a `~/Library/Containers/org.horosproject.horos/Data/...`. Cualquier ruta tipo `~/Library/Application Support/Horos/WebServicesHTML` en el código se resuelve ahí, NO en el home real — Horos copia ahí automáticamente el contenido de `WebServicesHTML` la primera vez que arranca el Web Server ("custom web pages").
- **Para iterar en el portal web sin recompilar** (solo HTML/CSS/JS), escribir directo en:
  `~/Library/Containers/org.horosproject.horos/Data/Library/Application Support/Horos/WebServicesHTML/`
  Cambios en Objective-C (`.mm`) sí requieren recompilar + re-firmar + volver a sincronizar el HTML si también cambió.

### Transferir Horos.app a otra máquina (para pruebas de distribución)

**Antes de empacar**: confirmar que `Horos.app` ya tiene aplicados los 2 parches post-build de la sección anterior (spoof de SDK + re-firma de entitlements) — si no, la copia distribuida sale con la UI de escritorio rota y/o sin poder abrir puertos.

```
cd ~/horos-build/build/Build/Products/Debug
ditto -c -k --sequesterRsrc --keepParent Horos.app Horos-para-transferir.zip
```
(`ditto`, no un zip de Finder, para preservar la firma de código). En la máquina destino: descomprimir, **click derecho → Abrir** la primera vez (Gatekeeper, firma ad-hoc no notarizada), activar Web Server en Preferences, importar al menos un estudio DICOM para ver los íconos.

### Build Release publicado (2026-07-22)

Se compiló por primera vez en configuración **Release** (antes solo se había hecho Debug). Notas del proceso:
- `xcodebuild -scheme Horos -configuration Release` falló al inicio pidiendo un certificado "Mac Development" — se resolvió pasando `CODE_SIGN_IDENTITY="-" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO DEVELOPMENT_TEAM=""` en la línea de comandos (misma firma ad-hoc que se aplica manualmente después de todos modos).
- El build falló después en `CpResource .../dciodvfy`: `strip` reportó "truncated or malformed object". Causa: `Binaries/dciodvfy` (binario x86_64 de 2020, gitignorado, se genera descomprimiendo `Binaries/dciodvfy.zip`) estaba truncado en disco (7,733,248 bytes vs. 8,218,096 reales del zip) — una descompresión anterior se cortó a medias. Fix: `rm Binaries/dciodvfy && unzip Binaries/dciodvfy.zip`. Debug no lo sufría porque esa configuración no corre `strip` sobre los recursos copiados.
- Con eso, Release compiló limpio (313MB, más chico que el Debug de 370MB). Se le aplicaron los mismos 2 parches post-build de siempre (spoof de SDK a 13.3 + re-firma con entitlements) y se publicó como [GitHub Release `horos-app-release`](https://github.com/delmoralmb-s8/horos/releases/tag/horos-app-release) (zip de 241MB vía `ditto`), en vez de commitearlo al repo — mismo criterio que los instaladores de Weasis.

## Validado hasta ahora

- [x] Visor Cornerstone3D renderiza DICOM real (radiografía de mano, y luego un CT de cráneo) vía `/wado`, sin Java.
- [x] Tema oscuro con paleta oficial de Horos aplicado y visible en el portal real.
- [x] Los 4 iconos de acción aparecen y funcionan en el Study List real.
- [x] Modo embebido (`?xid=&sid=`) abre directo al estudio, sin login/worklist de por medio.
- [x] Sin parpadeo de pantallas intermedias al abrir el visor.
- [x] Botón de regreso siempre visible, lleva al Study List real de Horos.
- [x] Horos compila limpio en Xcode 26 / macOS 26 con los parches documentados.
- [x] **Weasis nativo funcional (camino feliz)**: con Weasis ya instalado, el ícono ⬡ abre la app y carga el estudio correctamente. Sintaxis real (`weasis://?$dicom:get -w "..."` percent-encoded) confirmada contra la documentación oficial de Weasis, no adivinada.
- [x] Instalador de Weasis (Mac ARM + Mac Intel + Windows/.msi) empacado dentro de Horos.app.
- [x] **Detección de Weasis/plataforma movida al cliente** (`weasis-open.js`): el servidor no puede saber qué tiene instalado un cliente remoto (VPN/red local), así que toda la detección vive en el navegador. Primer intento (medir si la pestaña pierde el foco tras abrir `weasis://`) resultó poco confiable — los navegadores modernos ya no disparan `blur`/`visibilitychange` de forma consistente para el diálogo de "¿permitir abrir esta app?" (protección anti-fingerprinting). Rediseño: siempre se intenta abrir el link, y siempre se ofrece un aviso pequeño y descartable ("¿no se abrió? descargar instalador") en vez de decidir por el usuario.
- [x] **Validado en Windows real**: descarga el `.msi` correcto y abre Weasis correctamente. Falta solo confirmar en una segunda Mac (pendiente, menor prioridad — el mecanismo ya está probado en 2 de 3 plataformas).
- [x] **Botón de Download arreglado.** Causa raíz: `/tmp` hardcodeado en `processZip` (dos lugares en `WebPortalConnection+Data.mm`) — bajo App Sandbox (necesario para el fix de puertos) el `/tmp` global del sistema no es accesible; cada app sandboxed tiene su propio temp privado. Cambiado a `NSTemporaryDirectory()`.
- [x] **Consistencia visual entre páginas**: `main.html` ("Recently Viewed Patients") y `study.html` (vista de estudio + lista de series) ya tenían íconos MUY viejos (osirix.png redondo, weasis.jnlp) porque solo se había actualizado `studyList.html`. Ahora las 3 comparten los mismos 4 íconos (halcón/`horos://`, descarga, ojo/Cornerstone, Weasis con `weasisLaunchURI`). Se agregó `weasisLaunchURI` también a `DicomSeriesTransformer` (antes solo existía en `DicomStudyTransformer`) para que funcione a nivel de serie, no solo de estudio completo.
- [x] **Revisión completa de las 19 plantillas HTML del portal.** Encontrados y arreglados 3 problemas transversales (afectaban varias páginas a la vez, un solo fix cada uno):
  - Inputs de texto/contraseña/select se veían blancos sobre el fondo oscuro (login, Password Forgotten, buscador de main.html, selects de fecha en admin/user.html) — el CSS solo cubría inputs dentro de `.basic`. Ahora aplica globalmente en `style.css`.
  - `.message` (mensajes de éxito) no tenía color definido — invisible sobre fondo oscuro. Agregado.
  - Código muerto de Flash Player (SWF) en `series.html`, con su propio preference `Info.proposeFlash` — Flash no corre en ningún navegador desde ~2020 sin importar la preferencia. Simplificado a usar siempre `<video>` (ya existía como fallback).
  - `emailTemplate.html`/`tempUserEmail.html` **no se tocaron a propósito**: son cuerpos de correo renderizados por el cliente de email del destinatario, no por nuestro portal.
- [x] **Bug de doble link "Home" en `study.html` arreglado.** Al entrar desde "Recently Viewed Patients" (`main.html`, con `&back=main`), la plantilla mostraba dos links "Home" en el breadcrumb. Causa: el motor de plantillas comparaba `%[IF:backLink=="main"%` (string vs literal) y, por razones no 100% aisladas (el comparador `==` funciona en otros lugares del código con precedente probado), no suprimía el segundo link. En vez de seguir depurando el comparador frágil, se movió la decisión al servidor: nuevo booleano `showSecondBackLink` calculado en `WebPortalConnection+Data.mm`, y la plantilla ahora usa `%[IF:showSecondBackLink%` (sin comparación de strings). Requiere rebuild (cambio en `.mm`) — aplicado.
- [x] **Interfaz de escritorio (Cocoa/AppKit) arreglada — causa raíz encontrada, no era un bug del XIB.** macOS decide el modo de renderizado (legado vs "Liquid Glass" de Tahoe) según el SDK con el que se compiló la app, grabado en el binario (`LC_BUILD_VERSION`). Comparando con `otool`/`vtool -show-build`: el Horos de producción del usuario (`/Applications/Horos.app`, que se ve bien) fue compilado con **SDK 13.3** (Ventura, ~2023); nuestro build fresco con Xcode 26 quedó con **SDK 26.5** (Tahoe) — eso dispara el layout nuevo sobre un XIB de 2015 (`deployment version="101100"` = macOS 10.11) nunca diseñado para él, causando los íconos gigantes/paneles encimados. Fix: `vtool -set-build-version macos 11.0 13.3 -replace -output ... Contents/MacOS/Horos` sobre el binario YA COMPILADO (sin recompilar, sin tocar el XIB), luego re-firmar. macOS le cree el metadato y aplica el modo de compatibilidad correcto. **Hay que repetir este paso en cada build futuro** (ver receta de build más arriba), junto con el re-firmado de entitlements — ambos se pierden al recompilar desde Xcode.

## Pendiente / siguientes pasos

- [x] **Barra de posición vertical, control de velocidad de cine y overlay DICOM de 4 esquinas (2026-07-22).** A petición del usuario (con captura de referencia):
  - Barra de scroll **vertical** en el borde derecho del visor (además de la horizontal ya existente) — ambas sincronizadas entre sí y con rueda/flechas/cine.
  - Control de velocidad de cine (slider 1-72 fps) junto al botón play/pausa; si el cine está corriendo, cambiar la velocidad lo reinicia al toque con el nuevo fps.
  - Overlay DICOM en las 4 esquinas del visor, igual que un PACS: **esquina 1** (arriba-izq.) nombre/fecha nac./sexo/edad/ID del paciente; **esquina 2** (arriba-der.) institución, procedimiento, study ID, accession number; **esquina 3** (abajo-der.) frame N/N, Window/Level, coordenadas de pixel bajo el cursor; **esquina 4** (abajo-izq.) descripción de la serie y grosor de corte.
  - Los datos de paciente/estudio/institución **no vienen del backend** (no se tocó ningún `.mm`) — se leen directo del DICOM crudo en el cliente con `dicom-parser` (ya era dependencia), pidiendo la primera imagen de la serie una vez y extrayendo los tags (`x00100010`, `x00321060`, etc.) — evita agregar campos nuevos a `seriesList.json`/`studyList.json` para datos que ya viajan en cada imagen.
  - Window/Level y coordenadas de pixel se recalculan en vivo (`VOI_MODIFIED`, `mousemove` + `viewport.canvasToWorld` + `cornerstone.utilities.worldToImageCoords`).

- [x] **Visor (ojo) a nivel de serie individual — arreglado.** Fix aplicado en dos partes: (1) `study.html` línea del ícono de serie ahora manda `?xid=%Study.XID%&series=%Series.XID%&sid=...` en vez de `xid=%Series.XID%` (el visor solo sabe resolver xids de estudio); (2) el visor reconstruido lee el nuevo parámetro `series` y pre-selecciona esa serie en el sidebar y en el stage, cerrando el hueco que quedaba en el fix anterior (que solo evitaba el "Sin imágenes visualizables" pero perdía la serie clicada).

### Reconstrucción del visor Cornerstone3D (2026-07-21)

**Contexto:** el proyecto fuente de Vite (`viewer-src/`) vivía en el scratchpad de una sesión anterior y se perdió (no había respaldo en Dropbox ni en `~/horos-build`, solo el bundle ya compilado en `Horos/Resources/WebServicesHTML/viewer/assets/`). Se reconstruyó desde cero usando ese bundle minificado como referencia de comportamiento exacto (endpoints, nombres de query params, flujo de `sid`, fix del "flash" de login), replicando 1:1 la lógica original + 4 features nuevas pedidas:

- **Scroll de stack con rueda del mouse**: `StackScrollMouseWheelTool` de `@cornerstonejs/tools`, activo siempre (no choca con Wwwc/Pan/Zoom que usan click izquierdo).
- **Scroll con flechas ↑/↓**: listener de teclado + `toolUtilities.scroll(viewport, {delta})`.
- **Cine (play/pause)**: botón nuevo en la toolbar, usa `cornerstoneTools.utilities.cine.playClip/stopClip` (12 fps).
- **Indicador de carga**: barra de progreso simple (CSS, indeterminada) mientras se arma el stack — **ponytail:** no hay evento de progreso por-imagen expuesto en esta versión de `@cornerstonejs/dicom-image-loader`, así que es feedback aproximado, no % real de bytes descargados. Subir a progreso real si algún día importa, requeriría parchear el loader para emitir eventos por frame.
- **Pre-selección de serie** (ver arriba): nuevo query param `?series=`.

Detalles técnicos de la reconstrucción:
- Proyecto en `viewer-src/` (scratchpad de la sesión — **aún no tiene respaldo permanente**, ver pendiente abajo).
- Stack: `@cornerstonejs/core` + `/tools` + `/dicom-image-loader` v1.86.x (Vite 5).
- `@cornerstonejs/tools` trae opcionalmente un worker de segmentación (`@icr/polyseg-wasm`) que rompía el build de Vite (import ESM de `.wasm` sin plugin). Como no se usa segmentación, se stubeó con un alias vacío en `vite.config.js` (`src/stubs/polyseg-empty.js`) en vez de agregar `vite-plugin-wasm` — **ponytail:** si algún día se agregan herramientas de segmentación (ROI, brush, etc.), quitar el stub y agregar el plugin real.
- Build (`npm run build`) sincronizado manualmente a las 3 rutas de siempre (repo `~/horos-build`, bundle de `Horos.app`, contenedor sandboxed).
- **No probado en vivo todavía** — falta abrir el Horos compilado y confirmar: (a) el fix de serie individual, (b) scroll de rueda/flechas, (c) cine, (d) que el resto de funcionalidad ya validada antes (login flash-free, modo embebido, tema oscuro, W/L·Pan·Zoom·Reset) no se rompió en la reconstrucción.

- [x] `viewer-src/` respaldado en `~/horos-build/viewer-src/` (dentro del repo git de `horos-build`, con `.gitignore` para `node_modules/`+`dist/`) — ya no depende del scratchpad de la sesión.
- [x] **Barra de posición del stack ("N de N") añadida.** Slider horizontal + contador sobre el HUD del visor: se sincroniza solo al hacer scroll (rueda/flechas/cine, vía evento `STACK_NEW_IMAGE` de Cornerstone3D) y también se puede arrastrar para saltar directo a una imagen (`viewport.setImageIdIndex`). Se oculta en series de una sola imagen.
- [x] **Bug de rendimiento arreglado: fuga de contextos WebGL en las miniaturas del sidebar.** Reportado por el usuario: scroll incómodo con mouse/touchpad sobre la lista de series, y avance de imagen a imagen lento en el visor principal. Causa raíz: `renderThumb` creaba un `StackViewport` completo (`renderingEngine.enableElement`) por cada miniatura de serie, y nunca lo liberaba (`disableElement`) — cada estudio visitado sumaba más contextos WebGL vivos compitiendo por el mismo hilo de render/GPU que usa la `RenderingEngine` compartida con el visor principal, degradando todo (scroll incluido, no solo las miniaturas). Fix: reemplazado por `cornerstone.utilities.loadImageToCanvas({canvas, imageId, thumbnail:true, requestType:'thumbnail'})` — helper oficial de Cornerstone3D para miniaturas, dibuja a un `<canvas>` 2D plano sin registrar un viewport persistente.
- [x] **Bug visual arreglado: miniaturas del sidebar chicas y pegadas a la esquina.** Efecto colateral del fix de rendimiento anterior: `loadImageToCanvas({thumbnail:true})` fuerza el canvas a 256px físicos y calcula su CSS width/height como `256/devicePixelRatio` — en una pantalla Retina (dpr=2) eso da 128px CSS dentro de una caja de sidebar de ~170-190px, dejando la miniatura chica en la esquina superior izquierda en vez de llenar la caja. Fix: se dejó de pasar `thumbnail:true` y en vez de eso se fija `canvas.width/height` al tamaño real del contenedor (`clientWidth × devicePixelRatio`) antes de llamar a `loadImageToCanvas`, para que su cálculo interno de estilo dé exactamente 100% de la caja.
- [x] **Bug arreglado: miniaturas del sidebar no mostraban una vista previa real de la serie.** No era de tamaño (eso ya se había corregido) sino de contenido: `renderThumb` pedía el WADO con `objectUID: series.xid`, pero `objectUID` debe ser un `sopInstanceUID` real de una imagen (el backend lo valida contra `DicomImage.compressedSopInstanceUID` en `WebPortalConnection+Data.mm`) — `xid` es el identificador de la *serie*, no de una imagen, así que el WADO no encontraba nada ("image uid not found ! ..." en el log de Horos) y la miniatura salía en negro/sin contenido real. Fix: usar `series.keyInstanceUID`, que `processSeriesListJson` ya manda en `seriesList.json` (el `sopInstanceUID` de la imagen de en medio de la serie), sin necesitar una llamada extra.
- [ ] Probar en vivo las 4 features nuevas + la barra de posición + el fix de rendimiento + el fix de tamaño/contenido de miniaturas + regresión de lo ya validado (ver arriba).

- [ ] Confirmar Weasis en una segunda Mac (mecanismo ya validado en Windows + Mac Apple Silicon; falta solo esta combinación, menor prioridad).

- [ ] **Verificar ícono "Abrir en Horos" (halcón).** El link ya existía en el `studyList.html` original de Horos y el protocolo está registrado y funcional. **Hallazgo de esta sesión**: en la máquina de desarrollo, "OsiriX Lite" (app de terceros) reclama `osirix:`, `horos:` y `osirixkey:` como handler default, ganándole la ambigüedad a Horos en Launch Services — por eso el ícono parecía "no hacer nada" (en realidad abría OsiriX Lite). Confirmado que el código de Horos maneja ambos esquemas idénticamente (`AppController.m getUrl:withReplyEvent:`); para un usuario final sin OsiriX Lite instalada esto no pasaría. Sin resolver en esta máquina de desarrollo (requeriría tocar Launch Services o desinstalar OsiriX Lite, no se hizo). También hay un diálogo nativo de Horos ("¿Activar el esquema URL?") la primera vez que se usa — comportamiento esperado, no un bug.

- [ ] **Rediseño visual más profundo de `main.html`/login** (más allá del fix de inputs ya hecho): el prototipo de home/login diseñado en el visor (Cornerstone project) tiene un layout tipo tarjetas más moderno que las tablas HTML actuales — portarlo conservando los forms/variables `%[IF]%` existentes es un cambio más grande, no hecho en esta sesión.
- [ ] Eliminar el archivo huérfano `flash_detect_min.js` (ya sin ninguna referencia, dead file inofensivo, no se tocó).
- [ ] Decidir si el visor propio (login/home/worklist internos del proyecto Cornerstone) se conecta alguna vez al login real de Horos, o se deja solo como shell del modo embebido (que es su uso real hoy).
- [ ] Automatizar la sincronización del build del visor (hoy es manual a 3 rutas) — considerar un script o hook de build de Xcode.
- [ ] Probar con más modalidades (CT multi-imagen/serie, no solo DX de imagen única) para validar scroll de stack en el visor.

## Validado por el usuario en vivo esta sesión (evidencia directa, no solo compilación)

- Weasis en Windows: descarga el `.msi` correcto y abre la app correctamente.
- Botón de Download: confirmado que ya descarga.
- Interfaz de escritorio: confirmado "ya se ve bien" tras el parche de SDK.
- Los demás items de "Validado hasta ahora" arriba fueron confirmados por evidencia técnica (curl, logs, compilación) dentro de la sesión, no necesariamente con captura de pantalla del usuario en cada uno.
