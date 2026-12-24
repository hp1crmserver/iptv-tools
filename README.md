# IPTV-Tools v1.0

Editor, generador y optimizador web para listas M3U / M3U8 con backend ligero en Express para evitar bloqueos CORS al descargar listas remotas, verificar enlaces y medir velocidad real de streaming.

## Historial de versiones y evolución de la aplicación

- **v1.0 (23 de diciembre de 2026)**:
  - Consolidación oficial y renombrado a **IPTV-Tools v1.0**.
  - Renovación del backend Express con rotación inteligente de User-Agents de reproductores reales (`VLC`, Chrome, `Lavf`) y soporte para directivas `#EXTVLCOPT:http-user-agent` para evitar falsos positivos por bloqueos 403 o restricciones geográficas.
  - Sistema dual de verificación: comprobación avanzada mediante servidor Node.js (con protección SSRF robusta) y respaldo en navegador para despliegues estáticos en GitHub Pages.
  - Pestaña independiente para canales restringidos, botón de reverificación individual por enlace y flujos automatizados de CI/CD con GitHub Actions.

- **v0.8 (20 de diciembre de 2026)**:
  - Soporte completo para carga y mezcla de múltiples listas M3U de forma simultánea con fusión inteligente y prefijos automáticos por origen.
  - Incorporación del botón de limpieza general ("Limpiar todo") con confirmación de seguridad y persistencia de estado vacío.
  - Integración del reproductor de vista previa HLS flotante con decodificación adaptativa (`hls.js`), selector de resolución y controles de audio/pantalla completa.
  - Añadido de herramientas avanzadas de red: inspector de servidores/dominios, divisor de listas por bloques/grupos para Smart TVs y comprobador de velocidad real de streaming en Mbps (con métricas TTFB y tasa de descarga).

- **v0.5 (15 de diciembre de 2026)**:
  - Integración del analizador de EPG (XMLTV) para sincronización de programación, metadatos y mapeo automático por similitud de nombres.
  - Ampliación del motor de exportación a múltiples formatos compatibles con Smart TVs y dispositivos móviles (M3U Plus, M3U8, M3U Simple, JSON, XMLTV, CSV, XSPF para VLC, Enigma2 y TXT).
  - Incorporación de herramientas de normalización y limpieza: conversión masiva `HTTP → HTTPS`, eliminación de parámetros de URL innecesarios y extractor de códigos de país a `tvg-country`.

- **v0.1 / CanalGrid (10 de diciembre de 2026)**:
  - Lanzamiento del prototipo inicial de la herramienta (desarrollado originalmente como *CanalGrid*).
  - Arquitectura base en React 19, Vite y Tailwind CSS.
  - Primeras tablas interactivas de canales y grupos, buscador de duplicados básico y almacenamiento local (`localStorage`).

## Características principales

- **Editor de canales y grupos**: Tabla editable con búsqueda, filtros por grupo/estado/EPG, ordenamiento, reordenación manual, selección múltiple, edición detallada y botón de vista previa de vídeo HLS/directo.
- **Importación y mezcla múltiple**: Arrastra o selecciona varios archivos (`.m3u`, `.m3u8`, `.txt`, `.json`), importa múltiples URLs remotas o pega varios bloques en cola con omisión automática de duplicados y prefijo por origen.
- **Vista previa de canal**: Ventana flotante compacta con reproducción HLS (`hls.js`), selector de calidad adaptativa, resolución en vivo, silencio, pantalla completa y comprobación de enlace integrada.
- **Guía EPG (XMLTV)**: Importación local o remota, edición de `x-tvg-url` / `tvg-shift`, mapeo automático inteligente por similitud de nombre y vista previa de programación actual/siguiente.
- **Verificador y velocidad**: Comprobación real de enlaces caídos/geobloqueo/latencia y detección de variantes HLS, más prueba de velocidad real en Mbps (TTFB, tasa de descarga y bytes medidos).
- **Buscador de duplicados**: Detección por URL exacta, URL normalizada, nombre similar (umbral ajustable) o mismo `tvg-id`, con vista previa para comparar y resolución en un clic.
- **Herramientas prácticas**: Normalización de nombres, conversión `HTTP → HTTPS`, limpieza de parámetros de URL, extracción de países a `tvg-country`, plantilla de logotipos, carga en lote de URLs, inspector de servidores/dominios, divisor por bloques o grupos para Smart TVs y editor M3U directo.
- **Exportación multiformato**: M3U Plus, M3U8, M3U Simple, JSON, XMLTV, CSV, XSPF (VLC), Enigma2 y TXT con perfiles para Smart TVs y reproductores móviles.
- **Gestión segura**: Botón **Limpiar todo** con confirmación, historial para deshacer (`Ctrl+Z`), persistencia en `localStorage` y modo claro/oscuro.

## Requisitos

- Node.js `>= 20`
- npm `>= 9`

## Desarrollo local

```bash
npm install
npm run dev
```

La aplicación estará disponible en `http://localhost:3000`.

## Compilación y despliegue en producción

```bash
npm ci
npm run lint
npm run build
npm start
```

El comando `npm run build` compila el frontend React/Vite en `dist/` y empaqueta el servidor Express en `dist/server.js`. El comando `npm start` ejecuta `node dist/server.js` en modo producción escuchando en `0.0.0.0:$PORT` (por defecto `3000`).

### Despliegue con Docker

```bash
docker build -t iptv-tools .
docker run -p 3000:3000 iptv-tools
```

### Despliegue en plataformas desde GitHub (Render, Railway, Fly.io, Cloud Run)

- **Build command**: `npm run build`
- **Start command**: `npm start`
- **Puerto**: usa automáticamente la variable `PORT` (por defecto `3000`).

> **Nota sobre GitHub Pages**: GitHub Pages solo sirve archivos estáticos y no ejecuta el servidor Node/Express (`dist/server.js`), por lo que las rutas `/api/fetch-playlist`, `/api/check-link` y `/api/speed-test` requieren un servicio compatible con Node.js o Docker como los indicados arriba.

## Variables de entorno

Copia `.env.example` a `.env` si necesitas personalizar variables:

- `PORT` (opcional): puerto HTTP del servidor (por defecto `3000`).

## Seguridad

- Las rutas `/api/fetch-playlist`, `/api/check-link` y `/api/speed-test` validan cada URL y redirección permitiendo únicamente `http:` / `https:` y bloqueando redes privadas, locales o de metadatos.
- Cabeceras de seguridad básicas (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`) habilitadas en todas las respuestas.
- El reproductor de vista previa y las vistas de texto/XMLTV filtran esquemas no seguros (`javascript:`, `data:`).
