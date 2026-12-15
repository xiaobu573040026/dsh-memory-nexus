#!/usr/bin/env node
/*
 * 中文思考 A/B 基准脚手架（3.91.0，2026-12-15）。
 *
 * 为什么要有它：audit G6 说「省 token 不降智」全仓库没有证据 —— 只有 40 条判据单测与
 * zh-events 次数。这个脚本把「中 / 英提示 × 固定题集」跑成可对比的表：准确率、
 * reasoning 汉字占比、prompt / completion / reasoning tokens、耗时。
 *
 * 它只负责「跑 + 记账」，不带任何模型权重，也不自动改代码。
 *
 * 用法：
 *   node scripts/zh-ab-bench.mjs --dry-run --prompts docs/zh-ab-prompts.example.jsonl
 *   OPENAI_API_KEY=... node scripts/zh-ab-bench.mjs \
 *     --base-url http://127.0.0.1:7863/v1 --model cn:deepseek-v4.1-flash \
 *     --prompts docs/zh-ab-prompts.example.jsonl --out work/tmp/zh-ab.json
 *
 * assignments：A=无系统提示（默认），B=加 ZH_THINKING_RULES（我们的静态段）。
 * 想比「每轮提醒」就加 C：--assignments-file 里写 { name, system, temperature }。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ZH_THINKING_RULES } from '../lib/core/zh-prompt.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** 统一比较口径：去空白、去首尾、小写。 */
export function normalizeAnswer(s) {
  return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ')
}

/** 判分：完全一致 → 1；选项题取首个 A–D 字母；否则「包含」→ 1；没有 expected → null（不计分）。 */
export function scoreAnswer(predicted, expected) {
  const e = normalizeAnswer(expected)
  if (!e) return null
  const p = normalizeAnswer(predicted)
  if (!p) return 0
  if (p === e) return 1
  if (/^[a-d]$/.test(e)) {
    const m = p.match(/\b([a-d])\b/)
    return m ? (m[1] === e ? 1 : 0) : 0
  }
  return p.includes(e) ? 1 : 0
}

/** 题集 JSONL：每行 {id, prompt, expected?}；# 开头与空行忽略。 */
export function parsePromptFile(text) {
  const out = []
  const lines = String(text || '').split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const j = JSON.parse(line)
    out.push({ id: String(j.id == null ? out.length + 1 : j.id), prompt: String(j.prompt || ''), expected: j.expected == null ? '' : String(j.expected) })
  }
  return out
}

/** 统计 reasoning / answer 的汉字占比。
 * 注意：不用 analyze().latinLetters —— 那个基于 stripNoise（会剥掉 abc/代码/路径），
 * 会让「中文中文中文abc」算成 100%。这里按 raw 的汉字 vs 拉丁字母算，口径可复现。 */
export function zhRatio(text) {
  const raw = String(text || '')
  const han = (raw.match(/[\u4e00-\u9fff]/g) || []).length
  const latin = (raw.match(/[A-Za-z]/g) || []).length
  const tot = han + latin
  return tot ? Math.round((han / tot) * 100) : null
}

/** 按 assignment 汇总：准确率、平均 token、平均耗时、平均汉字占比。 */
export function summarize(rows) {
  const groups = new Map()
  for (const r of rows || []) {
    const k = String(r.assignment || 'A')
    if (!groups.has(k)) groups.set(k, { assignment: k, n: 0, scored: 0, correct: 0, promptTokens: 0, completionTokens: 0, reasoningTokens: 0, elapsedMs: 0, zhSum: 0, zhN: 0 })
    const g = groups.get(k)
    g.n += 1
    if (r.score === 0 || r.score === 1) { g.scored += 1; g.correct += r.score }
    g.promptTokens += Number(r.promptTokens) || 0
    g.completionTokens += Number(r.completionTokens) || 0
    g.reasoningTokens += Number(r.reasoningTokens) || 0
    g.elapsedMs += Number(r.elapsedMs) || 0
    if (r.zhRatio != null) { g.zhSum += r.zhRatio; g.zhN += 1 }
  }
  const out = []
  for (const g of groups.values()) {
    out.push({
      assignment: g.assignment,
      n: g.n,
      scored: g.scored,
      accuracy: g.scored ? Math.round((g.correct / g.scored) * 1000) / 10 : null,
      avgPromptTokens: g.n ? Math.round(g.promptTokens / g.n) : 0,
      avgCompletionTokens: g.n ? Math.round(g.completionTokens / g.n) : 0,
      avgReasoningTokens: g.n ? Math.round(g.reasoningTokens / g.n) : 0,
      avgElapsedMs: g.n ? Math.round(g.elapsedMs / g.n) : 0,
      zhRatioAvg: g.zhN ? Math.round(g.zhSum / g.zhN) : null,
    })
  }
  return out
}

