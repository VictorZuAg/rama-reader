# Preparación de distribución

La matriz de CI comprueba formato, tipos, lint, pruebas Rust y compilación de producción en macOS ARM64 e Intel, Windows x64 y Ubuntu x64. Se ejecuta sin secretos de firma. La aceptación de un instalador requiere una prueba de escritorio por plataforma. Anotar commit, SHA-256 del paquete, sistema y arquitectura, WebView, fecha y resultado de cada paso. [Runners estándar de GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) · [Requisitos de Tauri](https://v2.tauri.app/start/prerequisites/)

## Paquetes candidatos

Ejecutar desde la raíz tras `npm ci`, con el Rust fijado por el repositorio.

| Destino | Construcción local | Prerrequisito de prueba |
| --- | --- | --- |
| macOS ARM64 e Intel | `rustup target add aarch64-apple-darwin x86_64-apple-darwin`, luego `npm run tauri -- build --target universal-apple-darwin --bundles dmg -- --locked` | Xcode y herramientas de línea de comandos. Verificar ambos segmentos usando `lipo -archs` sobre el ejecutable de la app instalada y cada arquitectura en hardware propio. |
| Windows x64 | `npm run tauri -- build --bundles nsis -- --locked` | Visual Studio C++ Build Tools, Windows SDK y WebView2. Validar en Windows 11 x64 con una cuenta estándar. |
| Linux x64 | `npm run tauri -- build --bundles deb,rpm -- --locked` | WebKitGTK 4.1, GTK 3 y herramientas de compilación; construir con la base más antigua de las distros que se vayan a declarar. Probar DEB en Ubuntu y RPM en Fedora antes de incluir estas rutas como soporte público. |

En macOS, el DMG público requiere firma Developer ID, hardened runtime y notarización. Verificar el archivo descargado en un equipo limpio y el ticket adjunto con `xcrun stapler validate`. En Windows, firmar artefactos antes de distribuir y validar Authenticode en una máquina de destino. La configuración de Windows usa `bundle.windows.webviewInstallMode.type = "offlineInstaller"`, que empaqueta el redistribuible Evergreen. Confirmar la primera instalación con la red deshabilitada y WebView2 ausente cuando el entorno de prueba lo permita. En Linux, preparar las dependencias de instalación según el gestor de paquetes. La lectura en un equipo ya preparado debe funcionar con la red deshabilitada. [Firma macOS](https://v2.tauri.app/distribute/sign/macos/) · [Firma Windows](https://v2.tauri.app/distribute/sign/windows/) · [Instalador Windows](https://v2.tauri.app/distribute/windows-installer/) · [DEB](https://v2.tauri.app/distribute/debian/) · [RPM](https://v2.tauri.app/distribute/rpm/)

## Alcance de la prueba

Los documentos deben estar en UTF-8, con BOM opcional y un máximo de 4 MiB. Para imágenes locales, probar PNG, JPEG y WebP de hasta 2 MiB y 8 megapíxeles por imagen, junto con el límite acumulado de 8 MiB y 16 megapíxeles por documento. Comprobar también el rechazo de imágenes animadas y la degradación al superar los límites. Incluye rutas relativas dentro del directorio del documento, contenido HTML documental inerte y un ejemplo con recursos remotos que deben quedar bloqueados. Verificar un mensaje legible al intentar abrir un documento más grande que el límite.

## Aceptación en un perfil limpio

1. Instalar como usuario estándar según las instrucciones del sistema. Confirmar que el lector figura en «Abrir con» para `.md` y `.markdown`. Elegir el lector como predeterminado desde la interfaz del sistema, respetando la elección previa hasta ese momento.
2. Probar el doble clic con la app cerrada y ya abierta, en ambas extensiones, usando rutas con espacios y Unicode. Repetir con «Abrir con», selector, arrastre y CLI. Probar dos aperturas seguidas y comprobar que se muestra la última, sin que una carga tardía revierta la vista.
3. En macOS, usar Finder → Obtener información → Abrir con → Cambiar todo, por cada extensión. En Windows, usar Configuración → Aplicaciones → Aplicaciones predeterminadas y buscar cada extensión. En Linux, usar el gestor de archivos y comprobar el MIME con `xdg-mime query filetype "archivo.md"` y `xdg-mime query filetype "archivo.markdown"`; consultar `xdg-mime query default text/markdown`. Revisar el `.desktop` instalado para `MimeType=text/markdown;` y para un `Exec` que acepte un archivo. Evitar asociar el lector a todo `text/plain`. [Predeterminados Windows](https://learn.microsoft.com/windows/apps/develop/windows-integration/default-apps-platform) · [Asociaciones MIME](https://specifications.freedesktop.org/mime-apps-spec/latest/) · [Registro macOS](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundledocumenttypes)
4. Abrir contenido con tablas, varios encabezados, listas de tareas, código e imágenes raster locales. Comprobar anclas, enlaces relativos y que la app no modifica el archivo. Confirmar errores recuperables para archivos eliminados o inaccesibles y codificación no compatible.
5. Conservar la ubicación y el foco durante un guardado externo, incluido uno que reemplaza el archivo original, y confirmar que la vista se recupera al recrear un archivo temporalmente eliminado. Al pasar a otro documento, sus recursos y revisiones deben sustituir los anteriores.
6. Repetir sin conexión y con red habilitada. Confirmar que abrir y recargar no solicita recursos de Internet. Comprobar que HTML documental carece de efectos activos y que rutas ajenas, enlaces simbólicos fuera del alcance, contenido excesivo e imágenes rechazadas mantienen una vista utilizable. Si existe navegación explícita HTTP o HTTPS, el contenido se abre en el navegador del sistema después de una acción del usuario.
7. Navegar con teclado al 200% y con VoiceOver, NVDA u Orca según el sistema. Comprobar foco visible, jerarquía de encabezados, alternativas de imágenes, estados y contraste en temas claro y oscuro. Ensayar actualización y desinstalación; verificar archivos y preferencias de otros programas intactos.

## Decisión de publicación

Preparar inventario y avisos de terceros a partir de los lockfiles y los recursos empaquetados. Revisar dependencias de producción y desarrollo con `npm audit` y Cargo Deny o `cargo audit`; revisar los resultados con cada excepción documentada. Contar con evidencia de compilación, controles de seguridad y accesibilidad y aceptación por paquete en la matriz. Registrar tamaños de descarga e instalación y las mediciones iniciales de arranque, memoria y recarga. Entregar el fuente, instrucciones, licencia, changelog, artefactos firmados donde corresponda y sus hashes. Habilitar reporte privado y publicar únicamente con autorización del fundador.
