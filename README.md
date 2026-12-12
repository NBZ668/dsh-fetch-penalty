# dsh-fetch-penalty

给 DeepSeek Harness 发往大模型网关的请求体补 `frequency_penalty`，压「重复退化」—— 模型在长上下文里把同一句话来回刷几十遍那种。

> **⚠️ 装之前先备份你的 profile**（`cordis.patch.yml` 和 `package.json`）。这插件动的是进程里的全局 `fetch`，写错了能把 DSH 弄到断网。

## 它解决什么

长会话里模型有时会退化：反复刷同一个短语、同一句过渡词，刷到占满整段思考。这是 repetition degeneration，上下文越长越容易犯。

`frequency_penalty` 直接压「已经出现过的 token 再次出现」的概率，是对症的那个旋钮。问题是上游没把它透传下来：

- `@earendil-works/pi-ai` 的 `buildParams` 只透传 `temperature`
- 它其实有 `onPayload(params, model)` 钩子能改请求体，但 DSH 的适配层没传这个钩子

这插件不碰 asar、不改上游：它的请求走 openai SDK，SDK 没指定 `fetch` 就落到 `globalThis.fetch`，所以在那儿包一层最轻。

## 它管什么、不管什么

**管**：采样层面来的重复。

**不管**：上下文里已经攒了几十条、模型每轮都在向它看齐的那种。那是「学来的」，不是采样偶然，参数撬不动。真想治，把那堆东西从上下文里清出去（压缩一次）。

## 安全底线

1. 拦截函数里任何异常都退回原生 `fetch`，绝不让网络断
2. 先把原生 `fetch` 存下来再动
3. 只拦白名单域名 + `/chat/completions`，其余原样放行
4. 卸载时自动还原

## 装

```sh
npm i @nbzr66/dsh-fetch-penalty
```

profile 的 `package.json` 加依赖、`dsh.profile.bundles` 加一条，重启 DSH。

## 配置

改 profile 的 `cordis.patch.yml`：

```yaml
- insert:
    - id: fetch-penalty
      name: '@nbzr66/dsh-fetch-penalty'
      config:
        enabled: true
        hosts: 'maas.qianwenaiapi.com, api.deepseek.com'
        frequencyPenalty: 0.25
        presencePenalty: 0
        onlyChatCompletions: true
```

| 字段 | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 关掉就完全不装补丁 |
| `hosts` | 阿里云 / DeepSeek | 逗号分隔的域名子串；不在里面的请求原样放行 |
| `frequencyPenalty` | `0.25` | 0 就不加；0.5 以上会压坏正常重复 |
| `presencePenalty` | `0` | 催「说新话」用的，写代码时反而伤 |
| `onlyChatCompletions` | `true` | 只改 `/chat/completions`；responses 那套接口不认这两个字段 |

## 出事了怎么救

在 profile 的 `package.json` 里删两行：

- `dependencies` 里的 `"@nbzr66/dsh-fetch-penalty"`
- `dsh.profile.bundles` 里的 `"@nbzr66/dsh-fetch-penalty"`

重启，插件就不加载，`fetch` 回到原样。DSH 起不来就用记事本改 —— 那两个文件就是普通 JSON。也可以直接拿备份覆盖回去。

## 什么时候该退休

上游哪天自己透传 `frequency_penalty`（或者 DSH 适配层开始传 `onPayload`），这插件就该删掉。

## 自测

```sh
node test-patch.mjs
```

起一个本地 http 服务，验证普通请求原样放行、`/chat/completions` 被改、坏 body 不炸、卸载能还原、配置真的生效。

## 许可

MIT