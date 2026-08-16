# Rolo de Ayuno y Oración — Tiempo Para Hombres

Página pública para que la gente se apunte a los días de ayuno y oración por la
conferencia (Amor a Quisqueya, sábado 5 de septiembre de 2026).

- **Sin cuenta, sin contraseña.** La persona entra, toca uno o varios días,
  escribe su nombre y ya.
- **Varias personas por día.** El registro es por día, y un mismo día puede
  tener toda la gente que haga falta.
- **Un solo archivo.** `index.html` no depende de nada externo, así que la misma
  carpeta sirve igual en GitHub Pages y en Vercel.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | La app completa (estilos y código incluidos). Es lo único que se publica. |
| `supabase.sql` | La base de datos: tabla, permisos y consultas útiles para el equipo. |
| `vercel.json` | Configuración mínima para Vercel. GitHub Pages lo ignora. |
| `tests/` | Pruebas de navegador con Playwright. No se publican (ver `.vercelignore`). |

---

## 1. Base de datos: Supabase

**Por qué Supabase y no otra:** es gratis (500 MB, sin tarjeta), da una API web
lista para usarse desde el navegador sin servidor propio, y permite abrir el
registro al público sin que nadie tenga que crear cuenta — que es justo lo que
necesitamos. Para este rolo sobra de largo.

