# @nbzr66/dsh-fetch-penalty

给发往大模型网关的请求体补 `frequency_penalty`，压「重复退化」—— 模型在长上下文里把同一句话来回刷几十遍那种。

## ⚠️ 装之前先备份

这插件动的是进程里的全局 `fetch`。写错了能把 DSH 弄到断网。装之前先做两件事：

1. 把 `<DSH_HOME>/profiles/<你的 profile>/cordis.patch.yml` 拷一份
2. 把同目录的 `package.json` 拷一份

（插件自己会尽力不出事：任何异常都退回原生 `fetch`、只拦白名单域名、卸载时还原。但备份是底线。）

### 出事了怎么救

在 `<DSH_HOME>/profiles/<你的 profile>/package.json` 里删两行：

- `dependencies` 里的 `"@nbzr66/dsh-fetch-penalty"`
- `dsh.profile.bundles` 里的 `"@nbzr66/dsh-fetch-penalty"`

删完重启，插件就不加载，`fetch` 回到原样。要是 DSH 都起不来，用记事本改 —— 那两个文件就是普通 JSON。

也可以直接拿备份覆盖回去。

## 装上

```sh
npm i @nbzr66/dsh-fetch-penalty
```

profile 的 `package.json` 加依赖、`dsh.profile.bundles` 加一条，重启。

## 配置

改 profile 的 `cordis.patch.yml` 里这一行：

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
| `hosts` | 阿里云 / DeepSeek 那几个 | 逗号分隔的域名子串；不在里面的请求原样放行 |
| `frequencyPenalty` | `0.25` | 0 就不加这个字段 |
| `presencePenalty` | `0` | 0 就不加；开到 0.3 以上会明显压「说新话」，写代码时伤 |
| `onlyChatCompletions` | `true` | 只改 `/chat/completions`；responses 那套接口不认这两个字段 |

## 它管什么、不管什么

**管**：模型在长会话里反复刷同一个短语、同一句话，刷到占满整段思考。频率惩罚直接压已出现 token 的再出现概率。

**不管**：上下文里那堆重复已经攒了几十条、模型每轮都在向它看齐的情况。那是「学来的」，不是采样偶然，参数撬不动。真想治，把那堆东西从上下文里清出去（压缩一次）。

**副作用**：调太高（0.5 以上）会把正常的重复也压掉 —— 变量名、语法结构、常用词都算。0.25 是个折中。

## 什么时候该退休

这是绕开上游缺口的补丁：pi-ai 造请求体时只透传 `temperature`，`frequency_penalty` 没进白名单。哪天上游自己支持了（或者 DSH 的适配层开始传 `onPayload` 钩子），这插件就该删掉。

## 许可

MIT