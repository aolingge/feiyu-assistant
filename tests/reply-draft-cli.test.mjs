import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const cli = fileURLToPath(new URL('../tools/bili.mjs', import.meta.url))
const add = ['add', '--oid', '10', '--root', '20', '--parent', '9007199254740993', '--message', ' local fixture ']
const original = { version: 7, items: [{ id: 'existing', parent: '2', message: 'synthetic original', extra: 'preserve' }] }

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'reply-draft-cli-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const data = path.join(home, '.bili-ai'), dsh = path.join(home, '.dsh')
  fs.mkdirSync(data); fs.mkdirSync(dsh)
  const config = path.join(dsh, 'bili-whale.config.json')
  fs.writeFileSync(config, JSON.stringify({ notify: { type: 'none' } }))
  const file = path.join(data, 'pending-replies.json')
  const env = { ...process.env, HOME: home, USERPROFILE: home, DSH_HOME: dsh, DSH_NODE: process.execPath, BILI_WHALE_CONFIG: config }
  const args = (...rest) => [cli, 'reply-draft', ...rest]
  const run = (rest, extra = {}) => {
    const r = spawnSync(process.execPath, args(...rest), { env: { ...env, ...extra }, encoding: 'utf8', timeout: 10000 })
    assert.ifError(r.error)
    return r
  }
  const preload = (source) => {
    const script = path.join(home, 'preload.mjs')
    fs.writeFileSync(script, source)
    return { NODE_OPTIONS: '--import=' + pathToFileURL(script).href, DRAFT_TEST_FILE: file }
  }
  return { home, data, file, env, args, run, preload }
}

test('absent draft queue is empty; edits preserve existing fields, exact IDs and duplicate handling', t => {
  const f = fixture(t)
  const empty = f.run(['list', '--json'])
  assert.equal(empty.status, 0, empty.stderr); assert.deepEqual(JSON.parse(empty.stdout), { items: [] })
  assert.equal(fs.existsSync(f.file), false)
  fs.writeFileSync(f.file, JSON.stringify(original))
  const added = f.run(add)
  assert.equal(added.status, 0, added.stderr)
  const duplicate = f.run(add)
  assert.equal(duplicate.status, 0, duplicate.stderr)
  const db = JSON.parse(fs.readFileSync(f.file, 'utf8'))
  assert.equal(db.items.length, 2); assert.equal(db.version, original.version); assert.deepEqual(db.items[0], original.items[0])
  assert.equal(db.items[1].parent, '9007199254740993'); assert.equal(db.items[1].message, 'local fixture')
  const show = f.run(['show', db.items[1].id, '--json'])
  assert.equal(show.status, 0, show.stderr); assert.deepEqual(JSON.parse(show.stdout), db.items[1])
  const taken = f.run(['take', db.items[1].id])
  assert.equal(taken.status, 0, taken.stderr); assert.deepEqual(JSON.parse(taken.stdout), db.items[1])
  assert.deepEqual(JSON.parse(fs.readFileSync(f.file, 'utf8')), original)
})

test('corrupt draft queues are never returned as empty or replaced, and diagnostics omit stored content', t => {
  const f = fixture(t)
  for (const raw of ['{"marker":"synthetic-private-marker","items":[', '{"items":"synthetic-private-marker"}', '{"items":[null]}', '{"items":[{"id":"x","message":null}]}']) {
    fs.writeFileSync(f.file, raw)
    for (const op of [['list', '--json'], add, ['drop', 'x'], ['take', 'x']]) {
      const r = f.run(op)
      assert.notEqual(r.status, 0, JSON.stringify(op)); assert.equal(r.stdout, '')
      assert.match(r.stderr, /队列/); assert.doesNotMatch(r.stderr, /synthetic-private-marker/)
      assert.equal(fs.readFileSync(f.file, 'utf8'), raw)
    }
  }
})

