# Cuenta CTG y proveedores de acceso

La web usa OAuth con Google, Microsoft y Discord. No recibe ni guarda contraseñas de esos servicios: cada proveedor autentica al usuario y CTG conserva el identificador del proveedor, el correo disponible y el perfil de Minecraft.

## Configuración

1. Copia `.env.example` como `.env` y genera un `SESSION_SECRET` aleatorio de al menos 32 caracteres.
2. Registra una aplicación OAuth en cada proveedor que quieras habilitar. Para desarrollo, usa las URL de callback de `localhost` indicadas en `.env.example`.
3. Pega los client ID y client secret correspondientes en `.env`.
4. Añade el correo verificado del administrador a `ADMIN_EMAILS`.
5. Ejecuta `npm start` y abre `http://localhost:4173`.
6. Al publicar, reemplaza `PUBLIC_BASE_URL` por el dominio HTTPS y registra la URL de callback con ese dominio en cada proveedor.

Las cuentas se guardan en `data/accounts.json`, con acceso local restringido. No subas `.env`, secretos OAuth ni `data/` al repositorio.

El nombre de Minecraft que se captura en la web aún no demuestra que la cuenta del juego pertenezca a esa persona. Antes de permitir publicar en el foro con una cuenta vinculada, falta conectar una verificación desde el servidor de Minecraft.
