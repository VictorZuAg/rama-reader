# Rama Reader

Lector de escritorio de solo lectura para archivos locales Markdown (`.md`, `.markdown`) y datos estructurados (`.json`, `.yaml`, `.yml`). Usa Rust y Tauri 2 con una vista TypeScript sin framework. La interfaz y los documentos se cargan offline, sin cuenta ni espacio de trabajo.

## Instalación

Descarga el paquete correspondiente si ya lo tienes disponible. Para generarlo desde el código, instala Node.js compatible con Vite 7 (20.19+ o 22.12+), npm, Rust mediante rustup y los [prerrequisitos de Tauri para tu sistema](https://v2.tauri.app/start/prerequisites/). Rustup selecciona la versión fijada en `rust-toolchain.toml`. Ejecuta los comandos desde la raíz del repositorio.

### macOS 15 o posterior

1. Abre `Rama-Reader-macOS-Apple-Silicon.dmg` si tienes el paquete local para Apple Silicon.
2. Arrastra **Rama Reader** a **Aplicaciones**, expulsa la imagen y abre la app desde **Aplicaciones**.
3. En el primer inicio, selecciona los formatos que quieras abrir con Rama Reader. Puedes cambiar la selección desde **Configuración** al pie de la ventana.

El DMG local está firmado ad hoc. Para distribuirlo a otros equipos queda pendiente la [firma Developer ID y notarización](https://v2.tauri.app/distribute/sign/macos/).

Para generar un DMG universal para Apple Silicon e Intel en una Mac con Xcode y sus herramientas de línea de comandos:

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm ci
npm run tauri -- build --target universal-apple-darwin --bundles dmg -- --locked
```

El DMG se genera en `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`.

### Windows 11 x64

Abre el instalador `*-setup.exe` y sigue el asistente. Para generarlo en Windows, prepara Visual Studio Build Tools con **Desarrollo para el escritorio con C++**, Windows SDK y WebView2. El [instalador NSIS](https://v2.tauri.app/distribute/windows-installer/) incluye el redistribuible offline de WebView2.

```powershell
npm ci
npm run tauri -- build --bundles nsis -- --locked
```

El instalador queda en `src-tauri/target/release/bundle/nsis/`. Para elegir Rama Reader como predeterminado, ve a **Configuración → Aplicaciones → Aplicaciones predeterminadas** y selecciona Rama Reader para cada extensión deseada.

### Linux

Compila en la familia de distribución de destino con WebKitGTK 4.1, GTK 3 y los paquetes de desarrollo de [Tauri para Linux](https://v2.tauri.app/start/prerequisites/#linux).

**Debian y Ubuntu**

```sh
npm ci
npm run tauri -- build --bundles deb -- --locked
```

En `src-tauri/target/release/bundle/deb/`, instala el archivo generado con `sudo apt install ./nombre-del-paquete.deb`, sustituyendo el nombre por el del archivo.

**Fedora**

```sh
npm ci
npm run tauri -- build --bundles rpm -- --locked
```

En `src-tauri/target/release/bundle/rpm/`, instala el archivo generado con `sudo dnf install ./nombre-del-paquete.rpm`, sustituyendo el nombre por el del archivo.

Usa **Abrir con** en tu gestor de archivos para elegir Rama Reader como predeterminado. El nombre del ajuste depende del entorno de escritorio.

El DMG para Apple Silicon se probó localmente. La instalación en Intel, Windows y Linux queda pendiente de validación completa. Las instrucciones de compilación apuntan a las rutas de salida predeterminadas de Cargo.

## Uso

- Abre un archivo con **Abrir archivo**, **⌘/Ctrl + O**, arrastre o el comando `universal-markdown-reader -- "ruta al documento.md"`.
- Los YAML genéricos abren en **Árbol**. Al identificar Docker Compose o GitHub Actions, Rama abre **Arquitectura** con relaciones declaradas y saltos al YAML. El análisis abarca un archivo local.
- Para JSON o YAML, abre **Mapa** para explorar nodos y ramas, ajustar el zoom y seleccionar una ruta. Usa **Árbol** para plegar objetos y listas y buscar claves o valores. **Texto** conserva el contenido y muestra la línea y columna si hay un error. Los archivos de más de 4 MiB se rechazan. La vista estructurada admite hasta 10 000 nodos y 100 niveles. Los YAML de más de 524 288 unidades UTF-16 pasan a Texto. Los alias se muestran como referencias.
- El índice Markdown se genera a partir de los encabezados. Cambia el tamaño con los controles de zoom y elige entre Sistema, Claro u Oscuro.
- Los cambios externos se detectan automáticamente. El lector usa la sección visible para recuperar tu posición en el documento. Si la revisión nueva no se puede leer, un aviso permite volver a cargar.
- El perfil inicial incluye CommonMark y extensiones GFM seleccionadas (tablas, tareas, tachado y alertas). El HTML documental crudo queda inerte. Los recursos locales se limitan a imágenes estáticas PNG, JPEG y WebP bajo el directorio permitido. El código se muestra siempre y aplica resaltado básico a algunos lenguajes.

## Desarrollo

Con los requisitos de instalación listos, inicia la aplicación en modo de desarrollo:

```sh
npm ci
npm run tauri -- dev
```

`npm run dev` abre el prototipo de navegador con un documento de muestra. Para verificar el proyecto:

```sh
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --no-bundle
```

Consulta [las comprobaciones realizadas](docs/VALIDATION.md), [PRODUCT.md](PRODUCT.md) y [DESIGN.md](DESIGN.md) para alcance, flujos y decisiones de interfaz, y [la guía de distribución](docs/RELEASE.md) para preparar los paquetes y validar el doble clic en perfiles limpios.

## Estado de publicación

Desarrollo local. Los avisos de algunos componentes empaquetados están en [public/notices](public/notices). Falta ratificar la licencia para el código propio y completar el inventario de dependencias nativas, firma y verificaciones de distribución antes de una publicación. La licencia candidata es MIT.