/** 一张表的 Markdown。 */
export function toMarkdown(summary) {
  const head = '| assignment | n | accuracy% | avgPrompt | avgCompletion | avgReasoning | avgMs | 汉字占比% |'
  const sep = '|---|---|---|---|---|---|---|---|'
  const rows = (summary || []).map((s) => '| ' + [s.assignment, s.n, s.accuracy == null ? '—' : s.accuracy, s.avgPromptTokens, s.avgCompletionTokens, s.avgReasoningTokens, s.avgElapsedMs, s.zhRatioAvg == null ? '—' : s.zhRatioAvg].join(' | ') + ' |')
  return [head, sep].concat(rows).join('\n')
}

export const DEFAULT_ASSIGNMENTS = [
  { name: 'A', system: '' },
  { name: 'B', system: ZH_THINKING_RULES },
]

function argOf(argv, name, dflt) {
  const i = argv.indexOf(name)
  if (i >= 0 && i + 1 < argv.length) return argv[i + 1]
  return dflt
}

async function callChat({ baseUrl, apiKey, model, system, prompt, timeoutMs, fetchImpl }) {
  const f = fetchImpl || globalThis.fetch
  const url = String(baseUrl).replace(/\/$/, '') + '/chat/completions'
  const messages = []
  if (system) messages.push({ role: 'system', content: system })
  messages.push({ role: 'user', content: prompt })
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 120000)
  try {
    const res = await f(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (apiKey || '') }, body: JSON.stringify({ model, messages, temperature: 0 }), signal: ctrl.signal })
    const txt = await res.text()
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + txt.slice(0, 200))
    const j = JSON.parse(txt)
    const msg = (j.choices && j.choices[0] && j.choices[0].message) || {}
    const usage = j.usage || {}
    const det = usage.completion_tokens_details || {}
    return { answer: String(msg.content || ''), reasoning: String(msg.reasoning_content || msg.reasoning || ''), promptTokens: usage.prompt_tokens || 0, completionTokens: usage.completion_tokens || 0, reasoningTokens: det.reasoning_tokens || 0 }
  } finally {
    clearTimeout(timer)
  }
}

export async function runBench(opts) {
  const prompts = opts.prompts || []
  const assignments = opts.assignments || DEFAULT_ASSIGNMENTS
  const rows = []
  for (const a of assignments) {
    for (const p of prompts) {
      const t0 = Date.now()
      const r = await callChat({
        baseUrl: opts.baseUrl, apiKey: opts.apiKey, model: opts.model,
        system: a.system || '', prompt: p.prompt, timeoutMs: opts.timeoutMs, fetchImpl: opts.fetchImpl,
      })
      rows.push({
        assignment: a.name, id: p.id,
        score: scoreAnswer(r.answer, p.expected),
        answer: r.answer.slice(0, 400),
        /* 2026-12-15（audit-zh）：原来 reasoning 为空时把 answer 当 reasoning 算 zhRatio —— 口径错。这里只统计 reasoning，answer 另存 answerZhRatio。 */
        zhRatio: r.reasoning ? zhRatio(r.reasoning) : null,
        answerZhRatio: zhRatio(r.answer),
        promptTokens: r.promptTokens, completionTokens: r.completionTokens, reasoningTokens: r.reasoningTokens,
        elapsedMs: Date.now() - t0,
      })
    }
  }
  return rows
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--help') || argv.includes('-h')) { console.log('usage: zh-ab-bench.mjs --base-url URL --model ID --prompts FILE [--api-key K] [--out FILE] [--dry-run]'); process.exit(0) }
  const promptsFile = argOf(argv, '--prompts', 'docs/zh-ab-prompts.example.jsonl')
  let prompts = parsePromptFile(fs.existsSync(promptsFile) ? fs.readFileSync(promptsFile, 'utf8') : '')
  if (!prompts.length) { console.error('题集为空（' + promptsFile + '）；给一个 JSONL 再跑'); process.exit(2) }
  const dry = argv.includes('--dry-run')
  if (dry) { console.log('DRY-RUN: assignments=' + JSON.stringify(DEFAULT_ASSIGNMENTS.map((a) => a.name)) + ' prompts=' + prompts.length + ' → 将发 ' + (prompts.length * DEFAULT_ASSIGNMENTS.length) + ' 个 chat/completions 请求'); return }
  const baseUrl = argOf(argv, '--base-url', process.env.OPENAI_BASE_URL || 'http://127.0.0.1:7863/v1')
  const apiKey = argOf(argv, '--api-key', process.env.OPENAI_API_KEY || process.env.WORKBUDDY_CN_API_KEY || '')
  const model = argOf(argv, '--model', process.env.DSH_AB_MODEL || '')
  if (!model) { console.error('缺 --model（或 DSH_AB_MODEL）'); process.exit(2) }
  if (!apiKey) { console.error('缺 --api-key（或 OPENAI_API_KEY / WORKBUDDY_CN_API_KEY）；本机网关需要 key'); process.exit(2) }
  const rows = await runBench({ baseUrl, apiKey, model, prompts, assignments: DEFAULT_ASSIGNMENTS })
  const summary = summarize(rows)
  console.log(toMarkdown(summary))
  const out = argOf(argv, '--out', '')
  if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify({ when: new Date().toISOString(), model, rows, summary }, null, 2) + '\n', 'utf8'); console.log('wrote ' + out) }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) { main().catch((e) => { console.error(e && e.stack || String(e)); process.exit(1) }) }
