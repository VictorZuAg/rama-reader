# Validación de la compilación local

11 de diciembre de 2026 · 0.1.0 · macOS 26.6.2 Apple Silicon.

| Comprobación | Evidencia |
| --- | --- |
| TypeScript y Vite | `npm run build` completado. En Chrome se probaron índice y foco, zoom, tema, aviso de apertura, diseño compacto a 420 px y que el prototipo solicita solo recursos locales. |
| Rust | Compilación nativa, siete pruebas y Clippy estricto completos en Apple Silicon. Las pruebas cubren rutas Unicode, HTML documental, links opacos, rutas fuera de alcance, symlinks y archivos especiales, formato, imágenes malformadas y orígenes de navegación. |
| macOS en ejecución | Apertura de un `.md` en frío mediante LaunchServices, apertura por CLI de un `.markdown` con la app activa, navegación relativa y regreso, y recarga al reemplazar un archivo mediante renombrado. Los cambios se observaron en el árbol de accesibilidad del WebView nativo. |
| Lectura offline | El bundle extraído del ZIP abrió la guía por CLI al ejecutarse en un perfil temporal que deniega conexiones de red salientes al proceso. |
| Windows x64 | Los tests del módulo documental se comprobaron con `cargo check --tests --target x86_64-pc-windows-gnu`, sin ejecutarlos. El WebView, el instalador y la asociación se deben probar en Windows. |
| Linux ARM64 | La compilación de pruebas en Debian 13 con WebKitGTK llegó al crate GTK, cuyo compilador recibió SIGKILL dentro del contenedor limitado a 2 GiB. La prueba no llegó al binario. La máquina quedó con menos de 350 MiB libres y no permite otra instalación de dependencias para reintentar ahora. |
| Asociación macOS | `NSWorkspace.urlsForApplications(toOpen:)` reconoció ambos archivos de prueba. El bundle registra ambas extensiones como Viewer. La prueba conservó los predeterminados del sistema. |
| Bundle universal | `lipo -archs` confirmó ARM64 y x86_64. Se abrió un `.markdown` con el ejecutable x86_64 mediante Rosetta. La prueba en hardware Intel y el paquete con Developer ID/notarización siguen pendientes. |
| Auditoría | Revisión separada del núcleo y del adaptador nativo. Se corrigieron el arranque temprano en macOS, la recarga sin seguir enlaces simbólicos, la cobertura de CSP para fuentes locales y los límites de imágenes y encabezados. npm no reportó avisos. OSV consultó 460 entradas del lockfile Rust y devolvió cuatro avisos informativos de dependencias transitivas sin mantenimiento. |

El ZIP universal es una compilación local con firma ad hoc y frontend empaquetado, sin Developer ID ni notarización. SHA-256: `891bcf72e8b8c9df3c7fb5878bf8464e414bad5e8f03a6a3c08e59f67e7ede06`.

Avisos informativos para revisar antes de publicación. [chrono](https://rustsec.org/advisories/RUSTSEC-2026-0543.html) · [zbus_names](https://rustsec.org/advisories/RUSTSEC-2026-0371.html) · [zvariant](https://rustsec.org/advisories/RUSTSEC-2026-0370.html) · [zvariant_derive](https://rustsec.org/advisories/RUSTSEC-2026-0372.html)

La aceptación de distribución requiere elegir un visor predeterminado en perfiles limpios y probar el doble clic en ambas extensiones por SO, así como ejecutar los recorridos de accesibilidad, arrastre, instalación y desinstalación. El [plan de distribución](RELEASE.md) conserva esos pasos y los requisitos de firma.

## Diseño editorial

Se comprobó la vista en Chrome a 1280 y 420 px, con documentos y sin ellos, y en temas claro y oscuro. Pasaron las interacciones del prototipo para índice, foco, zoom, avisos y cambio de tema. Se verificaron el contraste de texto y controles principales y el ancho de la barra compacta con la acción Volver activa.

El ZIP editorial conserva el binario universal y la firma local ad hoc. SHA-256: `d3a3bbdb562cf13e7ffef663ecabaa08ad4ce6f4889fbf4d7dc68a249d76b89c`.
