# Recta Viva, aula virtual de la función lineal

Aula virtual de matemáticas para el grado noveno de la Institución Educativa Palmasoriana, Planeta Rica, Córdoba. Está hecha en HTML5, CSS y JavaScript, con funciones de Netlify, Netlify Database (Postgres administrado) y Netlify Blobs para los archivos.

## Qué incluye

* **5 sesiones cargadas** según el cronograma de la propuesta: Qué cambia y qué se mantiene; La pendiente como razón de cambio; Graficar la recta paso a paso; Modelar mi entorno; Reto Recta Viva y portafolio. Cada una tiene objetivo, momentos de inicio, desarrollo, cierre y trabajo autónomo.
* **Recursos interactivos**: videos de YouTube que solo se descargan al reproducirlos, guías en PDF, laboratorio de GeoGebra, tabla dinámica, explorador de la pendiente, pendiente con 2 puntos, graficador paso a paso, práctica de puntos de corte, modelador del recibo, comparador de planes, ejercicios con pistas, reto por niveles, encuestas y entregas con foto, PDF o audio.
* **Estudiantes**: se registran con su correo de Google o con cualquier correo y una clave, usando el código de la clase. El docente también puede agregarlos pegando una lista.
* **Panel docente**: crear, editar, ordenar, ocultar y eliminar sesiones con un editor de bloques; gestionar estudiantes; revisar entregas con valoración (Superior, Alto, Básico, Bajo) y retroalimentación; enviar avisos; ver el avance, el acierto y los resultados de las encuestas; descargar el seguimiento en CSV.
* **Notificaciones**: campana dentro del aula y correo electrónico cuando hay una sesión nueva, una retroalimentación, un aviso o una entrega.
* **Identidad institucional**: escudo, colores (verde institucional, verde bandera, amarillo y blanco), lema y situaciones del entorno de Planeta Rica.

## Probarlo sin publicar (modo demostración)

Si el aula se abre sin servidor de Netlify, funciona en modo demostración y guarda los datos solo en el navegador. Desde la carpeta del proyecto:

```
python3 -m http.server 8080 --directory public
```

Abre http://localhost:8080 y usa los botones Entrar como docente o Entrar como estudiante. La clave de ambos es rectaviva y el código de la clase es RECTAVIVA901.

## Publicar en Netlify

El aula necesita que Netlify instale los paquetes, por eso **no sirve arrastrar la carpeta** al panel de Netlify. Usa una de estas 2 opciones.

**Opción A, con GitHub (recomendada)**

1. Sube esta carpeta a un repositorio de GitHub.
2. En Netlify elige Add new project, Import an existing project y selecciona el repositorio. Netlify lee la configuración del archivo netlify.toml y sabe qué carpeta publicar y dónde están las funciones.
3. Despliega. No hay que configurar variables. Netlify crea la base de datos al detectar su paquete de base de datos y aplica las migraciones que trae el proyecto. En el registro del despliegue verás que la base de datos quedó lista.

**Opción B, con la terminal**

```
npm install
npx netlify login
npx netlify init
npx netlify deploy --prod
```

### No hay nada que configurar en Netlify

El aula funciona apenas se despliega:

* La base de datos se crea sola y se cargan las 5 sesiones y el usuario administrador.
* La clave interna que protege las sesiones se genera sola la primera vez y queda guardada en la base de datos.
* El ingreso con Google y los avisos por correo son opcionales y se activan desde el aula, en Panel docente, Ajustes, Conexiones opcionales, con la cuenta de administrador.

Si en algún momento prefieres manejar esos datos desde Netlify, el archivo .env.example lista las variables que el aula reconoce. Cuando existen, tienen prioridad sobre lo guardado en el panel.

### Docente administrador

El aula ya trae una cuenta de administrador:

* Usuario: **docenteadmin**
* Clave inicial: **recta12345**

En la pantalla de ingreso se escribe el usuario en el campo Correo o usuario. Al entrar aparece un aviso para cambiar la clave: hazlo en Mi perfil, porque esta clave inicial está escrita en este documento.

El administrador tiene en el Panel docente la sección **Usuarios y docentes**, donde puede:

