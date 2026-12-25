// Hace de adb y del emulador. El estado está en FAKE_ADB: { dev: [{id, model, serial, state}], mdns: [], ok: {dirección: celular}, pair: {addr, code, then}, avds: [] }.
const fs = require('fs'), F = process.env.FAKE_ADB, a = process.argv.slice(2), s = JSON.parse(fs.readFileSync(F, 'utf8')), save = () => fs.writeFileSync(F, JSON.stringify(s)), say = (x) => console.log(x);
fs.appendFileSync(F + '.log', a.join(' ') + '\n');
const add = (d) => { if (!s.dev.some((x) => x.id === d.id)) s.dev.push(d); save(); };
if (a[0] === 'devices') { say('List of devices attached'); for (const d of s.dev) say(`${d.id}   ${d.state || 'device'} product:x model:${d.model} device:x transport_id:1`); }
else if (a[0] === 'mdns') { say('List of discovered mdns services'); for (const m of s.mdns || []) say(m); }
else if (a[0] === 'connect') { const d = (s.ok || {})[a[1]]; if (d) { add({ id: a[1], ...d }); say(`connected to ${a[1]}`); } else say(s.locked === a[1] ? `failed to authenticate to ${a[1]}` : `cannot connect to ${a[1]}: No connection could be made`); }
else if (a[0] === 'pair') { if (s.pair && s.pair.addr === a[1] && s.pair.code === a[2]) { if (s.pair.then) add(s.pair.then); say(`Successfully paired to ${a[1]} [guid=adb-${s.pair.serial}-AbCdEf]`); } else { say('Failed: Wrong password or connection was dropped.'); process.exit(1); } }
else if (a[0] === 'disconnect') { s.dev = s.dev.filter((d) => d.id !== a[1]); save(); say('disconnected'); }
else if (a[0] === 'emulator' && a[1] === '-list-avds') say((s.avds || []).join('\n'));
else if (a[0] === 'emulator') add({ id: 'emulator-5554', model: 'sdk', avd: a[2] });
else if (a[0] === '-s') { const d = s.dev.find((x) => x.id === a[1]); if (!d) process.exit(1); if (a[2] === 'emu') say(d.avd || ''); else if (/serialno/.test(a[4])) say(d.serial || ''); else if (/boot/.test(a[4])) say('1'); }
