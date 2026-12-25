// Local-only result cache; never sends a message or calls a model.
import fs from 'node:fs'
import { dshPath } from '../lib/paths.mjs'
import { loadMaterial, loadResult, storeResult } from '../lib/video-evidence.mjs'
// Keep valid body text (including a leading BOM) unchanged; never normalize bad
// bytes into U+FFFD, which could alias a scope or overwrite a good cached result.
function readUtf8(file, label) {
  const bytes = fs.readFileSync(file)
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { throw new Error(label + '不是有效的 UTF-8 文本') }
}

const [action, materialKey, scopeFile, textFile] = process.argv.slice(2)
try {
  const root = dshPath('video-evidence')
  if (!['show','record'].includes(action) || !materialKey || !scopeFile) throw new Error('用法: video-cache show|record <材料key> <scope.json> [正文.txt]')
  if (fs.statSync(scopeFile).size > 65536) throw new Error('scope文件过大')
  const json = readUtf8(scopeFile, 'scope 文件').replace(/^\uFEFF/, '')
  let scope
  try { scope = JSON.parse(json) }
  catch { throw new Error('scope 文件不是有效的 JSON') }
  if (!loadMaterial(root, materialKey)) throw new Error('字幕材料缺失、损坏或超过24小时；请先重新获取依据')
  if (action === 'show') {
    const cached = loadResult(root, materialKey, scope)
    console.log(JSON.stringify(cached ? { found: true, ...cached } : { found: false, reason: '该人格/会话/模型版本没有匹配结果' }))
  } else {
    if (!textFile || fs.statSync(textFile).size > 1024 * 1024) throw new Error('需要1MiB以内正文文件')
    const key = storeResult(root, materialKey, scope, readUtf8(textFile, '正文文件'))
    console.log(JSON.stringify({ key, stored: true, delivered: false }))
  }
} catch (error) { console.error(error.message); process.exitCode = 2 }
