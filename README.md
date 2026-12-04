# Rutas DR · senderos de República Dominicana en 3D

Visor web de rutas de senderismo de República Dominicana. Eliges una ruta y solo se carga el terreno de esa zona
(no hay un mapa completo en memoria). Se puede explorar desde arriba, ver el perfil de elevación y recorrer el
sendero completo en primera persona.

Hoy incluye cuatro rutas en la Cordillera Central, todas alrededor del Pico Duarte:

| Ruta | Longitud (trazado · etiquetas de OSM) | Notas |
|---|---|---|
| Pico Duarte (desde La Ciénaga) | 21,4 · 23,1 km | La ruta clásica desde La Ciénaga de Manabao |
| Pico Duarte (por Valle de Bao) | 17,7 · 25,8 km | Variante desde La Guácara (lado de Jarabacoa) |
| Mata Grande → Pico Duarte → Manabao | 55,7 · 68,9 km | Travesía: sube por Loma del Oro y Valle de Bao, baja por la ruta clásica |
| Manabao → Valle del Tetero | 15,1 · 19,1 km | Ruta clásica hasta El Cruce y desvío al sur; la cumbre se ve desde el valle |

## Qué puede hacer

- **Terreno 3D realista** a partir de elevaciones reales, con color por altura y pendiente, hojarasca, ríos, árboles irregulares, arbustos, rocas y cielo con sol.
- **Sendero continuo** dibujado sobre el relieve (opción "Resaltar sendero").
- **Puntos de la ruta** (inicio, agua, descanso, acampada, cumbre…) con etiquetas y tiempos estimados entre ellos.
- **Perfil de elevación** interactivo, con subida/bajada total y tiempo estimado (regla de Naismith).
- **Recorrido guiado en primera persona** por la ruta completa: pausa para detenerte y mirar alrededor en 360° (con zoom), velocidad, barra de progreso, avisos al pasar
  por cada punto, y mirar alrededor arrastrando.
- **Puntos, cumbres y valles clicables**: toca o haz clic sobre una parada, una baliza de cumbre o un valle para ver
  qué es (nombre, tipo, altura, kilómetro de la ruta, nota y enlace a OpenStreetMap). Cada cumbre de referencia lleva su
  nombre y la ficha dice dónde queda respecto al Pico Duarte (por ejemplo, La Pelona: a 1,3 km al noroeste).
- **Ir a un punto en primera persona**: "Ir aquí" (o tocar una parada de la lista) te deja de pie en ese punto, en pausa, con la
  mirada libre y un poco hacia arriba. Si queda fuera del sendero (por ejemplo un valle lejano), te deja de pie en ese lugar de
  cara al camino y puedes caminar con `WASD`; ▶ te devuelve al sendero.
- **Senderista guía animado**: durante el recorrido camina por delante de ti por el sendero (y descansa cuando te detienes).
  El botón 🚶 de la barra del recorrido lo muestra u oculta. Nunca camina ni se queda sobre un río o arroyo: si el sendero va por el agua, se aparta a la orilla,
  y si el sendero cruza un cauce, lo salta hasta el punto seco más cercano.
- **Poca información en pantalla durante el recorrido**: la cámara encuadra al senderista en el tercio inferior (sin taparlo con los
  avisos); las referencias de cumbres y valles se pueden apagar con 🏔️ (apagadas por defecto en el móvil; con ellas encendidas salen
  como máximo 3, o 2 en el móvil, y nunca encima del senderista); en el móvil la barra es de una sola fila (⋯ muestra velocidad y
  progreso), el aviso de cada punto es pequeño y va abajo, y se quitan las etiquetas flotantes de las paradas.
- **Valles como claros reales** (Valle del Tetero, Valle de Bao, Valle de Lilís): en el terreno se ve un claro de pradera sin árboles, con
  etiqueta y marca en el minimapa. El tamaño del claro es aproximado: OSM no define los límites de un valle.
- **Tus propias rutas**: carga tus recorridos del Apple Watch (u otros GPX) y recórrelos en 3D, ver abajo.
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
| Ir a un punto (primera persona) | clic en el minimapa o "Ir aquí" | toca el minimapa o "Ir aquí" |
| Ver qué es un punto | clic sobre él | toque corto sobre él |
| Exportar | «Exportar perfil de la ruta (PNG)» en el panel de la ruta: infografía con perfil de altura, puntos, tabla de distancias y estadísticas | igual |
| Recorrido | ir a cualquier punto del terreno (estilo Street View): clic sobre el suelo (un aro marca el destino) · pausa (detenerte a mirar alrededor): `espacio` · girar detenido: flechas o arrastrar · acercar: rueda · salir: `Esc` | botones de la barra |

