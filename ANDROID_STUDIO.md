# Compilar el APK en tu Mac con Android Studio

La carpeta `android/` ya viene generada. Solo falta instalar dependencias, poner tus datos de Supabase y compilar.

## 1. Una sola vez: herramientas

- **Android Studio** (incluye el SDK de Android).
- **Node.js 22**: `brew install node@22` (o desde nodejs.org).
- En Android Studio: **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK → Download JDK… → versión 17** (Temurin). React Native compila con Java 17.

## 2. Preparar el proyecto

```bash
cd ~/Downloads/reto          # donde descomprimiste el zip
npm install
```

Edita **`.env`** (archivo oculto: en Finder ⌘+Shift+. para verlo) con la URL y la publishable key de tu proyecto de Supabase.
Sin esto la app abre pero dice «no tiene servidor configurado». **Los valores se meten al APK al compilar**: si los cambias, vuelve a compilar.

## 3. Compilar

**Opción A — Android Studio**
1. **File → Open…** → selecciona la carpeta **`reto/android`** (no la raíz). Espera a que termine el Gradle Sync (la primera vez tarda).
2. **Build → Select Build Variant… → app: `release`**.
3. **Build → Generate App Bundles or APKs → Generate APKs**.
4. El APK queda en `android/app/build/outputs/apk/release/app-release.apk`. Ya viene firmado con la llave de pruebas: se instala directo.

**Opción B — Terminal (con el S23 conectado por USB y Depuración USB activada)**
```bash
npx expo run:android --variant release
```
Compila e instala en el cel en un paso.

## 4. Instalar en los Android del grupo

Manda `app-release.apk` por WhatsApp/Drive → abrirlo → permitir «instalar apps de esta fuente».
Luego, en **Garmin Connect → Configuración → Health Connect**, activa actividades, ritmo cardíaco, distancia y calorías.

## Si cambias algo de la configuración

Si tocas `app.json` (nombre, ícono, permisos, plugins), regenera la carpeta nativa:
```bash
npx expo prebuild --platform android --clean
```

## Errores comunes

| Error | Solución |
|---|---|
| `No matching toolchains found … languageVersion=17` | Gradle JDK = 17 (paso 1). |
| `SDK location not found` | Abre la carpeta en Android Studio una vez (crea `android/local.properties`) o crea ese archivo con `sdk.dir=/Users/TU_USUARIO/Library/Android/sdk`. |
| `Cannot find module …` / `node` no encontrado | Corre `npm install` en la raíz; si Android Studio no encuentra Node, ábrelo desde la terminal: `open -a "Android Studio"`. |
| La app dice «no tiene servidor configurado» | Revisa `.env` y vuelve a compilar. |
| Health Connect «no disponible» | En Android 13 o menor instala Health Connect desde Play Store; en Android 14+ ya viene. |
