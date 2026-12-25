import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const cli = fileURLToPath(new URL('../tools/bili.mjs', import.meta.url))
function diary(t, fixedTime) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'diary-cli-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const dsh = path.join(home, '.dsh'), data = path.join(home, '.bili-ai')
  fs.mkdirSync(dsh); fs.mkdirSync(data)
  // Freeze both new Date() and Date.now() in the real CLI and its child process.
  const clock = path.join(home, 'clock.mjs')
  fs.writeFileSync(clock, `const OriginalDate = Date, now = Date.parse(${JSON.stringify(fixedTime)});
globalThis.Date = class extends OriginalDate {
  constructor(...args) { super(...(args.length ? args : [now])) }
  static now() { return now }
};`)
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, DSH_HOME: dsh, DSH_NODE: process.execPath,
    BILI_WHALE_CONFIG: path.join(dsh, 'bili-whale.config.json'), TZ: 'Europe/Berlin',
    NODE_OPTIONS: '--import=' + pathToFileURL(clock).href,
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [cli, 'diary', ...args], { env, encoding: 'utf8', timeout: 10000 })
    assert.ifError(r.error)
    return r
  }
  return { dsh, data, run }
}

for (const [now, today, previous, older, hhmm] of [
  ['2024-03-31T22:30:00Z', '2024-04-01', '2024-03-31', '2024-03-30', '00:30'],
  ['2024-10-27T22:30:00Z', '2024-10-27', '2024-10-26', '2024-10-25', '23:30'],
]) {
  test('diary uses local calendar days and times across DST: ' + today, t => {
    const { dsh, data, run } = diary(t, now)
    fs.writeFileSync(path.join(dsh, 'whale-diary.md'), `## 看过\n| ${older} | | Older entry | | |\n| ${previous} | | Previous day | | |\n`)
    fs.writeFileSync(path.join(dsh, 'whale-log.jsonl'), JSON.stringify({ at: now, kind: 'local-event' }) + '\n')
    fs.writeFileSync(path.join(data, 'quota.json'), JSON.stringify({ log: [{ at: now, type: 'local-action' }] }))
    const show = run('show', '--days', '2')
    assert.equal(show.status, 0, show.stderr)
    assert.ok(show.stdout.includes(previous + ' ~ ' + today), show.stdout)
    assert.match(show.stdout, /Previous day/); assert.doesNotMatch(show.stdout, /Older entry/)
    assert.ok(show.stdout.includes(hhmm + '  local-action'), show.stdout)
    assert.ok(show.stdout.includes(today.slice(5) + ' ' + hhmm + '  local-event'), show.stdout)
    const tail = run('tail')
    assert.equal(tail.status, 0, tail.stderr)
    assert.ok(tail.stdout.includes(today + ' ' + hhmm + '  local-event'), tail.stdout)
  })
}

test('diary tail zero or invalid counts cannot print the whole log', t => {
  const { dsh, run } = diary(t, '2024-04-01T10:00:00Z')
  const rows = ['first-record', 'last-record'].map(kind => JSON.stringify({ at: '2024-04-01T10:00:00Z', kind }))
  fs.writeFileSync(path.join(dsh, 'whale-log.jsonl'), rows.join('\n') + '\n')
  const zero = run('tail', '--n', '0')
  assert.equal(zero.status, 0, zero.stderr); assert.equal(zero.stdout, '')
  for (const args of [['--n'], ['--n', 'oops'], ['--n', '-1'], ['--n', '1.5']]) {
    const invalid = run('tail', ...args)
    assert.equal(invalid.status, 2); assert.equal(invalid.stdout, ''); assert.match(invalid.stderr, /--n/)
  }
  const one = run('tail', '--n', '1')
  assert.equal(one.status, 0, one.stderr); assert.doesNotMatch(one.stdout, /first-record/); assert.match(one.stdout, /last-record/)
  const invalidDays = run('show', '--days', '0')
  assert.equal(invalidDays.status, 2); assert.equal(invalidDays.stdout, ''); assert.match(invalidDays.stderr, /--days/)
})
