// Hace de GitHub CLI para los pull requests: usa repositorios de Git en GH_HOME y guarda los pull requests en prs.json.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const a = process.argv.slice(2), H = process.env.GH_HOME, F = path.join(H, 'prs.json'), val = (k) => (a.find((x) => x.startsWith(k + '=')) || '').slice(k.length + 1);
const db = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : { l: [], perm: 'ADMIN' }, save = () => fs.writeFileSync(F, JSON.stringify(db)), out = (x) => { console.log(JSON.stringify(x)); process.exit(0); };
const bad = (code, message) => { console.log(JSON.stringify({ message })); console.error(`gh: ${message} (HTTP ${code})`); process.exit(1); };
const url = a.find((x) => x.startsWith('repos/')) || '', [, o, r] = url.split('/'), repo = path.join(H, a[1] === 'graphql' ? val('o') : o || '', (a[1] === 'graphql' ? val('r') : r || '') + '.git');
const git = (...x) => execFileSync('git', ['-c', 'user.name=GitHub', '-c', 'user.email=g@example.com', ...x], { cwd: repo, stdio: 'pipe' }).toString().trim(), ok = (...x) => { try { return git(...x) || true; } catch { return ''; } };
const live = (p) => { if (p.state === 'OPEN') p.sha = ok('rev-parse', p.from) || p.sha; return p; };
const clash = (p) => !ok('merge-tree', '--write-tree', p.to, p.from);
const node = (p) => { live(p); const n = ok('diff', '--numstat', `${p.base || p.to}...${p.sha}`), f = n && n !== true ? n.split('\n').map((x) => x.split('\t')) : []; return { number: p.n, title: p.title, body: p.body, isDraft: !!p.draft, state: p.state, headRefName: p.from, baseRefName: p.to, headRefOid: p.sha, author: { login: 'ana' }, createdAt: p.at, updatedAt: p.at, mergedAt: p.merged || null, additions: f.reduce((s, x) => s + +x[0], 0), deletions: f.reduce((s, x) => s + +x[1], 0), changedFiles: f.length, mergeable: p.state === 'OPEN' && clash(p) ? 'CONFLICTING' : 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null, isCrossRepository: false,
  commits: { totalCount: +git('rev-list', '--count', `${p.base || p.to}..${p.sha}`), nodes: [{ commit: { statusCheckRollup: p.checks ? { contexts: { nodes: p.checks.map(([name, s]) => ({ __typename: 'CheckRun', name, status: s === 'run' ? 'IN_PROGRESS' : 'COMPLETED', conclusion: { ok: 'SUCCESS', fail: 'FAILURE' }[s] || null })) } } : null } }] } }; };
if (a[1] === 'graphql') out({ data: { repository: { viewerPermission: db.perm, defaultBranchRef: { name: 'main' }, mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true, open: { nodes: db.l.filter((p) => p.state === 'OPEN').map(node) }, done: { nodes: db.l.filter((p) => p.state !== 'OPEN').map(node) } } } });
const m = url.match(/\/pulls\/(\d+)(\/\w+)?/), p = m && db.l.find((x) => x.n === +m[1]);
if (a.includes('DELETE')) { git('update-ref', '-d', 'refs/heads/' + url.split('/git/refs/heads/')[1]); process.exit(0); }
if (a.includes('POST') && /\/pulls$/.test(url)) {
  const from = val('head'), to = val('base'); if (db.l.some((x) => x.state === 'OPEN' && x.from === from && x.to === to)) bad(422, 'A pull request already exists for ana:' + from);
  const n = db.l.length + 1; db.l.unshift({ n, title: val('title'), body: val('body'), from, to, state: 'OPEN', at: new Date().toISOString(), sha: git('rev-parse', from), checks: db.checks || null }); save(); out({ number: n });
}
if (a.includes('PATCH')) { p.state = 'CLOSED'; save(); out({}); }
if (a.includes('PUT')) {
  live(p); if (val('sha') !== p.sha) bad(409, 'Head branch was modified. Review and try the merge again.'); if (clash(p)) bad(405, 'Pull Request is not mergeable');
  p.base = git('rev-parse', p.to); const c = git('commit-tree', git('merge-tree', '--write-tree', p.to, p.from), '-p', p.to, '-p', p.from, '-m', `Merge pull request #${p.n} from ana/${p.from}`); git('update-ref', 'refs/heads/' + p.to, c); p.state = 'MERGED'; p.merged = new Date().toISOString(); save(); out({ sha: c, merged: true });
}
if (p && m[2] === '/files') out(git('diff', '--name-only', `${p.base || p.to}...${p.sha}`).split('\n').filter(Boolean).map((f) => ({ filename: f, status: 'modified', additions: 1, deletions: 0, patch: git('diff', `${p.base || p.to}...${p.sha}`, '--', f).replace(/^[\s\S]*?(?=@@)/, '') })));
if (p && m[2] === '/commits') out(git('log', '--format=%H%x1f%s%x1f%cI', `${p.base || p.to}..${p.sha}`).split('\n').filter(Boolean).map((x) => { const [sha, message, date] = x.split('\x1f'); return { sha, commit: { message, author: { name: 'Ana', date } } }; }));
if (p) { const x = { full_name: `${o}/${r}`, default_branch: 'main' }; out({ head: { ref: p.from, repo: x }, base: { ref: p.to, repo: x } }); }
if (/actions\/runs/.test(url)) out({ workflow_runs: [] });
bad(404, 'Not Found');
