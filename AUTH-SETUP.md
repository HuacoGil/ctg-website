# Cuenta CTG, perfil y acceso con Google

La web usa Google OAuth. No recibe ni guarda contraseñas de Google: el proveedor autentica al usuario y CTG guarda el identificador de Google, el correo disponible y el perfil de Minecraft.

## Desarrollo local

1. Copia `.env.example` como `.env` y genera un `SESSION_SECRET` aleatorio de al menos 32 caracteres.
2. Crea un cliente OAuth de Google y registra `http://localhost:4173/auth/google/callback` como URI de redirección.
3. Añade el client ID y el client secret a `.env`.
4. Añade el correo Google verificado del administrador a `ADMIN_EMAILS`.
5. Ejecuta `npm start` y abre `http://localhost:4173`.

No subas `.env`, secretos OAuth ni `data/` al repositorio. El nombre de Minecraft que se captura en la web aún requiere verificación dentro del servidor antes de habilitar publicaciones del foro.

## Fotos de perfil

Al iniciar sesión, el usuario puede subir o quitar su foto desde **Mi cuenta**. El navegador ajusta las imágenes a un máximo de 512 px y las convierte a WebP antes de enviarlas. Se guarda como dato del perfil; la imagen original no se sube. Se admiten originales JPG, PNG o WebP de hasta 12 MB y el resultado optimizado queda limitado a 145 KiB.

En Cloudflare D1, aplica una sola vez `migrations/0002_profile_avatar.sql` a la base `ctg-accounts` (o ejecuta `npx wrangler d1 migrations apply ctg-accounts --remote`). Hasta aplicar esa migración, el acceso a las cuentas funciona, pero las fotos mostrarán un aviso de configuración pendiente.

## Cloudflare Workers + D1

El Worker usa `worker.mjs`, los archivos del sitio están en `public/` y las cuentas se guardan en D1.

1. En Google OAuth, registra como URI de redirección `https://<worker>.<subdominio>.workers.dev/auth/google/callback`.
2. En **Worker → Settings → Variables and Secrets**, configura `SESSION_SECRET`, `ADMIN_EMAILS`, `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`. Guarda los secretos únicamente en Cloudflare.
3. Despliega el Worker desde GitHub y aplica la migración D1 de fotos indicada arriba.

La primera autenticación crea la cuenta y las siguientes inician sesión. La contraseña se administra en Google; CTG no la recibe ni la almacena.
