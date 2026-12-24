// Hace de GitHub CLI: guarda los repositorios en GH_HOME, como carpetas de Git.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const a = process.argv.slice(2), H = process.env.GH_HOME, s = a.join(' '), val = (k) => (a.find((x) => x.startsWith(k + '=')) || '').slice(k.length + 1);
if (process.env.GH_OUT) { console.error('To get started with GitHub CLI, please run:  gh auth login'); process.exit(4); }
if (a[1] === 'graphql') {
  const y = +val('from').slice(0, 4) || 0, end = y ? Date.UTC(y, 11, 31) : Date.now(), days = [];
  for (let t = end - 370 * 864e5; t <= end; t += 864e5) days.push(t);
  const weeks = []; for (const t of days) { const d = new Date(t), n = (d.getUTCDate() * 7 + d.getUTCMonth()) % 11; if (!weeks.length || d.getUTCDay() === 0) weeks.push({ contributionDays: [] }); weeks.at(-1).contributionDays.push({ date: d.toISOString().slice(0, 10), contributionCount: n, contributionLevel: ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'][Math.ceil(n / 2.6) % 5] }); }
  console.log(JSON.stringify({ data: { viewer: { login: 'ana', name: 'Ana Prueba', bio: 'Hago tiendas en línea', avatarUrl: 'https://example.invalid/a.png', followers: { totalCount: 12 }, contributionsCollection: { contributionYears: [2026, 2025], contributionCalendar: { totalContributions: y || 1234, weeks } }, organizations: { nodes: [{ login: 'taller', name: 'Taller Web', viewerCanCreateRepositories: true }, { login: 'ajena', name: 'Ajena', viewerCanCreateRepositories: false }] } } } }));
} else if (/user\/repos\?/.test(s)) {
  const l = []; for (const o of fs.readdirSync(H)) for (const n of fs.readdirSync(path.join(H, o))) { const f = path.join(H, o, n, 'privado'); l.push({ full_name: `${o}/${n.slice(0, -4)}`, name: n.slice(0, -4), owner: { login: o }, private: fs.existsSync(f), archived: false, fork: false, description: null, language: 'PHP', pushed_at: new Date().toISOString(), size: 10 }); }
  console.log(JSON.stringify(/page=1$/.test(s) ? l : []));
} else if (a.includes('POST')) {
  const at = a.find((x) => /repos$/.test(x)), o = at === 'user/repos' ? 'ana' : at.split('/')[1], n = val('name'), d = path.join(H, o, n + '.git');
  if (o === 'ajena') { console.error('gh: Forbidden (HTTP 403)'); process.exit(1); }
  if (fs.existsSync(d)) { console.error('gh: name already exists on this account (HTTP 422)'); process.exit(1); }
  fs.mkdirSync(d, { recursive: true }); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', d]); if (val('private') === 'true') fs.writeFileSync(path.join(d, 'privado'), '');
  console.log(JSON.stringify({ full_name: `${o}/${n}` }));
} else process.exit(1);
