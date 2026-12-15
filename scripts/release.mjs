#!/usr/bin/env node
/*
 * 幂等发版脚本（GitHub 交付模板 v2 第 ⑩ 步，2026-12-15）。
 *
 * 以前每次发版靠手敲 gh release create —— 第 ⑩ 步要求「固化成幂等脚本，不靠记性」。
 * 这个脚本做三件事，每件都是「已存在就跳过」：
 *   tag（git tag -l 有则跳过）→ release（gh release view 有则跳过）→ 附件（已挂则跳过）
 *
 * 用法（GH_TOKEN 从环境读；本仓库习惯从 work/tmp/gh-token.txt 现读）：
 *   node scripts/release.mjs --version 3.95.0 --notes-file .tmp-release/notes-3950.md \
 *     --attach .tmp-release/dsh-toolbox-3.95.0.tgz --attach .tmp-release/docs-3950.zip
 *   node scripts/release.mjs --plan --version 3.95.0 --attach x.tgz   # 只打印计划
 */
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function parseArgs(argv) {
  const out = { attach: [], version: '', notesFile: '', title: '', plan: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--version') out.version = argv[++i] || ''
    else if (a === '--notes-file') out.notesFile = argv[++i] || ''
    else if (a === '--title') out.title = argv[++i] || ''
    else if (a === '--attach') out.attach.push(argv[++i] || '')
    else if (a === '--plan') out.plan = true
  }
  out.attach = out.attach.filter(Boolean)
  return out
}

/** 纯函数：给出当前状态 → 需要做哪几步（幂等的判定核心，有单测）。 */
export function planRelease({ version, tagExists, releaseExists, wantedAssets = [], existingAssets = [] }) {
  const tag = 'v' + version
  const steps = []
  if (!tagExists) steps.push('tag:create')
  if (!releaseExists) {
    steps.push('release:create')
    if (wantedAssets.length) steps.push('release:attach')
    return { tag, steps }
  }
  for (const f of wantedAssets) {
    const name = path.basename(f)
    if (!existingAssets.includes(name)) steps.push('release:upload:' + name)
  }
  return { tag, steps }
}

function sh(cmd) {
  return execSync(cmd, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const version = args.version || pkg.version
  if (!version) { console.error('没有版本号（package.json 也没写）'); process.exit(2) }
  const tag = 'v' + version
  const localTags = String(sh('git tag -l ' + tag)).trim().split(/\r?\n/)
  let tagExists = localTags.includes(tag)
  if (!tagExists) {
    /* 本地没有不代表远端没有：gh release create 会在远端建 tag，本地 repo 可能还没 fetch。 */
    try {
      const remote = String(sh('git ls-remote --tags origin refs/tags/' + tag)).trim()
      if (remote) { tagExists = true; console.log('tag exists on origin: ' + tag + ' (local missing)') }
    } catch { /* 无远端/网络失败：按没有处理 */ }
  }
  let existingAssets = []
  let releaseExists = false
  if (!process.env.GH_TOKEN) {
    try { sh('gh auth status') } catch { console.error('缺 GH_TOKEN，且 gh 未登录 —— 无法判断 release 状态'); process.exit(2) }
  }
  try {
    const j = JSON.parse(sh('gh release view ' + tag + ' --json assets'))
    releaseExists = true
    existingAssets = (j.assets || []).map((a) => a.name)
  } catch { releaseExists = false }
  const plan = planRelease({ version, tagExists, releaseExists, wantedAssets: args.attach, existingAssets })
  if (args.plan) { console.log(JSON.stringify(plan, null, 2)); return }
  if (!plan.steps.length) { console.log('already released: ' + tag + ' (' + existingAssets.length + ' assets)'); return }
  for (const f of args.attach) { if (!fs.existsSync(path.resolve(ROOT, f))) { console.error('附件不存在: ' + f); process.exit(2) } }
  if (!tagExists) { sh('git tag ' + tag); sh('git push origin ' + tag); console.log('tag created: ' + tag) }
  if (!releaseExists) {
    if (!args.notesFile) { console.error('缺 --notes-file'); process.exit(2) }
    const title = (args.title || tag).replace(/"/g, '\\"')
    const attach = args.attach.length ? ' ' + args.attach.map((f) => '"' + f + '"').join(' ') : ''
    sh('gh release create ' + tag + ' --title "' + title + '" --notes-file "' + args.notesFile + '" --latest' + attach)
    console.log('release created: ' + tag)
  } else {
    for (const s of plan.steps) {
      if (s.startsWith('release:upload:')) {
        const name = s.slice('release:upload:'.length)
        const f = args.attach.find((x) => path.basename(x) === name)
        sh('gh release upload ' + tag + ' "' + f + '"')
        console.log('asset uploaded: ' + name)
      }
    }
  }
  console.log(JSON.stringify({ tag, steps: plan.steps }))
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) main()
