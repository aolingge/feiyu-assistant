import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { acquireProcessLock } from './process-lock.mjs'

// A missing queue is a fresh profile. Any other read or format error must
// stop a mutation, not turn a recoverable file into an empty queue.
export function readDraftQueue(file) {
  let raw
  try { raw = fs.readFileSync(file, 'utf8') }
  catch (error) {
    if (error.code === 'ENOENT') return { items: [] }
    throw new Error('无法读取待审队列；原文件未修改。')
  }
  let queue
  try { queue = JSON.parse(raw) } catch {}
  if (!Array.isArray(queue?.items) || !queue.items.every(item =>
    item && typeof item.id === 'string' && typeof item.message === 'string')) {
    throw new Error('待审队列格式损坏；请检查 pending-replies.json，原文件未修改。')
  }
  return queue
}

function save(file, queue) {
  const temp = file + '.' + randomUUID() + '.tmp'
  let created = false
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(temp, JSON.stringify(queue, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    created = true
    fs.renameSync(temp, file)
  } catch (error) {
    // A partial write may already have created our temp file. Do not remove
    // someone else's file in the unlikely event that exclusive creation failed.
    if (created || error.code !== 'EEXIST') {
      try { fs.unlinkSync(temp) } catch {}
    }
    throw new Error('未能保存待审队列；原文件未修改，请检查磁盘后重试。')
  }
}

// The lock covers read, decision and atomic replacement, never notification
// or delivery. OS-managed locks are also released if the CLI is interrupted.
export async function editDraftQueue(file, edit) {
  let release
  for (let attempt = 0; ; attempt++) {
    try { release = await acquireProcessLock(file); break }
    catch (error) {
      if (error.cause?.code !== 'EADDRINUSE' || attempt >= 5) {
        throw new Error('待审队列正忙或无法加锁；未做更改，请稍后重试。')
      }
      await sleep(10 * 2 ** attempt)
    }
  }
  try {
    const queue = readDraftQueue(file)
    const item = edit(queue)
    if (item) save(file, queue)
    return item
  } finally { await release() }
}
