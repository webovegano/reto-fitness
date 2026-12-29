# Atajo de iPhone — Reto Fitness

El Atajo lee tus entrenos de la app **Salud** y los manda al reto. Se arma una vez (~10 min) y luego corre solo.
La app muestra esta misma guía en **Perfil → Atajo de iPhone**, con botones para copiar tus datos.

**Necesitas 3 datos** (cópialos desde la app):
- **Código personal** (secreto, cada quien el suyo)
- **URL**: `https://<proyecto>.supabase.co/rest/v1/rpc/ingest`
- **Llave (apikey)**: la publishable key del proyecto

Nombres de acciones en español (inglés entre paréntesis).

## Armar el Atajo

En **Atajos** → ＋ → nombre «Reto Fitness».

1. **Texto** (Text): pega tu código personal → **Definir variable** (Set Variable) «Codigo».
2. **Buscar muestras de Salud** (Find Health Samples)
   - Tipo: **Entrenamientos** (Workouts)
   - Filtro: Fecha de inicio · está en los últimos · **3 días**
   - Límite: 20
3. **Repetir con cada** (Repeat with Each) sobre esas muestras. Los pasos 4–9 van **dentro** del repetir.
4. **Formatear fecha** (Format Date): *Elemento de repetición › Fecha de inicio*, formato **ISO 8601** → variable «Inicio».
   Repite con *Fecha de finalización* → variable «Fin».
5. **Buscar muestras de Salud**: Tipo **Ritmo cardíaco**, filtro «Fecha de inicio **está entre**» *Elemento › Fecha de inicio* y *Elemento › Fecha de finalización*, sin límite.
   → **Obtener detalles de muestras de Salud** (Get Details of Health Sample): **Valor**
   → **Combinar texto** (Combine Text) con **Nueva línea** → variable «FC».
6. Igual que el 5 con Tipo **Energía activa** (Active Energy) → Valor → **Calcular estadísticas** (Calculate Statistics): **Suma** → variable «Cal».
7. Igual con **Distancia caminando + corriendo** → Suma → «KmCorrer», y con **Distancia en bicicleta** (Cycling Distance) → Suma → «KmBici».
8. **Obtener detalles de muestras de Salud** del *Elemento de repetición*: **Nombre** → «Tipo». Repite con **Valor** → «Valor» y **Unidad** → «Unidad».
9. **Diccionario** (Dictionary), todas las llaves tipo Texto:

   | llave | valor |
   |---|---|
   | `type` | Tipo |
   | `start` | Inicio |
   | `end` | Fin |
   | `hr` | FC |
   | `calories` | Cal |
   | `walk_run_km` | KmCorrer |
   | `cycling_km` | KmBici |
   | `workout_value` | Valor |
   | `workout_unit` | Unidad |
   | `source` | `apple_health` |

   Aquí termina el repetir.
10. *(Fuera del repetir)* **Buscar muestras de Salud**: Tipo **Frecuencia cardíaca en reposo**, últimos 7 días → **Valor** → **Calcular estadísticas: Promedio** → variable «Reposo». (Así tu FC en reposo se mantiene al día sola.)
11. *(Fuera del repetir, para pasos y quema total del día)* **Buscar muestras de Salud** con filtro «Fecha de inicio · es hoy» → **Valor** → **Calcular estadísticas: Suma**:
    - **Pasos** → «Pasos» · **Energía activa** → «ActHoy» · **Energía en reposo** → «RepHoy»
    - Opcional (solo tú lo ves): **Variabilidad de la frecuencia cardíaca** (Promedio) → «HRV» · **VO₂ máx** y **Peso** (la más reciente, límite 1).
    - **Formatear fecha**: Fecha actual, formato personalizado `yyyy-MM-dd` → «Hoy».
    - **Diccionario**: `date` → Hoy, `steps` → Pasos, `active_kcal` → ActHoy, `resting_kcal` → RepHoy (y `hrv_ms`, `vo2max`, `weight_kg` si los agregaste) → **Lista** con ese diccionario → «Dia».
12. **Obtener contenido de URL** (Get Contents of URL)
    - URL: la de arriba · Método: **POST**
    - Encabezados: `apikey` = la llave · `Content-Type` = `application/json` (sin «Authorization»)
    - Cuerpo de solicitud: **JSON**
      - `p_token` (Texto) = Codigo
      - `p_activities` (Arreglo / Array) = **Resultados de repetición** (Repeat Results)
      - `p_resting_hr` (Número) = Reposo
      - `p_daily` (Arreglo) = Dia
13. Toca ▶. La primera vez pide permiso a Salud: **permite todo**. La respuesta debe verse como `{"inserted": 2, "updated": 0, "skipped": 0}`. Revisa **Mis entrenos** en la app.

## Que corra solo

Atajos → **Automatización** → ＋. En cada una: **Ejecutar inmediatamente** → atajo «Reto Fitness».

- **Apple Watch**: «Entrenamiento del Apple Watch» → **Termina** → Cualquier entrenamiento.
- **Garmin**: «App» → Garmin Connect → **Se cierra** (para entonces el entreno ya pasó a Salud).
- **Respaldo**: «Hora del día» 9:00, 14:00, 19:00 y 22:00, diario (una automatización por hora).

Con el iPhone bloqueado iOS a veces no deja leer Salud; por eso conviene que alguna corra en horas en que usas el cel.

## Compartirlo con el grupo

Quien lo armó: en el Atajo → ⓘ → **Configurar este atajo / Preguntas de importación** y agrega una pregunta sobre el **Texto** del paso 1 («Pega tu código personal»). Luego **Compartir → Copiar enlace de iCloud** y pégalo en la app (Atajo de iPhone → «Compartir enlace con el grupo»): a todos les aparece el botón **Instalar Atajo**. Al instalarlo, cada quien pega su código y listo (las automatizaciones sí las crea cada quien).

## Si algo sale mal

| Síntoma | Qué revisar |
|---|---|
| `Token inválido` | El Texto del paso 1 debe ser tu código completo, sin espacios. |
| `Invalid API key` / 401 | Encabezado `apikey` con la llave correcta; quita «Authorization». |
| `inserted: 0, skipped: N` | Las fechas deben ir en **ISO 8601** (paso 4). |
| Km o calorías en 0 | Revisa que Salud tenga esos datos para ese entreno; con Garmin activa compartir en Garmin Connect → Apple Salud. |
| Entreno como «Otro» en vez de correr/bici | El nombre no se reconoció y la distancia fue menor a 1 km; se decide por distancia y ritmo. |
