# Rama Reader

El fundador aprobó construir un lector propio para Windows, macOS (Apple Silicon e Intel) y Linux. Cualquier persona debería poder abrir un Markdown local desde el explorador de archivos, sin preparar una biblioteca, iniciar sesión o conectarse a internet. El documento se conserva intacto.

## MVP

- Un documento visible. Apertura por asociación de ambas extensiones, CLI, selector y arrastre. El sistema operativo permite al usuario elegir su aplicación predeterminada.
- Markdown común y extensiones GFM, tablas, listas de tareas, recursos raster locales dentro del directorio autorizado, anclas y enlaces. Código legible con resaltado local acotado.
- Recarga automática con conservación del contexto, navegación de regreso, índice, zoom, tema y lectura por teclado.
- Lectura offline, recursos remotos bloqueados, límites y permisos mínimos. Los enlaces web se delegan por acción explícita.
- Mermaid, ecuaciones, edición, impresión, pestañas y exportación quedan fuera de esta versión inicial.

## Flujos

La aplicación sin archivo ofrece un selector y un destino de arrastre. Una apertura presenta el documento directamente. Desde el índice se salta a una sección. Un enlace Markdown abre el destino; Volver recupera el documento previo. Una recarga conserva la posición siempre que se mantenga la estructura. Los errores se muestran junto al documento o a la acción de apertura. La interfaz inicial está en español, una decisión reversible.

## Candidato técnico

Rust y Tauri 2, TypeScript estricto sin framework y Vite. El núcleo es responsable de lectura, políticas, Markdown y recarga. El WebView local presenta los resultados. El prototipo de navegador usa una guía empacada como muestra.

## Formatos estructurados

JSON, YAML y YML se abren en Mapa, Árbol y Texto. El lector conserva los valores originales y detecta errores de sintaxis. Las referencias YAML se muestran sin expandir.
