# Reto Fitness 🏁

Retos de fitness entre amigos: calorías, km corriendo, km en bici o **esfuerzo** (TRIMP con ritmo cardíaco).
Un solo código que corre como **app nativa de Android** (lee Garmin vía Health Connect) y como **web app instalable en iPhone** (los datos llegan con un Atajo de la app Salud). Todo gratis.

> **EN — quick summary:** Expo/React Native app. Android build reads Health Connect and is distributed as an APK from GitHub Releases. The web build (GitHub Pages) is installed on iPhone as a home-screen app; iPhone data arrives through an iOS Shortcut that posts Apple Health workouts to Supabase. Backend = one SQL file on Supabase's free tier. Setup = steps 1–4 below.

```
 Android + Garmin ──► Health Connect ──► APK ─────────┐
 iPhone + Garmin ───► Apple Salud ──► Atajo ──────────┼──► Supabase (gratis) ◄── Web app (iPhone) / APK: ranking y dashboard
 iPhone + Apple Watch ► Apple Salud ──► Atajo ────────┘
```

---

## 1. Backend en Supabase (5 min)

1. Crea cuenta y proyecto gratis en [supabase.com](https://supabase.com) (región: la más cercana, p. ej. `us-east`).
2. **SQL Editor → New query**, pega todo `supabase/schema.sql` y dale **Run**. Luego, en otras queries, `supabase/v2.sql` y `supabase/v3.sql` → **Run** (en ese orden). Deben terminar sin errores (se pueden repetir).
3. **Project Settings → API Keys**: copia la **URL del proyecto** (`https://xxxx.supabase.co`) y la **Publishable key** (`sb_publishable_…`).
   Si tu proyecto solo muestra la `anon` key antigua, también sirve.

> El plan gratis pausa proyectos sin actividad por 7 días. Con sincronizaciones diarias no pasa; si pasa, se reactiva con un clic.

## 2. GitHub: compila el APK y publica la web app (10 min)

> ¿Prefieres compilar el APK tú mismo en Android Studio? Ver **`ANDROID_STUDIO.md`**. GitHub sigue siendo la forma gratis de publicar la web app para iPhone.

1. Crea un repo **público** (GitHub Pages es gratis en repos públicos), p. ej. `reto-fitness`, y sube esta carpeta (sin `node_modules`).
2. **Settings → Secrets and variables → Actions → pestaña Variables → New repository variable**:
   - `SUPABASE_URL` = la URL del paso 1
   - `SUPABASE_ANON_KEY` = la publishable key del paso 1
   (No es secreta: la app la necesita para hablar con Supabase. Lo privado son los códigos personales, que no están en el repo.)
3. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. **Actions → Build → Run workflow** (o cualquier push a `main`). Tarda ~10 min.
5. Resultado:
   - Web app: `https://<tu-usuario>.github.io/reto-fitness/`
   - APK: `https://github.com/<tu-usuario>/reto-fitness/releases/download/apk-latest/RetoFitness.apk`

## 3. Android

1. Abre el enlace del APK en el cel → descargar → abrir. Si pregunta, permite «instalar apps de esta fuente».
2. En **Garmin Connect → Configuración → Health Connect**, activa compartir actividades, ritmo cardíaco, distancia y calorías.
3. Abre Reto Fitness, crea tu perfil y toca **Sincronizar**: pedirá permisos de Health Connect (permite todos).
4. Se sincroniza solo cada vez que abres la app (si pasaron 15 min).

## 4. iPhone

1. Abre la URL de la web app en **Safari** → Compartir → **Agregar a inicio**. Ábrela desde el ícono.
2. Crea tu perfil.
3. **Atajo de iPhone**: la app trae la guía paso a paso y botones para copiar URL, llave y tu código (también en `docs/ATAJO_IPHONE.md`).
   Lo arma una persona; después lo comparte por iCloud y cada quien solo pega su código.
4. Si usas Garmin con iPhone: **Garmin Connect → Configuración → Apple Salud**, activa entrenamientos y ritmo cardíaco.

---

## Cómo se calcula

| Métrica | Qué suma |
|---|---|
| 🔥 Calorías | Calorías activas de todos los entrenos |
| 🏃 Km corriendo | Distancia de entrenos de correr (calle y caminadora) |
| 🚴 Km en bici | Distancia de entrenos de bici (calle y fija) |
| 💪 Esfuerzo | TRIMP de Banister: minutos × intensidad × factor exponencial, con FC de reposo y FC máxima (o 208 − 0.7×edad) |

- **Esfuerzo exacto** cuando hay muestras de ritmo cardíaco (Apple Watch, Garmin en Android).
- **Esfuerzo ≈ estimado** cuando solo llegan FC máxima y mínima del entreno (Garmin → Apple Salud a veces manda solo eso). Se marca con `≈` en el ranking.
- Cambiar edad, FC en reposo o FC máxima en el perfil recalcula todos tus entrenos.
- Un entreno que llega dos veces (±2 min de diferencia) se actualiza, no se duplica.
- Los días se cuentan en hora de Ciudad de México.

## Avisos (v1.1)

- **Android:** notificaciones locales. Una tarea en segundo plano (cada ~15 min) sincroniza Health Connect y muestra los avisos nuevos. Requiere el permiso de Health Connect «leer en segundo plano» y el de notificaciones (botón «Activar avisos»).
- **iPhone:** Web Push (iOS 16.4+, app agregada a inicio). La base de datos llama a la Edge Function `supabase/functions/push` vía `pg_net`.
  Configuración (una vez): desplegar la función con *Verify JWT* apagado; secretos `VAPID_PUBLIC`, `VAPID_PRIVATE`, `PUSH_SECRET` (= `app_config.push_secret`); y en `app_config` las llaves `vapid_public` y `push_fn_url`.

## Por validar en la primera prueba

1. Que Garmin Connect escriba los entrenos y el ritmo cardíaco completo a Health Connect en tu Samsung.
2. Que el Atajo pueda leer Salud con el iPhone bloqueado (iOS a veces lo impide; por eso hay automatizaciones en horas de uso).
3. En iPhone los datos llegan cuando corre el Atajo, no en vivo.

## Seguridad (nivel «grupo de amigos»)

No hay correo ni contraseña: cada persona tiene un **código personal** secreto que guarda la app. Las tablas no se pueden leer con la llave pública; todo pasa por funciones que validan ese código, y solo los miembros de un reto ven su ranking. No guardes datos sensibles aquí.

## Desarrollo local (Mac)

```bash
npm install
cp .env.example .env   # pon tu URL y llave
npx expo start --web   # versión web
```

La app de Android necesita compilación nativa (no funciona en Expo Go). El workflow de GitHub la compila; en local: `npx expo prebuild -p android && cd android && ./gradlew assembleRelease` (requiere Android Studio / SDK).

## Estructura

```
App.tsx                 navegación y sesión
src/api.ts              llamadas a Supabase (RPC)
src/health.android.ts   lectura de Health Connect (solo Android)
src/health.ts           versión web (sin acceso a salud)
src/screens/            pantallas
src/Chart.tsx           gráfica de acumulado por día
supabase/schema.sql     base de datos, cálculo de esfuerzo y ranking
scripts/pwa.mjs         hace la web instalable en iPhone
.github/workflows/      compila APK y publica la web
docs/ATAJO_IPHONE.md    guía del Atajo
```
