# Muelle

Panel, commits, despliegues, comandos y pendientes de los repositorios de `Documentos/trabajo`.

- Abrir: `muelle/app/Muelle.exe`. La primera vez crea su acceso directo en el escritorio y en Inicio.
- La configuración queda en `%APPDATA%\muelle\config.json`. Las claves de IA se guardan cifradas por Windows. Los iconos van aparte, en `iconos.json`.
- Último despliegue correcto: se anota en `.git/muelle-last` dentro del proyecto en el servidor, para saber si cambió `composer.lock`.

- Pasar cambios a otra rama usa `git stash`. Lo que no marcaste queda apartado como `muelle-apartado:rama` y se recupera desde la pestaña Cambios.
- Despliegues programados: se hacen con Muelle abierta o junto al reloj. Si pasan más de 15 minutos de la hora con la computadora apagada, no se ejecutan y queda anotado en el historial.
- Levantar: cada proyecto guarda en `config.json` (`local`) sus comandos, su puerto fijo y sus valores. Los puertos se leen con `netstat` y se asocian a un proyecto por la carpeta que aparece en el comando.
- Al detener algo levantado desde otra terminal solo se cierra el servidor, nunca la terminal ni el editor.
- GitHub Actions se consulta con GitHub CLI (`gh`). La sesión la guarda `gh`, no Muelle.
- La IA solo lee el texto que Muelle le manda, sin herramientas ni acceso a los archivos. Antes de enviar errores se tapan claves, correos y documentos. Muelle no corrige código: "Mandar a OpenCode" pone el informe en una sesión de OpenCode, a través de su servicio local (`opencode-cli api`).
- Las consultas a OpenCode usan `run --archived` con un agente sin herramientas y su sesión se borra al terminar. El gasto por mes queda en `config.json` (`usage`).
- Respaldo: antes de migrar se guarda la base de datos en `~/respaldos-muelle` del servidor, fuera de la carpeta pública, y se conservan 5 copias por sitio. Solo MySQL y MariaDB.
- Volver a una versión anterior usa `git reset --hard` en el servidor y no toca la base de datos. Si hay archivos modificados a mano, no hace nada.
- Los avisos de GitHub Actions se revisan cada 5 minutos y los sitios cada 10.
- "Reponer la conexión" prueba en el servidor la clave SSH de esta PC y, si sirve, la guarda en los secretos de GitHub del repositorio.

## Empezar en otra PC

Necesitas Windows, [Node 22](https://nodejs.org) o más nuevo, Git y, para GitHub Actions, GitHub CLI (`gh`).

```
git clone https://github.com/WillianArevalo/muelle.git
cd muelle
npm ci
npm test
npm run build
```

La app queda en `dist/win-unpacked/Muelle.exe`. Al abrirla, elige la carpeta donde tienes tus proyectos. La configuración, las claves y los alias de SSH son de cada PC y no están en este repositorio.

Para probar cambios sin tocar tu Muelle instalada, ábrela con otra configuración (en PowerShell). Sin esto, si la instalada está abierta, `npm start` solo la trae al frente:

```
$env:MUELLE_DATA = "$env:TEMP\muelle-dev"; npm start
```

## Trabajar entre varios

1. Actualiza `main` y crea una rama por tarea: `feat/...`, `fix/...`.
2. Haz commits pequeños y corre `npm test` antes de subir.
3. Abre un pull request hacia `main`. La otra persona lo revisa y lo une.
4. Unir un cambio a `main` no lo manda a nadie: solo se guarda. La versión de `package.json` la sube quien publica, no cada rama, para que no choquen.

### Publicar una versión

1. En una rama, sube `version` en `package.json` y `package-lock.json` (`npm version patch --no-git-tag-version`, o `minor` si trae una función nueva) y agrega esa versión al inicio de `docs/novedades.json`, con todo lo que se unió a `main` desde la anterior.
2. Abre el pull request y únelo. GitHub corre las pruebas, compila y publica la versión con su ZIP.
3. En unos minutos, cada Muelle instalada muestra el botón **Actualizar**. Lo revisa al abrirse y cada 30 minutos.

Lo que se publica llega a todas las PC que usan Muelle, y Muelle entra a servidores: revisen siempre el pull request de una versión.

Si cambia la versión de Electron, la app lo detecta y pide bajar el ZIP completo.

## Novedades y página web

`docs/novedades.json` es la única lista de cambios: la muestran la app (Novedades) y la página web. Se edita solo al publicar una versión, no en cada pull request: la primera de la lista debe ser la de `package.json`, y `npm test` lo revisa. Cada cambio lleva `tipo` (`nuevo`, `mejora` o `arreglo`), `texto` y, si lo hizo alguien distinto de quien firma la versión, `por` con su nombre.

La web es la carpeta `docs`, sin compilación. Las capturas de `docs/img` usan proyectos inventados: no subas capturas con proyectos reales.

## Modificarla

```
npm install
npm start        # abrirla en desarrollo
npm test         # en Windows usa el bash de Git
npm run build    # genera dist/win-unpacked
```

`main.js` acciones y configuración, `lib/git.js` Git, `lib/ssh.js` despliegue, `lib/actions.js` GitHub Actions, `lib/repair.js` informes y explicación de errores, `lib/opencode.js` OpenCode, `lib/workflow.js` corrige workflows y respaldo, `lib/server.js` errores, `.env`, versiones y sitios, `lib/review.js` revisión antes de subir, `lib/update.js` actualización, `lib/local.js` levantar proyectos y puertos, `lib/ai.js` mensajes con IA,
`lib/detect.js` lee `.github/workflows` y los comandos de cada proyecto.

Interfaz: `ui/app.js` barra lateral y estado, `ui/panel.js` panel, `ui/project.js` pestañas de un proyecto,
`ui/forms.js` ventanas, `ui/extras.js` árbol, iconos, Actions y programación, `ui/local.js` levantar, puertos y barra derecha, `ui/server.js` errores, servidor, sitios, grupos y commits por partes, `ui/pick.js` listas con buscador, `ui/settings.js` ajustes y personalización, `ui/news.js` novedades, `ui/base.js` piezas comunes, `ui/icons.js` iconos de Tabler, `ui/styles.css` diseño.
