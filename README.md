# Nulat — GnulaHD para Nuvio

Proveedor para películas y series de `https://ww3.gnulahd.nu/`. Recibe un ID de TMDB, busca el título en GnulaHD, identifica el episodio cuando corresponde y trata de obtener enlaces HLS del reproductor. Solo devuelve URLs reproducibles, no páginas de inserción. Actualmente reconoce HLS directo y los hosts SaveFiles, Voe, Vidara y Byse (sujetos a disponibilidad y bloqueos); para SaveFiles también utiliza el resolvedor presente en la ficha cuando está disponible; los demás servidores se omiten. La calidad se omite cuando no puede determinarse; la presentación exacta depende de la versión de Nuvio. Las tarjetas incluyen título, episodio, servidor e idioma cuando están disponibles.

**Estado:** implementación preliminar basada en la estructura disponible y referencias públicas. Las pruebas incluidas usan respuestas simuladas; se verificó la búsqueda y la API del reproductor con peticiones reales; no se ha verificado la reproducción dentro de Nuvio. Algunos servidores pueden rechazar peticiones según la red o haber retirado un vídeo. El sitio, sus servidores y la API de TMDB pueden cambiar o dejar de estar disponibles. El acceso a TMDB utiliza la clave pública empleada por proveedores de la plantilla de Nuvio.

## Instalar y publicar

Nuvio necesita una URL pública HTTPS del archivo `manifest.json`; no basta con descargar el repositorio. Publica el repositorio en un servidor estático o en una rama pública de GitHub y agrega la URL HTTPS directa al manifiesto en Nuvio. Conserva `providers/gnulahd.js` en la ruta relativa indicada por el manifiesto. En GitHub usa el manifiesto de la rama publicada; actualiza el repositorio en Nuvio después de cada versión.

## Desarrollo y pruebas

```sh
npm ci
npm run build
npm test
npm start
```

La fuente está en `src/gnulahd/` y `npm run build` genera `providers/gnulahd.js`, con el formato CommonJS y el destino ES2016 recomendados en la documentación para Hermes. No modifiques el archivo generado directamente. `npm start` expone el manifiesto y el proveedor en el puerto 3000 para el Plugin Tester; desde otro dispositivo usa la dirección accesible del equipo que ejecuta el servidor, no `localhost` del dispositivo. Prueba también en el Plugin Tester de Nuvio: los tests de Node no garantizan compatibilidad con Hermes ni reproducción real.

Para depurar cambios del sitio, son útiles los HTML originales de una búsqueda, una ficha de película, una ficha de serie y uno de sus episodios (incluidos sus scripts). No incluyas cookies, credenciales ni datos personales.

## Port de CloudStream

El extractor Vidara directo y la lógica de extracción de SaveFiles se han adaptado de [Cloudy-Latino](https://github.com/Menorah/Cloudy-Latino/tree/main/GnulaHD), de Menorah. Byse y Voe aún pueden diferir de la extensión original. La versión de Vidara probada puede depender de que el servidor acepte solicitudes desde la red del usuario.

Byse incluye una ruta experimental de autenticación con P-256, sesión y desafíos de cómputo, además de la ruta rápida. La autenticación requiere `crypto.getRandomValues` y soporte de BigInt en el entorno del complemento: si no hay aleatoriedad criptográfica disponible, se omite esa ruta y se conserva el resto de servidores. Nuvio Mobile 1.1.0-beta.5 incluye un puente de aleatoriedad criptográfica; otras versiones pueden diferir. Los desafíos tienen límites de tiempo y trabajo. Es necesario comprobar la compatibilidad real en Nuvio; las pruebas simuladas no garantizan que el servidor acepte la sesión o que el dispositivo pueda reproducir el enlace.

Las peticiones y la resolución de cada servidor tienen límites de espera para que un host lento no bloquee indefinidamente a los demás. Esto no garantiza que los servidores acepten solicitudes desde todas las redes ni que Nuvio reproduzca el contenido.

## Carga de fuentes

Desde 1.7.1 todos los servidores se consultan en el scraper GnulaHD para evitar depender de la instalación de un segundo scraper. Las consultas de servidores se hacen en paralelo y las fuentes iguales se resuelven una sola vez por búsqueda sin perder las etiquetas de idioma. Nuvio recibe la lista completa al terminar el scraper; la API documentada no permite emitir enlaces individuales progresivamente.
