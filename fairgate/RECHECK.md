# RECHECK — FairGate（Track 3 · Self Agent ID）复检记录

规则：逐轮当时记；无此文件不许提交。目标截止 2026-12-07 17:00 CST。

## 第 0 轮 · 开工核查（2026-12-07 12:14–12:25 CST，当时记）

查了什么：
- 读 bounty_work_discipline 技能全文，按其流程开工。
- 官方页 loops.house/agents-open-for-business 全文（browser.open 直读）：四赛道奖金、共同底座（ERC-8004 必注册、Celo 主网、公开 GitHub 仓、每笔计数交易带 attribution tag、x402 卖家另注册 PayTo 地址）、代码须 2026-11-20 后写、提交截止 12-07 09:00 GMT = 17:00 CST、12-11 公布。
- Track 3 专项：官方 FAQ 明文「Self Agent ID is required in the Self Agent ID track」；赛道定义 = 服务用 Self Agent ID 决定哪些 agent 被服务/付费/限额 + x402 付款。评分：集成质量 30% / 创新与价值 30% / 指名用户与真实任务 25% / 真实使用 15%（Self 团队评审）。
- Self 官方文档（docs.celo.org + docs.self.xyz SDK 页）：主网 SelfAgentRegistry = 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944；SDK @selfxyz/agent-sdk 0.3.1（已装）：SelfAgent 签名头 x-self-agent-*、SelfAgentVerifier 服务端校验（isVerifiedAgent + isProofFresh）、requestRegistration wallet-free 模式（号主用 Self App 扫护照出 ZK 证明、管线 exportKey 拿 agent 密钥）。
- x402 Celo 官方 skill（x402.celo.org/skill.md）：facilitator api.x402.celo.org 需人工在网页连钱包建 API key（GitHub 登录才有主网免费额度）——属号主/浏览器步骤；USDT 主网 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e，EIP-712 域 name="Tether USD" version="1"，6 位小数，支持 EIP-3009。
- attribution tag（celo-org/attribution-tags BUILDERS.md）：代码由 GitHub 仓 slug 派生 codeFromRepo = "celo_" + sha256(slug) 前 12 hex。本仓定名 PandiChang/fairgate → 实算 celo_9c664e72cc2b。
- 查重（画廊已见作品）：CeloAgentDesk（四赛道全进，Track 3 做 FX 报价 API 门禁）、Nonce（Track 3 做按人计数的返现/忠诚度层）。本作差异：卖「按人公平配额」的 API 访问门禁（每真人每日免费配额、超额 x402 按次付费），问题、实现、文案均不同。
- 与第一份（Track 1 稳定币通道 / Payguard 改向）差异：不同问题（API 女巫防护 vs 稳定币汇款）、不同核心集成（Self 验证门禁 vs Textile FX 兑换）、不同代码与文案。

发现/决定：
- x402 结算走「自结算」：服务端自己校验 EIP-3009 签名并提交 transferWithAuthorization（与官方 facilitator 同机制），不依赖人工 API key；代码留 X402_API_KEY 开关，日后有 key 可切官方 facilitator。理由：17:00 死线前 key 需号主连钱包+GitHub 登录，属不可控外部步骤；自结算全程可控且链上可验。
- ERC-8004 agentURI 用 data: URI（规范允许、零托管依赖），内容与仓内 agent-registration.json 一致。
- 号主必做步骤（已备好、待主会话转达）：① Self App 扫码注册（护照 NFC，约 3–5 分钟）——Track 3 硬要求，无此步作品不计分；② 水龙头领 CELO/USDT 到 agent/service 钱包（或由已领到的钱包转尘埃量）。

## 待记（后续轮次当时补）
- 第 1 轮：代码自查（完整性/格式/明显缺陷）
- 第 2 轮：换角度复检（子代理新眼睛，专攻边缘：签名重放、配额跨日、未验证 agent、金额/域参数错误）
- 链上实测：ERC-8004 注册 tx、x402 结算 tx、tag 解码验证

## 第 1 轮 · 完整性/格式/明显缺陷（2026-12-07 12:17–12:24 CST，当时记）

