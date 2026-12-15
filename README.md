# Personal Places

Tu mapa personal de lugares: visitados, por visitar, favoritos y recomendaciones, sobre un mapa 3D oscuro y minimalista.

App web estática (HTML + CSS + JavaScript con módulos ES, sin paso de compilación) publicada con GitHub Pages. Funciona como PWA y guarda todo en el navegador.

## Qué incluye

- **Dashboard (Overview):** saludo, resumen (total, visitados, pendientes, favoritos, categoría más usada), mapa interactivo, actividad reciente y destacados.
- **Modo exploración (Mi mapa):** mapa a pantalla completa con búsqueda, filtros, lista lateral, tarjeta del pin, panel de detalles y controles de cámara.
- **Mapa 3D:** edificios extruidos, relieve del terreno, inclinación automática al acercarse, rotación, vista de globo y capa satelital.
- **Lugares:** nombre, coordenadas, dirección, categoría, estado, favorito, calificación, descripción, notas, etiquetas, foto, horario, precio y enlace.
- **Búsqueda:** en tus lugares (nombre, dirección, ciudad, categoría, etiquetas, notas) y de direcciones del mundo.
- **Ubicación actual:** bajo demanda, una sola vez, sin guardarse.
- **Datos:** exportar e importar JSON (compatible con copias de la versión anterior), deshacer al eliminar.

## Arquitectura

```
index.html        Estructura: barra lateral, vistas, mapa, exploración, editor
style.css         Sistema visual (tokens, componentes, responsive)
sw.js             Service worker (app offline, caché de teselas)
js/
  app.js          Arranque, rutas (#/overview, #/map, …), vistas del dashboard
  explore.js      Modo exploración: búsqueda, filtros, lista, tarjeta, detalles, colocar pin
  editor.js       Formulario de crear/editar lugar
  mapview.js      Instancia única de MapLibre: pines, clústeres, cámara, ubicación
  mapstyle.js     Estilo cartográfico propio (oscuro, 3D, satélite)
  model.js        Categorías, estados, migración de registros, filtros
  state.js        Estado y acciones (guardar, eliminar, favorito, estado)
  store.js        IndexedDB y preferencias
  geo.js          Geocodificación y geolocalización
  config.js       Proveedores y claves públicas opcionales
  icons.js        Iconos (subconjunto de Lucide, ISC)
```

### Datos y migración

Los lugares se guardan en IndexedDB (`misLugares`), la misma base que usaba la versión anterior. Al abrir la app por primera vez después de actualizar, la base pasa de la versión 1 a la 2:

- Cada lugar conserva todos sus campos originales (incluido `type`).
- Se añaden `category`, `status`, `favorite`, `description`, `address`, `city`, `thumb`, `updatedAt`.
- Los tipos de comida antiguos pasan a categorías: tacos, desayunos, hamburguesa, tortas y mariscos → Restaurantes (el tipo original se sigue mostrando como subtítulo); postres → Postres; bebidas → Cafeterías.
- Estado inicial: "Visitado" si tenía calificación y "Recomendado" si no la tenía. La etiqueta `favorito` marca el lugar como favorito.
- Se crea el almacén `activity` para el historial.

Las preferencias (vista 3D, capa base, barra contraída…) se guardan en `localStorage`. La ubicación del usuario nunca se guarda.

## Configuración de mapas

No hace falta ninguna clave para que todo funcione:

| Uso | Proveedor | Clave |
| --- | --- | --- |
| Motor de mapas | [MapLibre GL JS](https://maplibre.org) 5.24 | — |
| Calles, edificios 3D, etiquetas | [OpenFreeMap](https://openfreemap.org) (OpenStreetMap) | — |
| Relieve | AWS Terrain Tiles (Terrarium) | — |
| Satélite | Esri World Imagery | — |
| Búsqueda de direcciones | [Photon](https://photon.komoot.io) (OpenStreetMap) | — |

Todo se configura en `js/config.js`. Como la app es estática, **cualquier valor de ese archivo es público**: no pongas claves secretas ahí.

### Satélite con MapTiler (opcional)

Para usar imágenes satelitales de MapTiler en lugar de Esri:

1. Crea una cuenta en maptiler.com y copia tu clave.
2. En el panel de MapTiler, restringe la clave a tu dominio (`el-mas-duro.github.io`).
3. Pégala en `js/config.js` → `maptilerKey`.

### ¿Por qué MapLibre y no Mapbox?

La app ya usaba MapLibre. Mapbox GL JS v3 (Standard Style) exige un token y una licencia propietaria con facturación por carga de mapa. MapLibre 5 ofrece edificios 3D, relieve, cielo, globo y controles de cámara sin claves ni costos, y no obliga a reescribir la integración.

## Desarrollo local

```bash
python3 -m http.server 8080
# abre http://localhost:8080
```

Atajos: `/` busca en el mapa, `⌘K` / `Ctrl+K` abre la búsqueda, `N` crea un lugar, `Esc` cierra paneles.
