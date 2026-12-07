# CorridorPay 号主签名页 — 说明

**页面文件**：`docs/index.html`（单文件，逻辑全内联；只外挂一个 ethers v6 CDN，无构建步骤）
**用途**：号主在欧易 Web3 钱包内置浏览器打开，连接活动钱包后按 0–5 步点确认，完成 CorridorPay 全部链上动作（领水龙头 → ERC-8004 注册 → 预授权 → TakerControl 签名 → Textile 兑换 → wCOP 付款）。

## 怎么让号主打开（定版：GitHub Pages，比局域网稳）

1. 主会话把 work1 推到公开仓 `PandiChang/corridorpay-celo` 后，在仓库
   **Settings → Pages → Build and deployment** 选 **Deploy from a branch**，
   分支选默认分支、目录选 **/docs**，保存。
2. 等 Pages 生效后地址为：**https://pandichang.github.io/corridorpay-celo/**
3. 号主在欧易 App 里进 **Web3 钱包 → 发现/浏览器**，打开上面这个地址，
   切到活动钱包 `0x111111cab58e134a2e3ecd8d3fb72488cf01fefa` 后点「连接钱包」。

选 Pages 的理由：不要求手机与本机在同一局域网、不依赖本机开机、地址固定可复用；
本机是云端 VM，局域网直连手机未必通。备选（仅应急）：在本机 work1 目录跑
`python3 -m http.server 8931 --directory docs`，手机连同一 WiFi 打开
`http://<本机局域网IP>:8931/`。

## 页面守卫与行为（与脚本口径一致）

- 连接后强制核对：地址必须是活动钱包 `0x111111…fefa`、链必须是 Celo 主网
  42220（不对会自动尝试切链，切不过去红字警告并禁用全部步骤按钮）。
  领奖钱包 `0x00f66c…8888` 只出现在自付黑名单里，永不连接。
- 每步的 tx hash 显示在页面上并存 localStorage（键 `corridorpay-signing-v1`），
  刷新/跳去水龙头页再返回都不丢进度；失败显示人话原因 + 一行技术信息供截图，
  不自动重试、不静默重发。
- 步骤解锁顺序：0 达标（USD₮ ≥ 1.10 且 CELO > 0）→ 1 → 2 → 3 → 4 → 5。

## 每步与 scripts/ 的对齐

| 步 | 页面动作 | 对齐来源 |
|---|---|---|
| 0 | FaucetDrops 两池外链（CELO 池码 PM2M4C / USD₮ 池码 QXO4ND）+ 只读查余额；USD₮ 可重复领、目标 ≥1.10 才达标 | README 签名清单第 0 步；金额口径按号主 12:3x 定版（先领够再补 $1） |
| 1 | `register(agentURI)`，agentURI = agent.json 的 `data:` base64（与仓库文件逐字一致，已机检），calldata 尾追加 tag；回查收据解码 Registered 事件显示 agentId；名下已有身份时先弹窗防重复注册 | `scripts/register-identity.mjs` + `src/attribution.mjs` |
| 2 | `approve(Textile Reactor, 本单金额)`，报价前完成；金额是脚本的 config 项（SWAP_AMOUNT_USDT），本页默认 1.00（Textile 正式报价主网最低名义额 $1，见 README/RECHECK），页面可改；已有足够授权免签；非零不足先 approve(0)（Tether 规则） | `scripts/swap-textile.mjs --preapprove` 及其报价流程的 allowance/Tether 处理 |
| 3 | TakerControl EIP-712 链下签名（domain/types/message 与 `buildTakerControlPayload` 逐字一致，已机检），签名存 localStorage | `src/textile.mjs` |
| 4 | 现拉预览 → 政策预检 → 证明过 45 秒自动重签 → 正式报价（no_quote 不花钱明示）→ takerPays 超额拒绝 → 正式报价过政策闸 → 剩余有效期 <120 秒拒绝（同脚本安全线）→ allowance 感知授权（API 授权逐项校验）→ swap 校验目标 == spender 后追加 tag → 发送 → 回查收据 → submitFill + 查成交状态；报价与剩余秒数大字倒计时显示 | `scripts/swap-textile.mjs` 主流程 + `src/textile.mjs` prepareSwapTx/prepareApprovalTx + `src/policy.mjs` evaluateOrder |
| 5 | 默认付全部 wCOP 余额给 Celo Community Fund `0xD533…7972`；先用实时预览折 USD₮ 等值过 evaluatePayout（算不出等值 = 拒绝，fail closed）；transfer calldata 追加 tag；回查收据 | `scripts/pay-recipient.mjs` + `src/policy.mjs` evaluatePayout |

