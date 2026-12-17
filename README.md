# Ugly Sweater Day · Concurso

Aplicación web full-stack (React + Vite + Express + Firebase Firestore) para gestionar inscripciones, votaciones y recuento en directo del concurso **Ugly Sweater Day**.

## 1. Subir a GitHub

Usa la opción **GitHub** en Google AI Studio para conectar tu cuenta y crear/sincronizar el repositorio.

## 2. Desplegar desde GitHub (acceso para todo el mundo)

Como la aplicación incluye un servidor Node (`server.ts`) para validar la contraseña de administrador y controlar la pantalla única de recuento, necesita un servicio que ejecute Node.js (GitHub Pages solo sirve archivos estáticos).

### Opción A · Render (muy sencillo desde GitHub)
1. Crea una cuenta en [render.com](https://render.com) y pulsa **New → Web Service**.
2. Conecta tu repositorio de GitHub.
3. Configura los comandos:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
4. En **Environment Variables**, añade:
   - `NODE_ENV` = `production`
   - `ADMIN_PASSWORD` = *(tu contraseña secreta para `/admin` y `/recuento`)*
5. Pulsa **Deploy Web Service**.

### Opción B · Google Cloud Run (conectado a GitHub)
1. En Google Cloud Console abre **Cloud Run → Create Service**.
2. Elige **Continuously deploy from a repository (Cloud Build)** y selecciona tu repositorio de GitHub.
3. En **Variables & Secrets**, añade `NODE_ENV=production` y `ADMIN_PASSWORD`.
4. Permite tráfico no autenticado (**Allow public access**) para que el público entre sin cuenta.

## 3. Autorizar el dominio en Firebase (para entrar a `/admin`)

Una vez tengas la URL pública (por ejemplo `https://tu-app.onrender.com` o `https://tu-app.run.app`):

1. Abre [Firebase Console](https://console.firebase.google.com/) y entra en tu proyecto.
2. Ve a **Authentication → Settings → Authorized domains**.
3. Pulsa **Add domain** y pega el dominio de tu app publicada (sin `https://`).

Con esto, cualquier persona podrá entrar a `/`, `/inscripcion` y `/votar` sin cuenta, y tú podrás gestionar el concurso desde `/admin` y proyectar `/recuento`.