* Crear cuentas de docentes y de estudiantes con correo, con nombre de usuario o con ambos, y con la clave que elija. Si deja la clave vacía, el aula crea una temporal.
* Restablecer la clave de cualquier docente.
* Dar o quitar el permiso de administrador a otros docentes.
* Eliminar cuentas de docentes. Siempre debe quedar al menos un administrador.

Quien recibe una clave creada por el administrador ve un aviso para cambiarla al entrar. Las cuentas sin correo no pueden usar Olvidé mi clave: en ese caso el administrador les crea una clave nueva.

### Otros docentes

Lo más sencillo es que el administrador les cree la cuenta en Usuarios y docentes.

### Ingreso con Google (opcional)

1. En Google Cloud Console crea un proyecto y luego, en APIs y servicios, Credenciales, un ID de cliente OAuth de tipo Aplicación web.
2. En Orígenes autorizados de JavaScript agrega la dirección del aula, por ejemplo https://rectaviva.netlify.app
3. Entra al aula como administrador, abre Panel docente, Ajustes, pega el ID de cliente y toca Guardar conexiones.

### Avisos por correo con Brevo (opcional, gratis hasta 300 correos al día)

1. Crea una cuenta en brevo.com y verifica el correo remitente en Senders.
2. Crea una clave en SMTP y API, API Keys.
3. En el aula, como administrador, abre Panel docente, Ajustes. Elige Brevo, pega la clave, escribe el correo remitente y toca Guardar conexiones.
4. Usa Enviar correo de prueba para comprobarlo.

Con Resend el proceso es igual, pero exige un dominio propio verificado. Sin proveedor de correo el aula funciona igual y los avisos llegan solo a la campana.

## Cómo se cuida la base de datos para que Netlify no se caiga

* Las sesiones y la configuración se sirven desde la caché de la red de Netlify. La base de datos solo se consulta cuando el docente guarda un cambio, y en ese momento se purga la caché.
* Cada navegador guarda una copia de las sesiones. No hay consultas automáticas repetidas: solo se actualiza al volver a la pestaña después de 10 minutos.
* Los comentarios se cargan solo cuando el estudiante llega al muro de la clase, y quedan en memoria 2 minutos.
* Límites de solicitudes por persona: 15 por minuto para el ingreso, 120 por minuto para el aula y 300 por minuto para el contenido público. Además, máximo 4 comentarios por minuto.
* Las cuentas se bloquean 15 minutos después de 5 claves equivocadas.
* Los archivos se guardan en Netlify Blobs, no en la base de datos. Máximo 5 MB por archivo, y las fotos grandes del celular se reducen antes de enviarlas.
* Las inserciones masivas (notificaciones y listas de estudiantes) se hacen en una sola consulta, y los correos salen en lotes después de responder al usuario.

## Estructura

```
public/                      Sitio que ve el usuario
  index.html                 Página única del aula
  css/estilos.css            Estilos con la identidad institucional
  js/app.js                  Rutas, ingreso, inicio, sesiones y perfil
  js/editor.js               Panel docente y editor de bloques
  js/widgets.js              Bloques interactivos
  js/api.js                  Conexión con el servidor, caché y modo demostración
  js/semilla.js              Contenido inicial de las 5 sesiones
  img/  pdf/                 Escudo, ilustraciones y guías
netlify/functions/           auth.mjs (ingreso), publico.mjs (contenido en caché), api.mjs (aula y docente)
netlify/lib/                 Base de datos, seguridad y correo
netlify/database/migrations/ 0001 crea las tablas, 0002 carga las 5 sesiones y 0003 crea al administrador y 0004 guarda la clave interna de seguridad
scripts/                     Generadores de la migración inicial y de los PDF
```

## Cambiar el contenido

Lo normal es hacerlo desde el Panel docente, en Sesiones. La migración 0002 solo carga el contenido la primera vez. Si cambias el archivo semilla.js antes del primer despliegue, regenera la migración con:

```
npm run semilla
```

Las guías en PDF se regeneran con npm run pdfs (necesita Python con reportlab).

## Nota sobre la escritura

En todos los textos que ve el usuario se evitaron guiones, puntos medios y comillas inclinadas. En las expresiones matemáticas se usa el signo menos (−), que es un símbolo distinto del guion. El código fuente sí contiene guiones donde el lenguaje lo exige, por ejemplo en las propiedades de CSS y en los nombres de los paquetes.
