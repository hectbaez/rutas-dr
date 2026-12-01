# Rutas DR · senderos de República Dominicana en 3D

Visor web de rutas de senderismo de República Dominicana. Eliges una ruta y solo se carga el terreno de esa zona
(no hay un mapa completo en memoria). Se puede explorar desde arriba, ver el perfil de elevación y recorrer el
sendero completo en primera persona.

Hoy incluye cuatro rutas en la Cordillera Central, todas alrededor del Pico Duarte:

| Ruta | Longitud | Notas |
|---|---|---|
| Pico Duarte (desde La Ciénaga) | 21,4 km | La ruta clásica desde La Ciénaga de Manabao |
| Pico Duarte (por Valle de Bao) | 17,7 km | Variante desde La Guácara (lado de Jarabacoa) |
| Mata Grande → Pico Duarte → Manabao | 55,7 km | Travesía: sube por Loma del Oro y Valle de Bao, baja por la ruta clásica |
| Manabao → Valle del Tetero | 15,1 km | Ruta clásica hasta El Cruce y desvío al sur; la cumbre se ve desde el valle |

## Qué puede hacer

- **Terreno 3D realista** a partir de elevaciones reales, con color por altura y pendiente, ríos, árboles, arbustos y rocas.
  También hay un estilo de bloques ("Bloques").
- **Sendero continuo** dibujado sobre el relieve (opción "Resaltar sendero").
- **Puntos de la ruta** (inicio, agua, descanso, acampada, cumbre…) con etiquetas y tiempos estimados entre ellos.
- **Perfil de elevación** interactivo, con subida/bajada total y tiempo estimado (regla de Naismith).
- **Recorrido guiado en primera persona** por la ruta completa: pausa, velocidad, barra de progreso, avisos al pasar
  por cada punto, y mirar alrededor arrastrando.
- **Cumbres de referencia**: balizas y etiquetas que se ven aunque el relieve o los árboles las tapen
  (clic en una etiqueta para mirar hacia ella).
- **Minimapa** para navegar; en el recorrido, saltar a otro punto del sendero.
- **Responsive**: menú lateral, panel plegable y controles táctiles en móvil. Selector de calidad
  (Baja / Media / Alta); en móvil arranca en "Baja".

## Cómo usarlo

Requiere Node.js 20.11 o superior (solo para el servidor local y los scripts; la app no tiene dependencias).

```bash
npm start            # servidor estático en http://localhost:5173
```

Abre `http://localhost:5173` y elige una ruta. La librería three.js se carga desde un CDN, así que hace falta conexión
a internet (también para las elevaciones, que se descargan al elegir una ruta).

### Controles

| | Escritorio | Móvil |
|---|---|---|
| Girar | botón izquierdo + arrastrar | un dedo |
| Acercar / alejar | rueda | pellizco |
| Mover el mapa | botón derecho + arrastrar, `WASD` o flechas | dos dedos |
| Ir a un punto | clic en el minimapa | toca el minimapa |
| Recorrido | pausa: `espacio` · salir: `Esc` | botones de la barra |

## Datos

Las rutas están en `data/routes.json` (ya generado). Para regenerarlo o agregar rutas:

```bash
npm run build:data                                          # todas las rutas
node scripts/build-routes.mjs --only=manabao-valle-del-tetero   # solo una (conserva las demás)
node scripts/build-routes.mjs --refresh                     # vuelve a descargar de OpenStreetMap
```

- `scripts/routes.config.mjs` define cada ruta: qué tramos de OSM la forman, sus puntos en orden y sus cumbres de referencia.
- `scripts/build-routes.mjs` descarga de Overpass (con reintentos y espejos), ordena los tramos en un recorrido continuo,
  calcula la distancia de cada punto y guarda todo en `data/cache/` para no depender de Overpass otra vez.
- Para agregar una ruta basta una entrada nueva en la configuración.

Los puntos que no existen como nodo en OpenStreetMap (por ejemplo Valle de Bao, Loma del Oro o Valle del Tetero) se ubican
en el empalme de los tramos de OSM y están marcados como "derivados" en la configuración. Los **tipos** de punto
(descanso, acampada, control…) los asigné yo; conviene que alguien que conozca la ruta los confirme.

## Limitaciones conocidas

- El terreno tiene entre 30 y 130 m por celda según la ruta y la calidad; de cerca se nota poligonal.
- Árboles, ancho del sendero, ríos y balizas están exagerados a propósito para que se vean a esta escala.
- La ubicación de los árboles se calcula por altura y pendiente, no con datos reales de bosque.
- Las elevaciones del perfil vienen del modelo digital de elevación, no de un GPS; la pendiente es aproximada.
- A la ruta Mata Grande → Pico Duarte → Manabao le faltan algunos ríos del norte (Overpass no respondió).
  Se completan al volver a generar los datos.
- Los tiempos son una estimación de solo ida; no sustituyen la planificación real de la excursión.

## Estructura

```
index.html, style.css     interfaz (escritorio y móvil)
src/main.js               escena, navegación, calidad, interfaz
src/terrain.js            descarga de elevaciones de la zona elegida
src/smooth.js             terreno realista, sendero, ríos, vegetación
src/voxels.js             estilo de bloques
src/markers.js            puntos de la ruta y balizas de cumbres
src/profile.js            perfil de elevación y tiempos
src/tour.js               recorrido guiado en primera persona
src/minimap.js            minimapa
scripts/                  servidor local y generación de datos
data/                     rutas generadas y caché de OpenStreetMap
```

## Fuentes y atribución

- Rutas, puntos y ríos: © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), bajo la licencia ODbL.
- Elevación: [Terrain Tiles de AWS](https://registry.opendata.aws/terrain-tiles/) (SRTM, entre otras fuentes).
- 3D: [three.js](https://threejs.org/).

## Licencia

Este proyecto tiene dos licencias, una por cada tipo de contenido:

| Qué | Dónde | Licencia |
|---|---|---|
| **Código** | `src/`, `scripts/`, `index.html`, `style.css` | [MIT](LICENSE): úsalo, modifícalo y distribúyelo libremente, conservando el aviso de autoría |
| **Datos** (rutas, puntos, ríos) | `data/` | [ODbL 1.0](data/LICENSE.md): atribución a OpenStreetMap y compartir igual las bases de datos derivadas |

- La licencia MIT **no** cubre los datos, y la ODbL no obliga a licenciar el código con ella.
- Si publicas un mapa hecho con estos datos, muestra la atribución **© colaboradores de OpenStreetMap**
  (la aplicación ya la muestra en una esquina del mapa).
- La elevación no está en el repositorio: se descarga de los Terrain Tiles de AWS, que combinan varias fuentes con sus
  propios avisos de atribución.
- Esto es orientación general, no asesoría legal.
