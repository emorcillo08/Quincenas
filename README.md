# Quincenas

App para llevar tus finanzas por quincena: lo que cobras, lo que pagas, desde qué banco sale cada pago y cuánto te queda en cada uno. Hecha por **mundi** (Edmundo Morcillo).

- Se publica en **Netlify** directo desde este repositorio: no hay que compilar nada.
- Cada persona entra con su cuenta (Google o correo y contraseña) y sus datos se guardan en **Firebase** (Firestore). Solo esa persona los puede ver.
- Se puede instalar como app: en Android desde el aviso «Instalar» del navegador; en iPhone con Compartir › Agregar a inicio.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | La app completa |
| `fb.js` | Conexión con Firebase y pantalla para entrar |
| `firebase-config.js` | Configuración de tu proyecto de Firebase (se copia de la consola de Firebase) |
| `vendor/firebase.js` | Librería oficial de Firebase 13.4.0, empaquetada en un solo archivo (licencia Apache 2.0) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Para instalarla como app y poder abrirla sin conexión |
| `netlify.toml` | Ajustes de publicación en Netlify |
| `firestore.rules` | Reglas de seguridad de la base de datos (se pegan en Firestore › Reglas) |

## Actualizar la app

Sube a GitHub los archivos que cambiaron (normalmente solo `index.html`). Netlify publica la versión nueva solo, en uno o dos minutos.
