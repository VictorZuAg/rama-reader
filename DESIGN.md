# Diseño del lector

El contenido ocupa una superficie blanca con bordes suaves sobre un fondo gris. El nombre del archivo queda en la cabecera del documento. La barra principal agrupa apertura, índice, zoom y apariencia. El índice es opcional y empieza cerrado para dar espacio a la lectura.

- Fondo `#f4f5f7`, superficie `#ffffff`, texto `#171a21` y azul de acción `#2351c7`. El tema oscuro usa superficies azul grisáceo y un acento azul claro.
- Instrument Sans en títulos, cuerpo y controles. Monoespaciada del sistema para código. Las fuentes se empaquetan localmente.
- Contenido alineado a la izquierda dentro de una columna de lectura. Tablas y código anchos desplazan su propio contenedor. El pie conserva el progreso y el acceso a la asociación cuando está disponible.
- Los controles tienen nombre accesible y foco visible. En ventanas estrechas, el índice se superpone a la vista y se cierra al elegir una sección o pulsar Escape.

La vista Arquitectura distribuye las conexiones en entradas separadas. Las dependencias usan un trazo continuo, la red uno discontinuo y el almacenamiento uno punteado. Al elegir un nodo, sus conexiones se resaltan manteniendo el estilo de cada relación.

Los nodos de Arquitectura llevan un icono de tipo. Los servicios con una referencia reconocida de las imágenes oficiales de PostgreSQL, Redis o Nginx muestran su marca empaquetada localmente. Los nombres de servicio y los tipos siguen visibles junto al icono.
