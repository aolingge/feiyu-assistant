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

test('diary reports genuinely absent or empty audit files without errors', t => {
  const { dsh, data, run } = diary(t, '2024-04-01T10:00:00Z')
  const absent = run('show')
  assert.equal(absent.status, 0, absent.stderr)
  assert.match(absent.stdout, /还没有发言记录/)
  assert.match(absent.stdout, /还没有事件记录/)
  fs.writeFileSync(path.join(data, 'quota.json'), '{"log":[]}')
  fs.writeFileSync(path.join(dsh, 'whale-log.jsonl'), '\r\n  \r\n')
  const empty = run('show')
  assert.equal(empty.status, 0, empty.stderr)
  assert.match(empty.stdout, /今天一条都没发/)
  assert.match(empty.stdout, /还没有事件记录/)
})

test('diary show does not turn unreadable audit files into a clean bill of health', t => {
  const { dsh, data, run } = diary(t, '2024-04-01T10:00:00Z')
  // Directory paths give a read failure without relying on process UID or chmod semantics.
  fs.mkdirSync(path.join(data, 'quota.json'))
  fs.mkdirSync(path.join(dsh, 'whale-log.jsonl'))
  const show = run('show')
  assert.equal(show.status, 1)
  assert.match(show.stderr, /quota\.json/)
  assert.match(show.stderr, /whale-log\.jsonl/)
  assert.doesNotMatch(show.stdout, /还没有发言记录|今天一条都没发|还没有事件记录/)
  const tail = run('tail')
  assert.equal(tail.status, 1); assert.match(tail.stderr, /whale-log\.jsonl/)
  assert.doesNotMatch(tail.stdout, /还没有事件记录/)
  assert.equal(run('tail', '--n', '0').status, 0)
})

test('diary show distinguishes an invalid ledger from zero activity and still shows other sections', t => {
  const { dsh, data, run } = diary(t, '2024-04-01T10:00:00Z')
  fs.writeFileSync(path.join(dsh, 'whale-log.jsonl'), '{"at":"2024-04-01T10:00:00Z","kind":"unrelated-event"}\n')
  for (const raw of ['{broken-test-marker', '{}', '{"log":{}}', '{"log":[null]}', '{"log":[{"at":"not-a-date"}]}']) {
    fs.writeFileSync(path.join(data, 'quota.json'), raw)
    const result = run('show')
    assert.equal(result.status, 1)
    assert.match(result.stderr, /quota\.json/)
    assert.doesNotMatch(result.stdout + result.stderr, /broken-test-marker/)
    assert.doesNotMatch(result.stdout, /还没有发言记录|今天一条都没发|共 0 条/)
    assert.match(result.stdout, /unrelated-event/)
  }
})

test('diary skips damaged event lines without echoing raw data or hiding valid neighbors', t => {
  const { dsh, run } = diary(t, '2024-04-01T10:00:00Z')
  const event = kind => JSON.stringify({ at: '2024-04-01T10:00:00Z', kind })
  fs.writeFileSync(path.join(dsh, 'whale-log.jsonl'), [
    event('first-event'), '{broken-test-marker', 'null', '{"kind":"bad-time","at":null}', event('last-event'),
  ].join('\r\n') + '\r\n')
  for (const cmd of ['show', 'tail']) {
    const result = run(cmd)
    assert.equal(result.status, 1)
    assert.match(result.stdout, /first-event/); assert.match(result.stdout, /last-event/)
    assert.match(result.stderr, /whale-log\.jsonl.*3/)
    assert.doesNotMatch(result.stdout + result.stderr, /broken-test-marker|bad-time|undefined/)
  }
  // Old damaged records outside the requested window are not part of this tail.
  const one = run('tail', '--n', '1')
  assert.equal(one.status, 0, one.stderr); assert.equal(one.stderr, '')
  assert.match(one.stdout, /last-event/); assert.doesNotMatch(one.stdout, /first-event/)
})
