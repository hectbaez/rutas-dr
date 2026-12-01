# Licencia de los datos (`data/`)

Los archivos de esta carpeta **no están bajo la licencia MIT del código**. Se rigen por la
**Open Database License (ODbL) 1.0**: <https://opendatacommons.org/licenses/odbl/1-0/>

## Qué contienen

- `routes.json`: las rutas del catálogo (trazados, puntos de la ruta, cumbres de referencia y ríos), generadas por
  `scripts/build-routes.mjs`.
- `cache/`: copia de lo descargado de OpenStreetMap (tramos de sendero, puntos de interés y ríos) para poder regenerar
  `routes.json` sin volver a consultar Overpass.

## De dónde vienen

Los trazados, los puntos y los ríos provienen de **OpenStreetMap**, © colaboradores de OpenStreetMap,
disponibles bajo la ODbL: <https://www.openstreetmap.org/copyright>.

`routes.json` es una **base de datos derivada** de OpenStreetMap. Lo que añade este proyecto (selección y orden de los
tramos de cada ruta, tipo asignado a cada punto —descanso, acampada, control…—, posiciones derivadas de empalmes de tramos
y distancias a lo largo del recorrido) forma parte de esa base derivada y queda bajo la misma licencia.

## Qué tienes que hacer si los usas

- **Atribución:** indica "© colaboradores de OpenStreetMap" y que los datos están bajo la ODbL.
- **Compartir igual:** si publicas una base de datos derivada o modificada a partir de estos datos, debes ofrecerla bajo la
  ODbL. Esto no obliga a licenciar bajo la ODbL tu propio código ni las imágenes o mapas que produzcas con ellos
  ("trabajos producidos"), pero estos deben mostrar la atribución anterior.
- **Mantener abierto:** no apliques medidas técnicas que impidan a otros ejercer los derechos que da la ODbL.

## Elevación

El relieve **no** está en este repositorio: la aplicación lo descarga al elegir una ruta desde los Terrain Tiles de AWS
(<https://registry.opendata.aws/terrain-tiles/>), que combinan varias fuentes (entre ellas SRTM) con sus propios avisos
de atribución. Consúltalos si redistribuyes esos datos.

> Esto es orientación general, no asesoría legal. Ante cualquier duda sobre un uso concreto, lee el texto de la ODbL.
