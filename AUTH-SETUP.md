# Cuenta CTG y proveedores de acceso

La web usa OAuth con Google, Microsoft y Discord. No recibe ni guarda contraseñas de esos servicios: cada proveedor autentica al usuario y CTG conserva el identificador del proveedor, el correo disponible y el perfil de Minecraft.

## Configuración

1. Copia `.env.example` como `.env` y genera un `SESSION_SECRET` aleatorio de al menos 32 caracteres.
2. Registra una aplicación OAuth en cada proveedor que quieras habilitar. Para desarrollo, usa las URL de callback de `localhost` indicadas en `.env.example`.
3. Pega los client ID y client secret correspondientes en `.env`.
4. Añade el correo verificado del administrador a `ADMIN_EMAILS`.
5. Ejecuta `npm start` y abre `http://localhost:4173`.
6. Al publicar, reemplaza `PUBLIC_BASE_URL` por el dominio HTTPS y registra la URL de callback con ese dominio en cada proveedor.

Para desarrollo local, copia `.env.example` como `.env`. No subas `.env`, secretos OAuth ni `data/` al repositorio.

El nombre de Minecraft que se captura en la web aún no demuestra que la cuenta del juego pertenezca a esa persona. Antes de permitir publicar en el foro con una cuenta vinculada, falta conectar una verificación desde el servidor de Minecraft.

## Alojamiento gratuito en Cloudflare Workers + D1

El Worker de producción usa `worker.mjs`, los archivos del sitio están en `public/` y los perfiles se guardan en D1. El plan gratuito sirve para comenzar; al alcanzar sus límites, las solicitudes o consultas dejan de ejecutarse hasta el siguiente período o hasta que se cambie de plan.

1. Crea una cuenta gratuita de Cloudflare.
2. Crea una base D1 llamada `ctg-accounts`. Por terminal: `npx wrangler d1 create ctg-accounts`; copia el `database_id` resultante en `wrangler.toml` y ejecuta `npx wrangler d1 migrations apply ctg-accounts --remote`.
3. Conecta el repositorio `HuacoGil/ctg-website` en **Workers & Pages → Create application → GitHub** y despliega el Worker. Cloudflare le asignará una URL HTTPS en `workers.dev`; no hace falta comprar un dominio para empezar.
4. Con esa URL, registra estas rutas de retorno en los proveedores:
   - `https://<worker>.<subdominio>.workers.dev/auth/google/callback`
   - `https://<worker>.<subdominio>.workers.dev/auth/microsoft/callback`
   - `https://<worker>.<subdominio>.workers.dev/auth/discord/callback`
5. En **Worker → Settings → Variables and Secrets**, agrega `SESSION_SECRET`, `ADMIN_EMAILS` y las variables de cada proveedor (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`). Guarda los secretos en Cloudflare, nunca en GitHub ni en el chat.
6. Registra el correo OAuth del administrador en `ADMIN_EMAILS` y vuelve a desplegar.

La primera autenticación OAuth crea la cuenta y las siguientes inician sesión. La contraseña se gestiona en el proveedor elegido; CTG no la recibe ni la almacena. El cambio de contraseña no tiene una pantalla propia en esta web.
