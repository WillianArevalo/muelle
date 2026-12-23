// Prepara lo que se publica en GitHub a partir de dist/win-unpacked: app.asar, update.json y las notas de la versión.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist', 'publicar'), { version } = require('../package.json');
const [v] = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'novedades.json'), 'utf8'));
if (v.version !== version) throw new Error(`docs/novedades.json empieza con ${v.version} y package.json dice ${version}`);
const asar = fs.readFileSync(path.join(root, 'dist', 'win-unpacked', 'resources', 'app.asar'));
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'app.asar'), asar);
fs.writeFileSync(path.join(out, 'update.json'), JSON.stringify({ version, electron: require('electron/package.json').version, size: asar.length, sha256: crypto.createHash('sha256').update(asar).digest('hex'), titulo: v.titulo, cambios: v.cambios.map((c) => c.texto) }, null, 2));
fs.writeFileSync(path.join(out, 'notas.md'), `${v.titulo}\n\n${v.cambios.map((c) => `- ${c.texto}`).join('\n')}\n\nSi ya tienes Muelle, usa su botón Actualizar. Si no, descarga \`Muelle-${version}-windows.zip\`, descomprímelo en una carpeta fija y abre \`Muelle\\app\\Muelle.exe\`.\n`);
console.log('Lista la', version);
