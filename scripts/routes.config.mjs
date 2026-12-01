// Definición de las rutas del catálogo.
//  bbox:    [sur, oeste, norte, este] para descargar tramos y puntos de OSM.
//  pickWay: qué tramos de OSM forman la ruta.
//  pois:    puntos en orden de recorrido: [idNodoOSM, tipo, nota] u objeto {name,type,note,lat,lon,ele}.
//           El primero es el inicio (se usa para ordenar el recorrido). El tipo lo asignamos nosotros.
// Tipos: start | control | rest | water | junction | camp | summit

const NAMES_1 = /Ci[eé]naga - Los Tablones|Los Tablones - Alto de la Cotorra|Alto de la Cotorra - La Laguna|La Laguna - El Cruce|El Cruce - Ag[uü]ita|Ag[uü]ita Fr[ií]a - La Compartici|Compartici[oó]n - Valle de Lil|Valle de Lil[ií]s - Pico Duarte/i;
const WAYS_2 = new Set([608715915, 449560293, 339623692, 339633038]); // Guácara–Valle de Bao, Valle de Bao–Valle de Lilís, conector sin nombre, Valle de Lilís–Pico Duarte

// Ruta 3: Mata Grande–Loma del Oro, Loma del Oro–Guácara, Guácara–Valle de Bao, Valle de Bao–Valle de Lilís y conector sin nombre
const WAYS_3_UP = new Set([536924247, 608715917, 608715915, 449560293, 339623692]);
const SUMMIT_SPUR = 339633038; // Valle de Lilís – Pico Duarte

// Ruta 4: la ruta clásica hasta El Cruce y el desvío "El Cruce - Valle del Tetero"
const NAMES_4 = /Ci[eé]naga - Los Tablones|Los Tablones - Alto de la Cotorra|Alto de la Cotorra - La Laguna|La Laguna - El Cruce/i;
const TETERO_WAY = 48537594;

// Cumbres de referencia (nodos de OSM): Pico Yaque, Loma La Pelona, Loma La Rucilla, Pico del Barraco
const YAQUE = 6253476521, PELONA = 2644578558, RUCILLA = 2674093794, BARRACO = 6975207550, PICO_DUARTE = 2564237582;

// Valles (zonas con nombre). El radio es una aproximación visual, no un límite oficial.
const LILIS = [3468418046, { radiusKm: 0.5 }]; // Valle de Lilís (nodo de OSM)
// Sin nodo en OSM: centrados en el empalme de los tramos de OSM que llevan su nombre.
const BAO = { name: 'Valle de Bao', lat: 19.0705, lon: -71.0343, radiusKm: 1.0, note: 'Zona aproximada, centrada en el empalme de tramos de OSM' };
const TETERO = { name: 'Valle del Tetero', lat: 18.9869891, lon: -70.9299751, radiusKm: 1.0, note: 'Zona aproximada, centrada en el extremo del tramo de OSM' };