政策闸移植说明：判定条件、阈值（单笔 25 / 日 100 USD₮、滑点 50 bps、
白名单、自付黑名单含活动+领奖两钱包）与 `src/policy.mjs` 一致，仅提示语译成
中文；日限额台账按 `src/ledger.mjs` 的 spentTodayUsdt 语义在本页
localStorage 里复刻（已备付 ∪ 已广播、按 rfqId 去重、付款按等值计入）。

## 自测（2026-12-07 本机）

- 纯逻辑向量测试 14/14 过：ERC-8021 后缀与官方 SDK 示例向量逐字一致、
  后缀合并语义、TakerControl payload 结构、政策闸放行/自付拒绝/滑点拒绝/
  零汇率 fail-closed、台账去重口径。
- agent.json 内嵌副本与仓库文件 JSON.stringify 逐字一致；用仓库 viem +
  attribution 实现复算的注册 calldata 尾缀可解码回 tag。
- 页面第二段脚本 `node --check` 语法通过。
- 本地静态服务实测：`python3 -m http.server` 打开 `/index.html` 返回
  HTTP 200（50,943 字节），无钱包环境下初始状态即「还没连接钱包」，
  达标文案、池码、tag 均在页面内。

## 第 4 步备用通道：管线通道（2026-12-07 13:1x 实测后新增）

**为什么需要**：号主在欧易浏览器点「获取报价」报 `Load failed`。管线实测
定性：Textile API **完全没有 CORS**——预检 OPTIONS 返回 404、POST 响应无
`Access-Control-Allow-Origin` 头，任何浏览器都直连不了（不是号主网络的
问题）。另外两条协议事实（官方文档 + 一次性钱包实测）：

- keyless 正式报价的 TakerControl 证明 `issuedAt` 必须在服务器时钟 **±60 秒**
  内、nonce 单次使用——人工中转签名必然过期，此路不通；
- API 会查 taker 链上余额（proof of funds），替身钱包拿不到真报价。

**通道设计**：带 API key 的调用免 TakerControl 证明（key 为命名 taker 背书，
官方文档口径）。管线在服务器侧取报价并发布 payload，页面只负责签名广播：

1. 管线：`TEXTILE_API_KEY=tx_live_… node scripts/swap-textile.mjs --publish --amount 1.00`
   ——预览→政策预检→正式报价→政策闸→报价全文（含 claimToken）存本地
   `ledger/quote-<rfqId>.json`（**不进公开仓**）→allowance 感知备授权→
   swap 追加 tag→写 `docs/swap-payload.json`（只有公开安全字段）→git 推送。
   报价剩余有效期 <45 秒时拒绝发布（打印实测 TTL）。
2. 号主：签名页第 4 步「管线通道」点「载入管线报价」→页面从
   raw.githubusercontent.com（带 CORS `*`）取 payload，逐项复核
   （taker/链/swap 目标==spender/takerPays≤本单金额/tag/剩余 ≥40 秒）→
   核对金额点「确认兑换」→（如需）先授权再 swap，均在欧易里确认。
3. 管线：号主广播后 `node scripts/swap-textile.mjs --verify <txHash> --rfq <rfqId>`
   回查收据并向 Textile submitFill + 查成交状态。

**连带修复**：第 5 步政策闸原本靠浏览器实时预览折 USD₮ 等值，预览同样被
CORS 挡死会 fail-closed 误拒；已改为预览失败时用第 4 步**实际成交报价**的
等值兜底（页面 state.swapUsdtEquivalent，直连/管线两通道成交时都记），
两者皆无仍拒绝。

**前置条件（未完成）**：Textile live API key 尚未申请。自助流程（官方文档）：
打开 app.textilecredit.com/s/api-keys → 任意钱包登录 → 确认邮箱（公司名/
工作邮箱/国家三项表单）→ 创建 Live key。注意：受限司法辖区可能转人工审核；
key 只存管线环境变量 TEXTILE_API_KEY，绝不进仓库/聊天。

## 已知风险（执行时注意）

1. **Textile API 浏览器跨域已实测不可用**：第 4 步直连通道（获取报价按钮）
   在任何浏览器都会失败，第 5 步的实时预览同理（已加成交等值兜底）；
   正式执行走上面的管线通道。直连代码保留，待 Textile 哪天开 CORS 再启用。
2. **ethers CDN 需联网**：加载失败页面会明示并拦住连接按钮，不会假装能用。
3. **报价 120 秒安全线**：正式报价若剩余有效期 <120 秒，页面按脚本口径
   直接作废让重拉（不花钱），这是有意保留的安全线，不是 bug。
4. **$1 最低名义额**：金额默认 1.00 USD₮；若做市商仍 no_quote，页面会
   明示「一分钱没花」，按号主定版把金额改大或补领水龙头后再试。