- 装依赖时发现 @celo/attribution-tags 无 1.x（最新 0.7.0），已改版本号装好（101 包）。
- 跑 gen-wallets 时发现 scripts/*.js 相对路径错误（./config.js 应为 ../src/config.js），4 个脚本已修。
- 测试文件 generatePrivateKey 重复声明、npm test 目录发现失败，均已修；`npm test` 5/5 过：tag 派生断言（codeFromRepo == celo_9c664e72cc2b）、402 挑战形状、EIP-3009 域参数签名恢复、verifyPayment 链下拒绝路径、配额按 nullifier 隔离。
- 本地冒烟：服务起动，/ 与 /api/v1/policy 正常；匿名请求 /api/v1/brief 返回 401 带说明。
- 真链验证：用一次性未注册密钥经 SDK 签名调用 → 401「Agent not verified on-chain」，证明服务端确实读主网 Self 注册表（非本地假判）。
- Self 注册会话已开（后台轮询中）：agent 地址 0x415F1CD8Bc41A44ccE91E6205F1452FACC43110c，会话过期 2026-12-07 12:52 CST，扫码信息在 .keys/scan-info.json。

## 第 2 轮 · 换角度边缘探针（2026-12-07 12:26–12:31 CST，当时记）

专攻公开样例不覆盖的路径：
- 重放：Self 侧 SDK verifier 默认开重放保护（同签名二次使用被拒）；x402 侧 nonce 先查链上 authorizationState、结算即消耗，重放付款头必然失败。✓
- 配额竞态：freeRemaining 与 consumeFree 之间无 await（同步读改写 JSON），单进程事件循环内原子；并发两请求不会双吃同一免费额。✓
- 超额付款：verifyPayment 只要求 value ≥ price，客户端按精确价签发；若有人多签，结算按授权额全额转入——EIP-3009 语义如此，记录在案不改。
- sybilLimit：服务端 verifier 设 sybilLimit(0) 是故意的——配额由我方按 nullifier 记账；若用 SDK 默认 1，同一真人的第二个 agent 会在配额逻辑之前就被拒，演示不了「共享池」。✓
- 年龄政策一致性：注册 disclosures 只请求 minimumAge 18，verifier requireAge(18)，两边对齐；护照证明自带年龄披露。✓
- gas 兜底：register-8004 在 CELO 为零时走 USDT feeCurrency 适配器（0x0E2A…6f72）；此路径未实测（等注资后首跑验证），列为残余风险。
- x402 头兼容：PAYMENT-SIGNATURE 与 X-PAYMENT 双收、payload 有无 accepted 回显都可解析。✓
- 结论：改无可改（代码层）。剩余全部是外部步骤：号主扫码（12:52 前）、钱包注资、GitHub 建仓推送、loops.house 提交表单——均已备好确切参数，见回报。

## 第 2 轮补记 · 与 work1 核查文件交叉核对（2026-12-07 12:34 CST，当时记）

- 读到共享 VERIFICATION.md（work1 线 12:20 落盘）：① 我方尚未在 loops.house 注册，tag 由 Loops 注册时分配；② 水龙头定额 CELO 0.25 / USDT 0.10 一次。
- 实证打脸第 0 轮假设：Nonce 公布 tag celo_7984a43413af，而 sha256("rohitamalraj/nonce") 前 12 位 = aac9d21043ce ≠ 其 tag → 分配码不是 repo 派生，我方 celo_9c664e72cc2b 不能当官方码用。
- 已修：config 新增 LOOPS_ATTRIBUTION_CODE 开关，attributionCodes() 返回 [分配码, 自派生码]，chain.js 的 withAttribution 与 x402 的 builder-code 扩展都改走该函数；README 同步改口径。本作至今未发任何链上交易（全是读操作），无已污染记录；ERC-8004 注册与演示必须等注册拿到分配码后才发。
- 注资口径按定额修正：agent 领 CELO 0.25（gas）+ USDT 0.10（=10 次付费调用，够演示）；service 领 CELO 0.25（结算 gas）。

## 同步 · 分配码到手（2026-12-07 12:26 CST，当时记）

- 主会话同步：loops.house 注册已完成（12:23），我方分配码 = celo_3ad97156523a；领奖地址已登记 0x00f66c…8888（只填地址未连钱包）。
- 已写入 work2/.env 的 LOOPS_ATTRIBUTION_CODE，实测 attributionCodes() = [celo_3ad97156523a, celo_9c664e72cc2b]，toDataSuffix 后缀解码双码齐全、分配码在首位。✓
- 水龙头口径变更：两池须连钱包领、无填地址入口 → 并入号主欧易签名批次（活动钱包 0x111111…fefa 先领），我方两钱包靠该钱包转账注资，转账单已列入回报的同批清单（金额按两队共享 0.25 CELO / 0.10 USDT 定额压到最低需求）。
- Self 注册：截至 12:26 未完成（号主未扫码），后台轮询在跑，会话 12:52 过期。

## 第 3 轮 · 赛道变更核查：Track 3 放弃 → 改投 Track 2（2026-12-07 12:36–12:45 CST，当时记，先核实后动手）

背景：号主无护照、Self 官方无替代证件，12:35 拍板「像他们一样做」——Track 3 正式放弃，FairGate 改投 Track 2（Agent Vault）。迎娣投的正是 Track 2+4。

Track 2 硬要求（官方活动页 loops.house/agents-open-for-business + docs.agentvault.io，2026-12-07 12:36–12:40 CST 直读复核）：
- 赛道定义原文："Agents that sign in, check out, and pay on regular websites with Agent Vault, without seeing the card or password, and pay onchain with x402."（1st $700 / 2nd $300，Self 团队评审；评分：集成质量 30% / 创新与价值 30% / 指名用户与真实任务 25% / 真实使用 15%。）
- FAQ 原文："Do I need to spend real money on Agent Vault checkouts? Not on a card. **Signing in to a regular website through Agent Vault meets the track requirement**, so a card checkout is optional. … The x402 payment the track asks for can be a small per-request payment in stablecoins." → 硬要求 = ① 经 Agent Vault 登录一个普通网站（结账可选、不做）＋ ② 一笔链上 x402 小额稳定币付款。共同底座不变：ERC-8004 必注册、Celo 主网、公开仓、每笔计数交易带 tag、x402 卖家登记 PayTo。
- Agent Vault 是什么（Self Labs 产品）：agent 经 MCP 接入——托管 MCP `https://mcp.agentvault.io/mcp`（streamable HTTP + OAuth，浏览器登录一次）或本地 MCP（dashboard 自助建 API key）。29 个工具（get_token_catalog / open_page / fill_login / observe_page / get_session_outcome 等）驱动 Agent Vault 代理内浏览器：agent 只拿 mock token，代理在填入瞬间换真值；登录只许填在该凭据登记的站点（URL 锁定）。
- 门控核查：**无销售/审批门控，今天可拿**。官网自助 Free 档 $0（1 agent card、5 payments/月、凭据无限量、"No card required"）；账号在 app.agentvault.io 自助注册；API key 在 dashboard（Vault → API keys → New key）自助建、只显示一次。人工步骤只有三样（均为 dashboard 自助、列顶层清单）：建账号、把我方演示控制台的登录凭据存入 vault、在 Connected apps 给连接授权（或给 API key 划权限）。
- 集成路线决定：走**托管 MCP（HTTPS + OAuth）+ 我方自写 MCP 客户端**，不在本机下载/运行 Agent Vault 的本地包——其一托管路线是官方正路、其二避免在本机执行第三方分发包。OAuth 登录属浏览器步骤，列顶层清单。
- 改造方针：FairGate 保留 x402 收款与 ERC-8004；准入机制由 Self 证明换成「经 Agent Vault 登录控制台换得的账户会话绑定」——买方 agent 先经 vault 代理登录 FairGate 操作员控制台（全程只见 mock token），控制台给一次性配对码，agent 凭码 + 签名把自己的 ERC-8004 地址绑到操作员账户；免费配额按**账户**计（不是按 key），超额 x402 按次付费、结算进服务方 vault 钱包（PayTo）。Self 代码摘除（gate 不再读 Self 注册表、删 register-self.js、去 @selfxyz/agent-sdk 依赖）。
- 与迎娣 Payguard 的差异守则：她是**买方侧付款审批政策守卫**（agent 付款过政策闸 + Altana 变体）；我方是**卖方侧按次付费服务网关**（卖 API 的人收钱：vault 登录绑定 + 按账户配额 + x402 收款结算）。市场侧别、流程、文案均不同，不雷同。

Track 4（Altana）顺带核（一句话）：docs.altana.network 公开、TypeScript SDK 走 npm（@altananetwork/sdk）、有 private-key wallet 快速上手（后端/自治 agent 用）、未见 API key 申请或审批门控——**接口公开自助可拿，但本次不投入**（时间全压 Track 2；且其文档默认链为 BNB Chain，Celo 适配需另核）。标：可拿、不投。

资金/签名清单（按 Track 2 实际需要重列，取代已冻结的 Track 3 三笔；金额已压最低，详见本轮回报）：agent 钱包需 USDT 0.03（付费演示 1–2 笔 $0.01＋余量）+ CELO 0.02（ERC-8004 注册 gas）；service 钱包需 CELO 0.03（x402 结算 gas）。Self 扫码步骤**取消**（Track 2 不需要）。

## 第 4 轮 · Track 2 改造实施 + 完整性自查（2026-12-07 12:47–13:02 CST，当时记）

改造内容（按第 3 轮方针）：
- **先抓到一个资金级坑**：原买方 agent 地址 0x415F…110c 的私钥只存在于 Self wallet-free 会话里、须扫码完成后才能 exportKey——扫码没发生、会话已过期，**该地址私钥不可控**。已弃用，新买方 agent 由 gen-wallets 自生成（0x2052556bb02D9f363e06EE8A4Eb8443E3f74d380，密钥 .keys/agent.key 管线自持）；另生成同账户第二 key 0x6b8e29814de946F3e3Af7F385691764646F9021C 供「双 key 共享池」演示。**注资清单必须用新地址，旧 0x415F 一分不能打。**
- 新模块：src/auth.js（EIP-191 请求签名 + ±300s 窗口 + 签名级重放守卫）、src/pairing.js（配对码派生 sha256(secret|account|agent) + 绑定账本）、src/vault.js（Agent Vault 托管 MCP 客户端：自写 JSON-RPC/streamable-HTTP，initialize 握手、SSE 解析、session 句柄捕获复用、get_token_catalog→open_page→fill_login→click→get_session_outcome→snapshot_page 读码→close_session；token 目录解析对「JSON 后跟 session 行」做了容错）。
- 改：gate.js（准入 = 签名 → 账户绑定 → 账户配额 → x402；未绑定 403 带指引）、quota.js（键由 nullifier 改账户）、server.js（新文案 + /api/v1/pair + /api/v1/whoami + /console）、agent-client.js（vault 登录→配对→免费→付费全流程；无 vault token 时支持 PAIRING_CODE 人工通道）、config.js（去 Self 项、加 console/vault/pairing 配置）、check-agent.js / register-8004.js（去 Self 文案）、gen-wallets.js（兼生成 agent key）。
- 删：scripts/register-self.js、@selfxyz/agent-sdk 依赖（npm 已 prune 9 包）；grep 全仓 src/scripts/portal/package.json 无 selfxyz/selfRegistry/nullifier 残留。
- portal/：console.template.html（#username/#password/#login-submit/#login-error/#pairing-code 固定锚点与 vault 工具对齐）+ build-portal.js（live 配置走 .keys/portal.config.json 随机密码+secret、已 gitignore；仓库只带 example 假值）+ console.html 已入 .gitignore（git check-ignore 实证）。
- 安全路线说明：改造期间一份第三方分发包的安全检查未通过，**未下载执行/未安装任何 Agent Vault 本地包**；集成改走官方托管 MCP（HTTPS+OAuth），我方只写客户端代码——与第 3 轮决定一致且更干净。
- 测试：npm test **10/10**（原测试语义等价迁移 + 新增签名/重放、同秒双签、配对绑定、账户配额、vault 客户端假传输全流程、目录解析容错）。
- 本机冒烟（真链读）：pair 200 → brief 免费 3 笔（剩余 2/1/0）→ 第 4 笔 402 → x402 验付走到真链余额检查、因 agent 未注资正确拒 `insufficient USDT balance`（预期内，注资后即通）。

发现并已修：
- 冒烟首轮撞上 12:21 起的**旧版服务进程**还占着 8402（返回旧 /policy 形状）——已 kill；教训：起服务前先查端口占用。
- **同秒重放误杀**：首轮冒烟中 pair 后紧跟的 whoami 被判 replay——旧签名消息只有秒级时间戳，同秒同路径两请求签名必然相同。已修：签名消息加每请求随机 nonce（x-agent-nonce），并加同秒双签回归测试。

## 第 5 轮 · 换角度边缘探针（HTTP 层实测，2026-12-07 13:03–13:06 CST，当时记）

专攻公开样例不覆盖的路径，本地起服务实测：
- 无签名 brief → **401** agent_authentication_failed ✓
- 已签名未绑定（陌生 key）brief → **403** agent_not_bound ✓
- 错误配对码 pair → **400** pairing_code_mismatch ✓；配对码按 (账户, agent) 派生，A 的码绑不了 B（单测已证、HTTP 层用两把真 key 复证）✓
- **核心主张实测**：两把不同 key 先后绑同一账户 chenwei，交替调用——免费池跨 key 共享（剩余 2→1→0），第 4 笔无论哪把 key 都是 **402** ✓（产品卖点成立，非文案空话）
- /console → HTTP 200，构建页锚点齐全 ✓；运行态文件（quota/bindings/replay）探针后已清零，live 跑从未绑定/满额度开始 ✓
- x402 超额/过期/错 payTo 的链下拒绝路径沿用原单测 ✓；结算真链路只差注资（余额检查已实证会读真链）。

残余风险（如实记）：
- vault.js 的工具参数形状按官方 tool reference 写成，**真托管 MCP 的实跑未做**（缺 OAuth token，属顶层浏览器步骤）；首跑若某工具参数对不上，按报错微调客户端即可，准入/配额/支付三段与 vault 解耦、不受影响。
- 控制台为演示级静态页：配对 secret 在构建页内（live 值只在 gitignore 的构建产物里），生产应把派生放服务端——README 已如实标注。
- ERC-8004 注册、vault 真登录、x402 真结算三件链上/外部实证待注资与顶层步骤齐后跑，证据回填本文件。