export const ROUTES = [
  {
    id: 'pico-duarte-la-cienaga',
    name: 'Pico Duarte (desde La Ciénaga)',
    difficulty: 'mountain_hiking',
    description: 'La ruta clásica y más corta al techo del Caribe, saliendo de La Ciénaga de Manabao.',
    bbox: [18.95, -71.12, 19.12, -70.80],
    landmarks: [YAQUE, PELONA, RUCILLA],
    valleys: [LILIS],
    pickWay: (w) => NAMES_1.test(w.tags.name ?? ''),
    pois: [
      [2529526126, 'start', 'Inicio del sendero'],
      [3468259705, 'control', 'Puesto de control'],
      [3468376086, 'rest', 'Parada de descanso'],
      [3468376088, 'water', 'Agua cercana (manantial)'],
      [3468376087, 'junction', 'Cruce de caminos'],
      [3468376085, 'water', 'Agua (nacimiento del Río Yaque del Sur)'],
      [3468411301, 'camp', 'Refugio'],
      [3468418046, 'camp', 'Zona de acampada'],
      [2564237582, 'summit', 'Cumbre más alta del Caribe'],
    ],
  },
  {
    id: 'pico-duarte-valle-de-bao',
    name: 'Pico Duarte (por Valle de Bao)',
    difficulty: 'mountain_hiking',
    description: 'Variante larga desde La Guácara (lado de Jarabacoa), por Valle de Bao hasta Valle de Lilís y la cumbre.',
    bbox: [19.0, -71.12, 19.16, -70.97],
    reuse: ['pico-duarte-la-cienaga'], // puntos ya descargados (cumbres de referencia)
    landmarks: [PELONA, RUCILLA, BARRACO],
    valleys: [BAO, LILIS],
    pickWay: (w) => WAYS_2.has(w.id),
    pois: [
      [4465095352, 'start', 'Inicio del sendero'],
      // Sin nodo en OSM: se ubica en el empalme de los tramos "Guacara - Valle de Bao" y "Valle de Bao - Valle de Lilís".
      { name: 'Valle de Bao', type: 'rest', note: 'Paraje; posición derivada del empalme de tramos de OSM', lat: 19.0705, lon: -71.0343 },
      [3468418046, 'camp', 'Zona de acampada'],
      [2564237582, 'summit', 'Cumbre más alta del Caribe'],
    ],
  },
  {
    id: 'mata-grande-pico-duarte-manabao',
    name: 'Mata Grande → Pico Duarte → Manabao',
    difficulty: 'mountain_hiking',
    description: 'Travesía: sube desde Mata Grande por Loma del Oro, La Guácara y Valle de Bao hasta Valle de Lilís y la cumbre, y baja por la ruta clásica hasta La Ciénaga de Manabao.',
    bbox: [19.10, -71.08, 19.24, -70.95],
    reuse: ['pico-duarte-la-cienaga', 'pico-duarte-valle-de-bao'], // tramos y puntos ya descargados
    landmarks: [YAQUE, PELONA, RUCILLA, BARRACO],
    valleys: [BAO, LILIS],
    pickWay: (w) => WAYS_3_UP.has(w.id) || NAMES_1.test(w.tags.name ?? ''),
    // El recorrido pasa dos veces por Valle de Lilís: sube desde el norte, hace el ramal a la cumbre (ida y vuelta) y baja a Manabao.
    legs: [
      { pick: (w) => WAYS_3_UP.has(w.id), from: [-70.9999, 19.2021] },                                   // 0: Mata Grande → Valle de Lilís
      { pick: (w) => w.id === SUMMIT_SPUR, from: [-70.9940, 19.0296] },                                   // 1: Valle de Lilís → cumbre
      { pick: (w) => w.id === SUMMIT_SPUR, from: [-70.9980, 19.0230] },                                   // 2: cumbre → Valle de Lilís
      { pick: (w) => NAMES_1.test(w.tags.name ?? '') && w.id !== SUMMIT_SPUR, from: [-70.9940, 19.0296] }, // 3: Valle de Lilís → La Ciénaga
    ],
    pois: [
      [5766509855, 'start', 'Inicio del sendero (zona de camping)', { name: 'Mata Grande', leg: 0 }],
      // Sin nodo en OSM: posición derivada del empalme de los tramos "Mata Grande - Loma del Oro" y "Loma del Oro - Guacara".
      { name: 'Loma del Oro', type: 'rest', note: 'Paraje; posición derivada del empalme de tramos de OSM', lat: 19.1740, lon: -71.0011, leg: 0 },
      [4465095352, 'rest', 'Paraje', { leg: 0 }],
      { name: 'Valle de Bao', type: 'rest', note: 'Paraje; posición derivada del empalme de tramos de OSM', lat: 19.0705, lon: -71.0343, leg: 0 },
      [3468418046, 'camp', 'Zona de acampada', { leg: 0 }],
      [2564237582, 'summit', 'Cumbre más alta del Caribe', { leg: 1 }],
      [3468411301, 'camp', 'Refugio', { leg: 3 }],
      [3468376085, 'water', 'Agua (nacimiento del Río Yaque del Sur)', { leg: 3 }],
      [3468376087, 'junction', 'Cruce de caminos', { leg: 3 }],
      [3468376088, 'water', 'Agua cercana (manantial)', { leg: 3 }],
      [3468376086, 'rest', 'Parada de descanso', { leg: 3 }],
      [3468259705, 'control', 'Puesto de control', { leg: 3 }],
      [2529526126, 'end', 'Fin del sendero', { leg: 3 }],
    ],
  },
  {
    id: 'manabao-valle-del-tetero',
    name: 'Manabao → Valle del Tetero',
    difficulty: 'mountain_hiking',
    description: 'Sale de La Ciénaga de Manabao por la ruta clásica hasta El Cruce y toma el desvío hacia el sur, a Valle del Tetero.',
    bbox: [18.95, -71.12, 19.12, -70.80],
    reuse: ['pico-duarte-la-cienaga'], // tramos, puntos y ríos ya descargados
    waterFromReuseOnly: true,
    // El Pico Duarte queda a ~12 km al noroeste: se amplía el terreno para incluirlo y verlo desde el valle.
    landmarks: [[PICO_DUARTE, { inMap: true }], PELONA, RUCILLA, YAQUE],
    valleys: [TETERO, LILIS],
    pickWay: (w) => NAMES_4.test(w.tags.name ?? '') || w.id === TETERO_WAY,
    pois: [
      [2529526126, 'start', 'Inicio del sendero'],
      [3468259705, 'control', 'Puesto de control'],
      [3468376086, 'rest', 'Parada de descanso'],
      [3468376088, 'water', 'Agua cercana (manantial)'],
      [3468376087, 'junction', 'Cruce de caminos (desvío a Valle del Tetero)'],
      // Sin nodo en OSM: posición derivada del extremo sur del tramo "El Cruce - Valle del Tetero".
      { name: 'Valle del Tetero', type: 'end', note: 'Paraje; posición derivada del extremo del tramo de OSM', lat: 18.9869891, lon: -70.9299751 },
    ],
  },
];
