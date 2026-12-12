/**
 * @nbzr66/dsh-fetch-penalty
 *
 * 给发往大模型网关的请求体补上 frequency_penalty / presence_penalty。
 *
 * 为什么要有它：pi-ai 造请求体时只透传 temperature
 * （@earendil-works/pi-ai/dist/api/openai-completions.js 的 buildParams），
 * 而 frequency_penalty 是压「重复退化」最直接的那个旋钮 —— 鱼在长上下文里
 * 会把「好。做。」这类占位词刷几十遍，就是重复退化。
 *
 * 为什么不在 pi-ai 里改：它在 app.asar 里，改本体等于重打包 209 MB 的 asar，
 * 升级还会被覆盖。它的请求走 openai SDK，SDK 没指定 fetch 就落到全局 fetch，
 * 所以在这里包一层最轻。
 *
 * 安全底线：
 *   1. 任何异常都 return 原生 fetch，绝不让网络断
 *   2. 先存原生再动
 *   3. 只拦白名单域名 + /chat/completions，其余原样放行
 *   4. 能一键还原
 */

import fs from 'node:fs'

/** 默认白名单：换成你自己的 provider 域名，逗号分隔 */
const DEFAULT_HOSTS = [
  'maas.qianwenaiapi.com',
  'api.deepseek.com',
  'dashscope.aliyuncs.com',
  'dashscope-intl.aliyuncs.com',
].join(', ')

const HOSTS = [
  'maas.qianwenaiapi.com',
  'api.deepseek.com',
  'dashscope.aliyuncs.com',
  'dashscope-intl.aliyuncs.com',
]

// presence_penalty 故意不加：它催「说新内容」，写代码最伤的正是它（结构本来就该重复）。
// frequency_penalty 也从 0.5 降到 0.25 —— 够压占位词，不至于把正常重复也压平。
const DEFAULTS = { frequency_penalty: 0.25 }

// 排查看的：前 30 条写进文件，之后就不写了，免得日志无限涨
const LOG_FILE = 'E:/dsh-home/fetch-penalty.log'
let logCount = 0
function trace(msg) {
  try {
    if (logCount >= 30) return
    logCount++
    fs.appendFileSync(LOG_FILE, '[' + new Date().toISOString() + '] ' + msg + '\n', 'utf8')
  } catch {
    /* 写不进日志不影响主流程 */
  }
}

export function installFetchPenalty(opts = {}) {
  const originalFetch = globalThis.fetch
  if (typeof originalFetch !== 'function') {
    return { ok: false, reason: '当前环境没有 globalThis.fetch' }
  }
  if (originalFetch.__penaltyPatched) {
    return { ok: false, reason: '已经打过了' }
  }

  const extra = { ...DEFAULTS, ...(opts.extra || {}) }
  const hosts = opts.hosts || HOSTS
  const onlyChat = opts.onlyChatCompletions !== false

  const patched = async function penaltyFetch(input, init) {
    let url = ''
    try {
      url = typeof input === 'string' ? input : (input && input.url) || ''
    } catch {
      return originalFetch(input, init)
    }

    try {
      if (!hosts.some((h) => url.includes(h))) return originalFetch(input, init)
      if (onlyChat && !url.includes('/chat/completions')) {
        trace('域名对上了但不是 chat/completions：' + url.slice(0, 120))
        return originalFetch(input, init)
      }
      if (!init || typeof init.body !== 'string') {
        trace('域名对上了但 body 不是字符串：' + url.slice(0, 120))
        return originalFetch(input, init)
      }

      let body
      try {
        body = JSON.parse(init.body)
      } catch {
        return originalFetch(input, init)
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return originalFetch(input, init)

      for (const [k, v] of Object.entries(extra)) {
        if (typeof v === 'number' && Number.isFinite(v)) body[k] = v
      }
      trace('改到了：' + url.slice(0, 100) + '  加了 ' + JSON.stringify(extra))

      return await originalFetch(input, { ...init, body: JSON.stringify(body) })
    } catch {
      return originalFetch(input, init)
    }
  }

  patched.__penaltyPatched = true
  patched.__penaltyOriginal = originalFetch
  patched.__penaltyExtra = extra

  globalThis.fetch = patched
  return { ok: true, extra }
}

export function uninstallFetchPenalty() {
  const cur = globalThis.fetch
  if (!cur || !cur.__penaltyPatched || typeof cur.__penaltyOriginal !== 'function') return false
  globalThis.fetch = cur.__penaltyOriginal
  return true
}

export function isFetchPenaltyInstalled() {
  const cur = globalThis.fetch
  return Boolean(cur && cur.__penaltyPatched)
}

/** DSH 插件入口：apply 时装上，卸载时还原 */
export function apply(ctx, config) {
  const cfg = config || {}
  if (cfg.enabled === false) {
    trace('开关是关的，跳过')
    return
  }
  const hosts = String(cfg.hosts || DEFAULT_HOSTS)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const extra = {}
  const fp = Number(cfg.frequencyPenalty)
  const pp = Number(cfg.presencePenalty)
  if (Number.isFinite(fp) && fp > 0) extra.frequency_penalty = fp
  if (Number.isFinite(pp) && pp > 0) extra.presence_penalty = pp
  if (!Object.keys(extra).length) {
    trace('两个惩罚参数都是 0，没东西可加，跳过')
    return
  }

  const r = installFetchPenalty({ hosts, extra, onlyChatCompletions: cfg.onlyChatCompletions !== false })
  trace(r.ok ? '装上：' + JSON.stringify(r.extra) : '没装：' + r.reason)
  try {
    console.log('[fetch-penalty] ' + (r.ok ? '装上：' + JSON.stringify(r.extra) : '没装：' + r.reason))
  } catch {
    /* 日志失败不影响主流程 */
  }
  try {
    ctx.effect(
      () => () => {
        uninstallFetchPenalty()
      },
      'fetch-penalty: restore global fetch on dispose',
    )
  } catch {
    /* 没有 effect 也不影响 */
  }
}

export const name = 'fetch-penalty'