## Cargar tus propias rutas (Apple Watch y GPX)

En la barra lateral, sección **Mis rutas**, toca **Cargar mis rutas** (o arrastra el archivo a la página). Sirve:

- el **ZIP de Apple Salud**: iPhone → Salud → tu foto → *Exportar todos los datos de salud* → `export.zip`. Las rutas de tus
  entrenamientos están en `workout-routes/` (un GPX por entrenamiento). La app lee solo el índice del ZIP y extrae las rutas que
  marques, así que no importa que el ZIP pese cientos de MB;
- un **.gpx** suelto: Strava, Wikiloc, Komoot, HealthFit o RunGap exportan entrenamientos como GPX.

Qué hace con cada ruta:

- Dibuja el terreno de esa zona y tu recorrido encima, con el recorrido guiado en primera persona y el minimapa.
- Usa **la altura medida por tu reloj** para el perfil y el desnivel, y muestra tu registro: distancia, tiempo total y en movimiento,
  velocidad media.
- Detecta **paradas largas** (4 min o más) con las horas del registro y las marca como puntos de descanso, y marca el punto más alto.
- Busca los ríos cercanos en OpenStreetMap (si el servicio no responde, la ruta se carga sin ríos).

Con varios archivos (o un ZIP) aparece un **selector** que analiza cada ruta y muestra fecha, distancia, desnivel y velocidad media,
con un icono de actividad (🥾 a pie, 🏃 carrera, 🚴 bici). El botón **🥾 Senderismo probable** marca solo las caminatas de 3 km o más,
con 150 m o más de desnivel y a 6,5 km/h o menos. Con 112 rutas de Apple Watch el análisis tarda unos 15 s y puedes importar sin
esperar a que termine.

Privacidad: los archivos se procesan en tu navegador y **no se suben a ningún servidor**. Las rutas se guardan solo en el navegador
(IndexedDB, sin el límite de ~5 MB de `localStorage`; 30 caminatas ocupan menos de 1 MB) y se borran con el botón 🗑. Hay que
importarlas en cada navegador o dispositivo. El `.gitignore` excluye `*.gpx`, `export.zip` y `apple_health_export/` para no subir por accidente datos de ubicación a un repositorio público.

Rutas publicadas: las caminatas que el autor decidió hacer públicas están en `data/mine.json` (con sus ríos ya descargados) y las ve
cualquiera, en cualquier dispositivo, marcadas como «⌚ publicada». Lo que cargues tú sigue guardado solo en tu navegador. Para
publicar más rutas basta añadirlas a ese archivo (mismo formato que genera `buildRoute` en `src/gpx.js`).

Limitaciones: el nombre de archivo de Apple lleva la hora de *fin* del entrenamiento, así que la app titula cada ruta con la hora del
primer punto; el icono y el filtro de actividad son una estimación por velocidad; los archivos GPX sin hora no permiten calcular
tiempos ni paradas; y no se guarda el ZIP, solo las rutas que elijas.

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

## Distancias: qué significan los números

Cada ruta muestra un **rango** porque no hay una sola cifra confiable sin un GPS:

- **Trazado**: longitud del recorrido dibujado en OpenStreetMap (en planta; la ficha también da la longitud con relieve). Los trazados de OSM
  suelen cortar curvas, así que tienden a quedar cortos.
- **Etiquetas de OSM**: suma de las distancias que llevan en el nombre los tramos (por ejemplo "El Cruce – Valle del Tetero (8 Km)").
  Son datos de colaboradores, no están verificados, y en algunos tramos difieren mucho del trazado
  (Alto de la Cotorra → La Laguna: 1,6 km trazados contra 2,8 km etiquetados).

La distancia real probablemente cae entre ambas. El tiempo estimado (regla de Naismith) usa el trazado, por lo que puede
quedar corto. `scripts/build-routes.mjs` calcula las dos cifras al generar los datos.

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
src/markers.js            puntos de la ruta y balizas de cumbres
src/profile.js            perfil de elevación y tiempos
src/tour.js               recorrido guiado en primera persona, "ir a un punto"
src/hiker.js              senderista animado que guía por el sendero
src/minimap.js            minimapa
src/gpx.js                lectura de GPX (Apple Watch y otros), estadísticas y paradas
src/zip.js                lector de ZIP para el export de Apple Salud
src/myroutes.js           sección "Mis rutas": selector con datos, filtro de senderismo, cargar y borrar
src/idb.js                almacenamiento de Mis rutas en IndexedDB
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
