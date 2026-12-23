// Hace de servidor: ejecuta el guion en un bash de esta PC con HOME en FAKE_HOME.
const { spawnSync } = require('child_process'), fs = require('fs');
if (process.env.FAKE_DOWN) { console.error('u@h: Permission denied (publickey,password).'); process.exit(255); }
if (process.argv.includes('bash -ls') && !process.argv.includes('RemoteCommand=none')) { console.error('Cannot execute command-line and remote command.'); process.exit(255); } // como un alias con RemoteCommand
const bash = ['C:/Program Files/Git/bin/bash.exe', '/bin/bash'].find((x) => fs.existsSync(x)), home = process.env.FAKE_HOME.replace(/\\/g, '/');
const r = spawnSync(bash, ['-s'], { cwd: home, input: `export HOME="$PWD" PATH="$PWD/bin:$PATH"\n${fs.readFileSync(0, 'utf8')}`, env: { ...process.env, MSYS_NO_PATHCONV: '' }, maxBuffer: 5e7 });
process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exitCode = r.status;