1. Entra a [supabase.com](https://supabase.com) → **New project**. Región:
   *East US* (la más cercana a RD).
2. Menú **SQL Editor** → **New query** → pega todo el contenido de
   `supabase.sql` → **Run**.
3. Menú **Project Settings → API** y copia dos cosas (**ya están puestas** —
   proyecto `rolo-ayuno-tph`):
   - **Project URL** (algo como `https://abcdefgh.supabase.co`)
   - **anon public** (una clave larga)
4. Abre `index.html`, busca el bloque `CONFIG` (cerca del inicio del `<script>`)
   y pégalas:

   ```js
   var CONFIG = {
     SUPABASE_URL: "https://abcdefgh.supabase.co",
     SUPABASE_ANON_KEY: "eyJhbGciOi...",
     INICIO: "2026-08-17",
     FIN:    "2026-09-05",
     ...
   };
   ```

> La clave `anon` **es pública a propósito** — va a estar a la vista en el código
> de la página. Lo que protege los datos son las políticas del `supabase.sql`:
> cualquiera puede apuntarse, nadie puede leer los teléfonos, y solo quien se
> apuntó puede quitarse.

Mientras no pegues esos dos valores, la página funciona igual pero en **modo de
prueba**: guarda los registros solo en ese dispositivo y lo avisa arriba.

## 2. Publicar en GitHub Pages

1. Crea un repositorio público en GitHub (por ejemplo `rolo-ayuno-tph`).
2. Sube el contenido de **esta carpeta** a la raíz del repo (`index.html` tiene
   que quedar en la raíz).
3. En el repo: **Settings → Pages → Source: Deploy from a branch**, rama `main`,
   carpeta `/ (root)` → **Save**.
4. A los dos minutos queda en `https://TU-USUARIO.github.io/rolo-ayuno-tph/`.

Desde la terminal:

```bash
cd "rolo-ayuno"   # esta carpeta
git init && git add . && git commit -m "Rolo de ayuno y oración"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/rolo-ayuno-tph.git
git push -u origin main
```

## 3. Publicar en Vercel (opcional, o en vez de Pages)

Con el repo ya en GitHub: [vercel.com/new](https://vercel.com/new) → importa el
repo → **Framework Preset: Other** → **Deploy**. No hay que configurar nada más;
`vercel.json` ya está.

O sin GitHub, desde la terminal:

```bash
npx vercel --prod
```

Vercel da un dominio tipo `rolo-ayuno.vercel.app`, más corto para compartir por
WhatsApp.

---

## Cambiar las fechas del rolo

Las fechas están en **dos** lugares y tienen que coincidir:

1. `index.html` → `CONFIG.INICIO` y `CONFIG.FIN`.
2. `supabase.sql` → la restricción `dia_en_rango`. Si ya corriste el SQL, en el
   SQL Editor:

   ```sql
   alter table public.ayuno_registros drop constraint dia_en_rango;
   alter table public.ayuno_registros add constraint dia_en_rango
     check (dia between date '2026-08-17' and date '2026-09-05');
   ```

   Y en `tests/rolo.spec.js`, las constantes `INICIO` y `FIN` de arriba.

`CONFIG.EVENTO` marca cuál día lleva la etiqueta *Conferencia*.

## Ver la lista completa (con teléfonos)

Los teléfonos no se muestran en la página. Para verlos: Supabase → **Table
Editor → ayuno_registros** (ahí mismo hay botón de exportar a CSV), o en el SQL
Editor:

```sql
select dia, nombre, telefono, creado_en
  from public.ayuno_registros
 order by dia, creado_en;
```

Al final de `supabase.sql` hay más consultas listas: días vacíos, conteo por día.

## Pruebas

78 pruebas de navegador (Playwright), corriendo en escritorio y en celular:

```bash
cd tests
npm install          # solo la primera vez
npm test             # las 78 (6 se saltan por ser de un solo tamaño de pantalla)
npm run test:ver     # viéndolas correr en el navegador
```

Usan el Chrome que ya está instalado en la máquina (`channel: "chrome"`) y
levantan solo el servidor estático, así que no descargan navegadores aparte.
**Nunca tocan la base real**: la página se sirve siempre con las credenciales
en blanco, y las pruebas que hablan con Supabase apuntan a un dominio falso.
Cubren el flujo completo de registro, los días pasados (incluida la opacidad
real, calculada por el navegador), los filtros, «Ir a hoy», el escapado de
nombres, el diseño de celular, y la conversación con Supabase — con la API
simulada a nivel de red: que lea la vista pública y nunca la tabla, que mande un
solo POST con todas las filas y el mismo token, y que cancelar vaya por la
función con id y token.

No hay fechas fijas en las pruebas: todo se calcula a partir de «hoy», así que
siguen valiendo según avance el rolo. Para probar los días cerrados, algunas
sirven una variante de `index.html` con `INICIO` movido 10 días atrás; el
archivo real no se toca.

## Cómo funciona por dentro

- Los días se generan en el navegador entre `INICIO` y `FIN`; no hay que
  cargarlos a mano en ningún lado. Fuera de ese rango no se muestra ni se puede
  guardar nada — lo impide la página y también la base de datos.
- Las semanas van separadas por un divisor fino y **abren el domingo**. Cuando
  la semana arranca justo con el título de un mes, el título hace de separación.
- Los días que ya pasaron se ven opacos, sin botón, en tarjeta más baja, y no se
  pueden tomar. La página revisa la fecha cada vez que uno vuelve a la pestaña.
- **La página abre directo en el día de hoy** si el rolo ya empezó, para que lo
  primero que se vea sea lo que todavía se puede tomar. La cabecera queda a un
  dedo de distancia hacia arriba.
- **Hoy** (barra de abajo) baja hasta la tarjeta de hoy y la resalta. Si hoy
  queda fuera del rolo, lleva al próximo día disponible.
- En celular: dos columnas de días, cabecera corta, los filtros como fichas en
  una fila, y lo secundario (compartir, actualizar, tema) detrás de **Más
  opciones**. La barra de abajo solo crece cuando hay días escogidos.
- La lista se refresca sola cada 90 segundos y al volver a la pestaña, así que
  si dos personas se apuntan a la vez, ambas se ven.
- El navegador guarda el nombre para no tener que escribirlo otra vez, y un
  token privado que permite a la persona quitarse de un día (la ×).
- La vista **Sin nadie todavía** es para empujar la cobertura: enseña solo los
  días futuros que están vacíos.