test('a failed draft write leaves both the previous queue and its directory intact', t => {
  const f = fixture(t)
  const raw = JSON.stringify(original)
  fs.writeFileSync(f.file, raw)
  // Simulate an interrupted write (including a partial prefix) only for this fixture.
  const extra = f.preload("import fs from 'node:fs';\n" +
    "const orig = fs.writeFileSync.bind(fs), target = process.env.DRAFT_TEST_FILE;\n" +
    "fs.writeFileSync = (name, value, ...opts) => {\n" +
    "  if (typeof name === 'string' && (name === target || name.startsWith(target + '.'))) {\n" +
    "    orig(name, String(value).slice(0, 3), ...opts); throw Object.assign(new Error('synthetic write failure'), {code:'ENOSPC'});\n" +
    "  }\n  return orig(name, value, ...opts);\n};\n")
  const r = f.run(['take', 'existing'], extra)
  assert.notEqual(r.status, 0); assert.equal(r.stdout, '')
  assert.equal(fs.readFileSync(f.file, 'utf8'), raw)
  assert.deepEqual(fs.readdirSync(f.data), ['pending-replies.json'])
})

test('missing flag values or blank required values never create a draft', t => {
  const f = fixture(t)
  for (const key of ['--oid', '--root', '--parent', '--message']) {
    const n = add.indexOf(key) + 1
    for (const replacement of [[], ['   ']]) {
      const argv = [...add]
      argv.splice(n, 1, ...replacement)
      const r = f.run(argv)
      assert.equal(r.status, 2, key + ': ' + r.stdout + r.stderr); assert.match(r.stderr, new RegExp(key))
      assert.equal(fs.existsSync(f.file), false)
    }
  }
  for (const flag of ['--who', '--src', '--bvid']) {
    const r = f.run([...add, flag])
    assert.equal(r.status, 2); assert.match(r.stderr, new RegExp(flag)); assert.equal(fs.existsSync(f.file), false)
  }
})

test('overlapping real CLI takes cannot both receive the same pending draft', async t => {
  const f = fixture(t)
  fs.writeFileSync(f.file, JSON.stringify(original))
  const ready = path.join(f.home, 'reader-ready'), go = path.join(f.home, 'resume-reader')
  const extra = f.preload("import fs from 'node:fs';\n" +
    "const read = fs.readFileSync.bind(fs), target = process.env.DRAFT_TEST_FILE, wait = new Int32Array(new SharedArrayBuffer(4));\n" +
    "fs.readFileSync = (name, ...args) => {const result = read(name, ...args);\n" +
    "  if (name === target) {fs.writeFileSync(process.env.TEST_READY, 'ready'); const end = Date.now() + 15000;\n" +
    "    while (!fs.existsSync(process.env.TEST_GO)) {if (Date.now() > end) throw new Error('test barrier timed out'); Atomics.wait(wait, 0, 0, 10);}\n" +
    "  }\n  return result;\n};\n")
  const child = spawn(process.execPath, f.args('take', 'existing'), { env: { ...f.env, ...extra, TEST_READY: ready, TEST_GO: go }, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = '', stderr = ''
  child.stdout.setEncoding('utf8').on('data', s => { stdout += s })
  child.stderr.setEncoding('utf8').on('data', s => { stderr += s })
  const done = new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) })
  let other
  try {
    const end = Date.now() + 8000
    while (!fs.existsSync(ready)) { if (Date.now() > end) throw Error('first take did not reach fixture'); await sleep(15) }
    other = f.run(['take', 'existing'])
  } finally { fs.writeFileSync(go, 'go'); await done }
  assert.equal(await done, 0, stderr); assert.deepEqual(JSON.parse(stdout), original.items[0])
  assert.notEqual(other.status, 0); assert.equal(other.stdout, '')
  assert.deepEqual(JSON.parse(fs.readFileSync(f.file, 'utf8')).items, [])
})
