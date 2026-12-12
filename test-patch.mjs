/**
 * 补丁自测：起一个本地 http 服务，确认
 *   1. 原生 fetch 照常
 *   2. 装上补丁后，非 LLM 请求原样放行
 *   3. 装上补丁后，/chat/completions 请求体被加了两个字段
 *   4. 卸载后完全恢复
 *   5. 坏 body 不炸
 */
import http from 'node:http'
import {
  installFetchPenalty,
  uninstallFetchPenalty,
  isFetchPenaltyInstalled,
} from './plugin/index.js'

const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => {
    body += c
  })
  req.on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ url: req.url, body }))
  })
})

await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const base = 'http://127.0.0.1:' + port
const ok = (label, cond, extra) => console.log((cond ? '  ok   ' : '  FAIL ') + label + (extra ? '  ' + extra : ''))

// 1. 原生
const a = await fetch(base + '/plain', { method: 'POST', body: JSON.stringify({ a: 1 }) })
ok('原生 fetch 能通', a.status === 200)

// 2. 装
const patch = installFetchPenalty({ hosts: ['127.0.0.1'] })
ok('补丁装上', patch.ok === true, JSON.stringify(patch))
ok('装上了标记位对', isFetchPenaltyInstalled() === true)

// 3. 非 LLM 路径原样
const b = await fetch(base + '/plain', { method: 'POST', body: JSON.stringify({ a: 1 }) })
const bj = await b.json()
ok('普通请求没被改', !JSON.parse(bj.body).frequency_penalty, bj.body)

// 4. LLM 路径加字段
const c = await fetch(base + '/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'x' }) })
const cj = await c.json()
const cbody = JSON.parse(cj.body)
ok('chat/completions 被加了 frequency', cbody.frequency_penalty === 0.25, cj.body)
ok('presence 没被加（故意的）', cbody.presence_penalty === undefined)
ok('原来的 model 字段还在', cbody.model === 'x')

// 5. 坏 body 不炸
const d = await fetch(base + '/v1/chat/completions', { method: 'POST', body: 'not json' })
ok('坏 body 照样返回', d.status === 200)

// 6. 卸载
ok('卸载成功', uninstallFetchPenalty() === true)
ok('卸载后标记没了', isFetchPenaltyInstalled() === false)
const e = await fetch(base + '/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'y' }) })
const ej = await e.json()
ok('卸载后不再加字段', !JSON.parse(ej.body).frequency_penalty, ej.body)

server.close()
console.log('\n--- 插件入口 + 配置 ---')

let disposed = null
const fakeCtx = { effect: (fn) => { disposed = fn() } }
const { apply: pluginApply } = await import('./plugin/index.js')
pluginApply(fakeCtx, { enabled: true, frequencyPenalty: 0.3, hosts: '127.0.0.1' })
ok('apply 按配置装上了', isFetchPenaltyInstalled() === true)

const s2 = http.createServer((req, res) => {
  let b = ''
  req.on('data', (c) => { b += c })
  req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ body: b })) })
})
await new Promise((r) => s2.listen(0, '127.0.0.1', r))
const base2 = 'http://127.0.0.1:' + s2.address().port
const g = await fetch(base2 + '/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'z' }) })
const gj = await g.json()
ok('配置里的 0.3 生效', JSON.parse(gj.body).frequency_penalty === 0.3, gj.body)
s2.close()

if (disposed) disposed()
ok('apply 的 dispose 能还原', isFetchPenaltyInstalled() === false)

console.log('\n测完')