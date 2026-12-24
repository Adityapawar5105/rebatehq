const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');

// PR #187 (22 Dec 2026): a CI runner's own outgoing connection held port 54324, so the local mail service could not start.
// Linux picks those ports from 32768 to 60999; a port the local services listen on must be below that.
test('local Supabase ports are outside the range used for outgoing connections, and CI checks the same ones', () => {
  const config = fs.readFileSync('supabase/config.toml', 'utf8'), ports = {};
  let section = '';
  for (const line of config.split(/\r?\n/)) {
    section = /^\[(.+)\]$/.exec(line)?.[1] ?? section;
    const found = /^(port|shadow_port) = (\d+)$/.exec(line);
    if (found) ports[section + '.' + found[1]] = Number(found[2]);
  }
  // Every service with a default port in the 5432x range has to be named, or it silently goes back to that default.
  assert.deepEqual(Object.keys(ports).sort(), ['analytics.port', 'api.port', 'db.port', 'db.shadow_port', 'local_smtp.port', 'studio.port']);
  const list = Object.values(ports).sort((a, b) => a - b);
  assert.equal(new Set(list).size, list.length, 'two services share a port');
  for (const port of list) assert.ok(port > 1024 && port < 32768, port + ' can be taken by an outgoing connection');
  let loops = 0;
  for (const file of ['workflows/ci.yml', 'workflows/sharing.yml', 'actions/local-stack/action.yml']) for (const found of fs.readFileSync('.github/' + file, 'utf8').matchAll(/for port in ([\d ]+); do/g)) {
    loops++; assert.deepEqual(found[1].split(' ').map(Number).sort((a, b) => a - b), list, file + ' checks other ports');
  }
  assert.equal(loops, 4);
});
