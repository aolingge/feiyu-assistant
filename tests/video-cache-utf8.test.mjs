import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildMaterial, storeMaterial } from '../tools/lib/video-evidence.mjs'

const cli = fileURLToPath(new URL('../tools/commands/video-cache.mjs', import.meta.url))
const scope = { personaRevision: 'synth-1', sessionScope: '例-\uFFFD', modelVersion: 'mock-1' }

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-cache-utf8-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const data = path.join(dir, 'data'), root = path.join(data, 'video-evidence')
  const material = buildMaterial({ bvid: 'BV0000000000', cid: '1', duration: 10 })
  storeMaterial(root, material)
  const scopeFile = path.join(dir, 'scope.json'), textFile = path.join(dir, 'body.txt')
  fs.writeFileSync(scopeFile, JSON.stringify(scope))
  fs.writeFileSync(textFile, 'original synthetic result')
  const run = (action) => spawnSync(process.execPath, [cli, action, material.key, scopeFile, ...(action === 'record' ? [textFile] : [])], {
    env: { ...process.env, HOME: dir, USERPROFILE: dir, DSH_HOME: data }, encoding: 'utf8', timeout: 10000,
  })
  const seed = run('record')
  assert.equal(seed.status, 0, seed.stderr)
  const { key } = JSON.parse(seed.stdout)
  const stored = () => fs.readFileSync(path.join(root, 'results', key + '.json'))
  return { run, scopeFile, textFile, key, stored }
}

test('BOM-prefixed UTF-8 scope shares a key with plain JSON; body is preserved verbatim', t => {
  const { run, scopeFile, textFile, key } = fixture(t)
  const body = '\uFEFF合成 \uFFFD 🧪\r\nzweite Zeile\n'
  fs.writeFileSync(scopeFile, '\uFEFF' + JSON.stringify(scope))
  fs.writeFileSync(textFile, body)
  const record = run('record')
  assert.equal(record.status, 0, record.stderr)
  assert.deepEqual(JSON.parse(record.stdout), { key, stored: true, delivered: false })
  for (const prefix of ['', '\uFEFF']) {
    fs.writeFileSync(scopeFile, prefix + JSON.stringify(scope))
    const show = run('show')
    assert.equal(show.status, 0, show.stderr)
    assert.equal(JSON.parse(show.stdout).text, body)
  }
})

test('malformed UTF-8 in the body cannot replace the last valid result', t => {
  const { run, textFile, stored } = fixture(t), before = stored()
  for (const invalid of [[0x80], [0xe2, 0x82], [0xff, 0xfe]]) {
    fs.writeFileSync(textFile, Buffer.concat([Buffer.from('PRIVATE-body:'), Buffer.from(invalid)]))
    const record = run('record')
    assert.equal(record.status, 2)
    assert.equal(record.stdout, '')
    assert.match(record.stderr, /UTF-8/)
    assert.doesNotMatch(record.stderr, /PRIVATE/)
    assert.deepEqual(stored(), before)
  }
})

test('invalid UTF-8 scope cannot read or overwrite a literal replacement-character scope', t => {
  const { run, scopeFile, textFile, stored } = fixture(t), before = stored()
  const [left, right] = JSON.stringify(scope).split('\uFFFD')
  fs.writeFileSync(scopeFile, Buffer.concat([Buffer.from(left), Buffer.from([0xff]), Buffer.from(right)]))
  fs.writeFileSync(textFile, 'different synthetic result')
  for (const action of ['show', 'record']) {
    const bad = run(action)
    assert.equal(bad.status, 2)
    assert.equal(bad.stdout, '')
    assert.match(bad.stderr, /UTF-8/)
    assert.deepEqual(stored(), before)
  }
})

test('scope JSON syntax remains strict and a parse error does not echo the input', t => {
  const { run, scopeFile, stored } = fixture(t), before = stored()
  fs.writeFileSync(scopeFile, 'PRIVATE-synthetic-input')
  const bad = run('record')
  assert.equal(bad.status, 2)
  assert.equal(bad.stdout, '')
  assert.match(bad.stderr, /JSON/)
  assert.doesNotMatch(bad.stderr, /PRIVATE/)
  assert.deepEqual(stored(), before)
})
