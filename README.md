# Quincenas

App para llevar las finanzas por quincena: lo que cobras, lo que pagas, desde qué cuenta sale cada pago y cuánto te queda en cada una. Incluye cuentas y tarjetas de crédito, metas (planes, compras y viajes), fechas límite con avisos, descuentos directos, historial y respaldo.

Cada persona entra con su propia cuenta (Google, o correo y contraseña) y solo ve sus datos.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | La app completa (la misma que se desarrolla y prueba en Claude) |
| `fb.js` | Conecta la app con Firebase: pantalla para entrar, datos en Firestore con copia sin conexión, descargas e instalación como app |
| `firebase-config.js` | Configuración pública del proyecto de Firebase |
| `vendor/firebase.js` | Firebase JS SDK 13.4.0 en un solo archivo (licencia Apache 2.0) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Instalarla como app, abrirla sin conexión y abrir la app al tocar un aviso |
| `firestore.rules` | Reglas de seguridad de la base de datos |
| `netlify.toml` | Publicación en Netlify, sin compilar |

## Datos

Cada persona guarda sus datos en Firestore, en `users/<su id>/data/`: un documento `config` y uno por quincena (`q-AAAA-MM-1` o `q-AAAA-MM-2`). Las reglas de `firestore.rules` solo dejan leer y escribir esos documentos a su dueño.

## Actualizar

Los cambios se hacen y se prueban primero en la app de Claude. Luego se sube el `index.html` nuevo (normalmente es el único archivo que cambia) y Netlify publica solo. No reemplaces `firebase-config.js`.
