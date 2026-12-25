// 「她的一天」—— 让主人看得见她做了什么（可见性层，2026-10-14 主人问"我怎么知道她做了什么"）
//
// 用法:
//   node diary.mjs show [--days 1]      人读摘要：今天看了什么 / 想了什么 / 发了什么 / 额度还剩多少
//   node diary.mjs log <kind> [--target X] [--note "…"]   记一条结构化事件到 ~/.dsh/whale-log.jsonl
//   node diary.mjs tail [--n 20]        最近的结构化事件
//
// 三个数据源（各司其职）：
//   ~/.dsh/whale-diary.md      叙事（她自己的话：看过的、想法池、谁回过她）—— 给人读
//   ~/.bili-ai/quota.json      发言账（每条对外发言，含"自主/主人授权"标记）—— 给闸门与审计用
//   ~/.dsh/whale-log.jsonl     事件流（看/想/发/被回… 结构化）—— 给程序与其他端用
//
// 关键约定（写进 AGENTS.md）：**自主发言之后必须主动通知主人**（notify_wechat），
// 因为"她自己决定的对外动作"必须让主人事后可见 —— 这是 B 档能成立的前提。
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../lib/config.mjs'
import { dshPath } from '../lib/paths.mjs'


const argv = process.argv.slice(2)
// 设置页的「日记总开关」真的生效（2026-10-18 修）：关掉就什么都不记
if (config().diary?.enabled === false) { console.log('（日记总开关关着 —— 这次不记）'); process.exit(0) }
const cmd = argv[0]
const opt = {}
for (let i = 1; i < argv.length; i += 1) {
  if (argv[i].startsWith('--')) opt[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') ? true : argv[++i] ?? true
  else if (!opt._a) opt._a = argv[i]
}
const HOME = (process.env.USERPROFILE || process.env.HOME || '/')
const DIARY = dshPath('whale-diary.md')
const QUOTA = path.join(HOME, '.bili-ai', 'quota.json')
const LOG = dshPath('whale-log.jsonl')
const dayOf = date => date.toLocaleDateString('sv-SE')
const pad2 = n => String(n).padStart(2, '0')
function localStamp(iso) {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? `${dayOf(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : ''
}
function countOption(name, fallback, min) {
  const value = opt[name]
  if (value === undefined) return fallback
  const n = Number(value)
  if (typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(n) && n >= min) return n
  console.error(`--${name} 必须是${min === 0 ? '非负' : '正'}整数`)
  process.exit(2)
}

// ENOENT is a normal first run. A read/parse failure leaves the report incomplete.
let incomplete = false
function problem(message) {
  incomplete = true
  console.error(message)
}
function readOptional(file) {
  try { return fs.readFileSync(file, 'utf8') }
  catch (error) {
    if (error.code === 'ENOENT') return undefined
    problem(`无法读取 ${path.basename(file)}，该部分数据不可用。`)
    return null
  }
}
function hasTimestamp(row) {
  const at = row?.at
  return (typeof at === 'string' || typeof at === 'number') && Number.isFinite(new Date(at).getTime())
}
function printRecentEvents(limit, empty, format) {
  const text = readOptional(LOG)
  if (text === null) return
  const lines = (text ?? '').split(/\r?\n/).filter(line => line.trim())
  if (!lines.length) { console.log(empty); return }
  let skipped = 0
  for (const line of lines.slice(-limit)) {
    try {
      const row = JSON.parse(line)
      if (!hasTimestamp(row) || typeof row.kind !== 'string' || !row.kind.trim()) { skipped++; continue }
      console.log(format(row))
    } catch { skipped++ }
  }
  if (skipped) problem(`whale-log.jsonl：已跳过 ${skipped} 条无效事件；其余可读事件照常显示。`)
}
function printQuota(today) {
  const text = readOptional(QUOTA)
  if (text === null) return
  if (text === undefined) { console.log('  （还没有发言记录 —— 发第一条时 `quota record` 会自动建 quota.json）✓'); return }
  try {
    const q = JSON.parse(text)
    // An undated entry might belong to today; an exact total cannot be inferred.
    if (!Array.isArray(q?.log) || !q.log.every(hasTimestamp)) throw new TypeError('invalid ledger')
    const todayLog = q.log.filter(x => dayOf(new Date(x.at)) === today)
    const auto = todayLog.filter(x => x.auto).length
    const dailyCap = Number(q.daily ?? q.shareDaily ?? 0)
    const details = todayLog.map(x => `  · ${localStamp(x.at).slice(-5)}  ${x.type ?? ''}${x.auto ? '（自主）' : ''}  ${x.target ?? ''}  ${x.note ?? ''}`)
    console.log(`  共 ${todayLog.length} 条（自主 ${auto}${dailyCap ? '/' + dailyCap : ''}，主人授权 ${todayLog.length - auto}）` + (dailyCap ? '' : ' · 自主发言不设条数上限 ✓'))
    for (const detail of details) console.log(detail)
    if (!todayLog.length) console.log('  （今天一条都没发）✓')
  } catch { problem('quota.json 中的发言记录格式无效，无法确认今天的总数。') }
}

if (cmd === 'log') {
  const kind = opt._a ?? 'event'
  fs.mkdirSync(path.dirname(LOG), { recursive: true })
  fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), kind, target: opt.target ?? null, note: opt.note ?? null }) + '\n')
  console.log(`已记：${kind}${opt.target ? ' → ' + opt.target : ''}`)
  process.exit(0)
}

if (cmd === 'tail') {
  const n = countOption('n', 20, 0)
  if (n === 0) process.exit(0)
  printRecentEvents(n, '（还没有事件记录）', e => `  ${localStamp(e.at)}  ${e.kind}  ${e.target ?? ''}  ${e.note ?? ''}`)
  process.exit(incomplete ? 1 : 0)
}

if (cmd === 'show' || !cmd) {
  const days = countOption('days', 1, 1)
  const now = new Date(), today = dayOf(now), first = new Date(now.getTime())
  // Calendar days can have 23 or 25 hours across a daylight-saving transition.
  first.setDate(first.getDate() - (days - 1))
  if (!Number.isFinite(first.getTime())) { console.error('--days 超出支持的日期范围'); process.exit(2) }
  const since = dayOf(first)
  const title = config().persona?.diaryTitle ?? '今日摘要'
  console.log(`════════ ${title}（${since} ~ ${today}）════════\n`)

  // ① 叙事部分：解析日记
  const text = readOptional(DIARY)
  if (text === undefined) console.log(`（读不到日记 ${DIARY}）`)
  if (text) {
    const sections = {}
    let cur = null
    for (const line of text.split(/\r?\n/)) {
      const h = line.match(/^##\s+(.+)$/)
      if (h) { cur = h[1].trim(); sections[cur] = []; continue }
      if (cur) sections[cur].push(line)
    }
    // 看过的：表格里日期匹配的
    const seenKey = Object.keys(sections).find((k) => k.includes('看过')) ?? ''
    const rows = (sections[seenKey] ?? []).filter((l) => l.startsWith('|') && !/^\|\s*-+/.test(l) && !l.includes('| 时间 |'))
    const hit = rows.filter(r => {const date=r.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];return date && date>=since && date<=today})
    console.log(`【看过 ${hit.length} 条】`)
    for (const r of hit) {
      const c = r.replace(/^\s*\||\|\s*$/g,'').split('|').map(s=>s.trim())
      console.log(`  · ${c[2] ?? c[0]}  ${String(c[3] ?? '').slice(0, 46)}`)
      if (c[4]) console.log(`      她的想法：${String(c[4]).slice(0, 120)}`)
    }
    // 想法池
    const wantKey = Object.keys(sections).find((k) => k.includes('想说')) ?? ''
    const wants = (sections[wantKey] ?? []).filter((l) => l.trim().startsWith('-') && !/^-\s*（空/.test(l.trim()))
    console.log(`\n【想说但还没说 ${wants.length} 条】`)
    for (const w of wants) console.log('  ' + w.trim().replace(/^-\s*/, '  · ').slice(0, 150))
  }

  // ② 发言账（她真的对外说了什么）
  console.log('\n【对外发言（今天）】')
  printQuota(today)

  // ③ 事件流
  console.log('\n【最近事件】')
  printRecentEvents(6, '  （还没有事件记录 —— `diary log` 会往这里写）', e => `  · ${localStamp(e.at).slice(5)}  ${e.kind}  ${e.target ?? ''}  ${e.note ?? ''}`)
  console.log('\n（她是主动来找你的：自主发言后必须 notify_wechat —— 见 AGENTS.md「日子」一节）')
  process.exit(incomplete ? 1 : 0)
}

console.log('用法: node diary.mjs show [--days 1] | log <kind> [--target X] [--note "…"] | tail [--n 20]')
