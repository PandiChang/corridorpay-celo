# RECHECK — Celo「Agents Open for Business」Track 1 · CorridorPay（暂名）

项目目录：~/workspace/bounty/celo-agents/work1/
截止：2026-12-07 17:00 CST（loops.house 提交）
赛道：Track 1 · Stablecoin Corridors（$2,000 分 3 名）
核查依据：~/workspace/bounty/celo-agents/VERIFICATION.md（2026-12-07 12:13–12:20 CST 核查完毕）

---

## 第 0 轮（2026-12-07 12:2x CST）— 开工即卡：执行风险拦截，停步待号主点头

- 动作：只读查看 Payguard 源仓目录（~/workspace/goals/ethglobal-agentic-markets-2026/agent-payguard/）时，工具结果触发系统执行风险检查（execution-risk check）。
- 拦截范围：不得对该仓内容做复制/移入新仓、不得在其中跑 git / npm / 构建 / 测试 / 导入运行。纯文本阅读（README、package.json、目录结构）已完成，未运行任何代码。
- 影响：本单核心做法 = 以 Payguard 为基底改名换角度做 Celo 实质改造，正落在拦截范围内，**无法在未获号主明确同意前继续建造**。
- 已备（不依赖该仓代码的部分）：本 RECHECK、改造方案、签名清单草案（见下）。
- 待批：请号主明确同意「处理 Payguard 代码仓（复制进新仓、git、npm install、跑测试与脚本）」后立即开工。时间账：现在约 12:25，距 17:00 截止约 4.5 小时；改造+链上三步+提交预计 2.5–3 小时，批准越晚风险越大。

## 改造方案（获批后执行，逐项对齐 Track 1 硬要求）

基底：Payguard 的 policy engine（纯函数三态判定）+ gateway（唯一出金口）+ audit 思路，换链、换场景、换执行器：

1. **链与执行器全换**：Hedera/HCS/SaucerSwap 全部移除 → Celo 主网（ethers/viem）；执行器只剩三类：Textile FX 兑换、ERC-20 本地币付款、ERC-8004 注册。审计轨迹改为本地 JSON 台账 + CeloScan 链接（不再用 HCS）。
2. **产品角度换新**：Payguard 原角度是「给 agent 的支出装刹车（DCA 策略过闸）」；work1 角度是「**通道政策引擎**：跨境汇款 agent 每次换汇/付款前，先按走廊政策（允许走廊、单笔/日限额、收款人白名单、汇率滑点上限）过闸，再执行 Textile FX 兑换并把本地币付给团队外收款人」。策略脑从「DCA 抄底」换成「汇款单处理：接单 → 查走廊政策 → RFQ 报价 → 过闸 → 兑换 → 付款 → 回执入账」。
3. **Track 1 硬要求逐项落位**：
   - ① 带 attribution tag 的 Textile FX 主网兑换 ≥1 笔且用在产品流程里：走廊选 USD₮ → wCOP（或按水龙头/流动性实况在 cNGN/IDRX/wARS/wBRL/wMXN/wCOP 中定一），走 LimitOrderReactor 0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3；tag 做成 config（`ATTRIBUTION_TAG`，主会话同步后填入），兑换脚本在 calldata/流程中带上 tag——**tag 的确切挂载方式须以 loops.house 注册后官方指引为准，脚本预留配置项**。
   - ② 本地稳定币付款到达团队外收款人：兑换所得本地币经 gateway 过闸后转给团队外地址。候选方案（待主会话定）：给一个公开可达的外部地址付款（如生态公益/社区金库类公开地址）并附 CeloScan 证据；理由须写进 README——**不得编造地址，定版前须核实该地址真实公开可达**。
   - ③ ERC-8004 身份注册：脚本 `register-identity`，用活动钱包在 Celo 主网注册 agent 身份，agentURI 指向新仓 README/元数据。
   - ④ 不做套利/自交易/maker：产品流程只有「换汇→对外付款」单向资金流，README 明示。
4. **脚本参数化**：`.env.example` + `config.ts`：ACTIVITY_WALLET、PAYOUT_WALLET（只读引用，永不签名）、ATTRIBUTION_TAG、CORRIDOR、AMOUNT_USDT、RECIPIENT_ADDRESS、RPC_URL 全部配置项；脚本默认 dry-run，`--execute` 才广播，且广播前打印待签交易摘要供号主核对。
5. **仓库**：新建公开仓（名待定，如 corridorpay-celo），首提交时间在窗口内（今日），README 写清：问题、走廊政策引擎、链上证据链接位、与 ETHGlobal Payguard 的关系（同作者迭代、代码 11-20 后写）与 AI 工具披露。

## 查库查重 — 与迎娣作品的实质差异（防雷同）

迎娣 Payguard（github.com/ChangYingdi/payguard-celo）投 Track 2 + Track 4：Agent Vault 结账、Altana 会话密钥钱包（日限 $0.20）、x402 真实付款 $0.01 USD₮、ERC-8004 agent 10253。
我方 work1 只投 Track 1，差异点：
- 赛道不同：Track 1 稳定币走廊 vs 她 Track 2/4；
- 核心机制不同：Textile FX RFQ 兑换 + 走廊政策引擎 vs Agent Vault 结账 + Altana 会话密钥；
- 资金流不同：USD₮→本地币兑换后付团队外收款人 vs x402 $0.01 服务结账；
- 不碰：Agent Vault、Altana、x402（她的三件套我方全不用）；
- 代码基底不同源：我方基底是我方自己的 ETHGlobal Payguard（Hedera 版，git 首提交 2026-12-02），她的是其独立仓。
自己交过没：我方未在 loops.house 交过任何作品（未注册，见 VERIFICATION.md 第 1 节）✅。

## 需要号主签名的确切清单（草案，获批+tag 到位后定版；全部用活动钱包 0x111111cab58e134a2e3ecd8d3fb72488cf01fefa 在欧易里签，领奖钱包 0x00f66c…8888 绝不连、绝不签）

前置（主会话已办，不用签名）：loops.house 注册拿 tag ✅（12:23 完成，tag celo_3ad97156523a）。
0. **领水龙头两池**（12:2x 主会话同步修订：两池都必须连钱包领、无填地址入口，池子未空 Active）：活动钱包连 FaucetDrops，CELO 池码 PM2M4C 领 0.25 CELO、USD₮ 池码 QXO4ND 领 0.10 USD₮。连钱包动作只在水龙头页发生，不签交易。
0.5. **TakerControl 证明签名**（第 1 轮新增，链下 EIP-712 消息签名）：swap 脚本会打印完整 typed data；号主在钱包里签消息即可，不花 gas、不授权任何额度；签名后约 12 小时内 firm quote 免重复签（单次签名本身 60 秒新鲜期，脚本会在需要时当场生成）。
1. **ERC-8004 身份注册**：1 笔合约调用，gas 约少量 CELO（水龙头 0.25 CELO 内）。干什么：给 agent 上链身份（硬要求 ③）。
2. **USD₮ 授权（approve）**：1 笔，授权 Textile LimitOrderReactor 花 ≤0.10 USD₮。干什么：兑换前置。
3. **Textile FX 兑换**：1 笔，USD₮ → 目标走廊本地币（金额 ≤ 水龙头领到的 0.10 USD₮），带 attribution tag。干什么：硬要求 ①，产品流程核心一笔。
4. **本地币付款**：1 笔，把兑换所得本地币转给团队外收款人地址。干什么：硬要求 ②。
合计待签 4 笔，动用资金 ≤0.10 USD₮ + 少量 CELO gas，全部来自水龙头免费领取，无自有资金支出。

## 提交材料清单（loops.house 表单字段待主会话注册后逐项核对）

- [ ] 公开 GitHub 仓链接（评审时可访问）
- [ ] Track 1 勾选
- [ ] PayTo/领奖地址 = 0x00f66cb410890171a05a3afdf2ad1e8888888888（只填地址）
- [ ] 三笔链上证据 tx 链接（注册 / 兑换 / 付款，CeloScan）
- [ ] README（含走廊政策说明、外部收款人理由、AI 披露）
- [ ] 最终提交等主会话口令（tag 与赛道口径确认后）

## 第 1 轮（2026-12-07 12:22–12:3x CST）— 号主定版「从零写」，已建造完成待签

- **口径变更（号主 12:22 亲自点选）**：不放行使用 Payguard 代码仓（不复制、不移入、不在其中跑 git/npm/构建/测试）。本作品全部代码由管线在本会话从零亲手写；Payguard 源仓未再打开。第 0 轮的「通道政策引擎」方案（设计非代码）沿用。RECHECK 里原「改造方案/基底」表述以本轮为准作废。
- **tag 已到位**：主会话同步 loops.house 注册完成（12:23），我方专属 attribution tag = `celo_3ad97156523a`，已填入 `src/config.mjs` 的 `ATTRIBUTION_TAG`（环境变量可覆盖）。领奖地址已登记 0x00f66c…8888（只填地址、未连钱包）。
- **tag 挂载方式（注册后官方指引 + celo-org/attribution-tags 文档实查）**：ERC-8021 Schema 0 后缀追加到每笔交易 calldata 末尾；Textile 兑换按 loops.house FAQ 原文把 tag 追加到 `transactions.swap.data`。后缀编码已按官方线格式自实现（`src/attribution.mjs`），并用 SDK 文档示例向量（"celo" → 0x63656c6f0400…8021）单测验证一致。
- **文档实查（不编造参数）**：Textile RFQ API v2（api.textilecredit.com/v2；preview 免费、firm quote 走 TakerControl EIP-712 证明或 API key；Reactor 0xa9AA0a…35b3 与官方地址簿一致）；ERC-8004 Identity Registry 0x8004A169…a432（docs.celo.org）；走廊代币地址/小数以 Textile 地址簿为准（cNGN 6 位、IDRX 2 位、wFIAT 18 位——与 VERIFICATION 附 2 的 18 位口径冲突处以 Textile 官方地址簿为准，代码里逐币种标注）。
- **收款人定版**：Celo Community Fund（治理合约）0xD533Ca259b330c7A88f74E000a3FaEa2d63B7972。证据：CeloScan 公开标签 "Celo: Community Fund" + Celo 官方论坛帖（Community Fund 即 Governance 合约）+ mondo.celo.org 治理页三处一致。团队外、公开可核、非队友地址。
- **建造产物**：package.json（viem 唯一依赖）、src/{config,attribution,policy,textile,ledger,run-remittance}.mjs、scripts/{register-identity,swap-textile,pay-recipient}.mjs、agent.json、test/{attribution,policy}.test.mjs、README.md、.env.example。全部脚本默认只打印待签 payload（仓库不持私钥），带 --verify 回查收据。
- **自测**：单测 13/13 通过（政策引擎 8 项含自付拒绝/滑点/日限额；后缀向量/往返/防重复 tag 5 项）。实况 dry-run（只读）跑通：Textile preview 实时报价 0.10 USD₮ → ≈354.46 wCOP，政策判定 ALLOW；register/pay/swap 三脚本 payload 路径均实跑验证（pay 在余额 0 时正确拒绝）。
- **⚠️ 金额风险（实查发现，须主会话知悉）**：Textile 文档明示主网 firm quote 默认最低名义额 $1，而水龙头只发 0.10 USD₮。preview 接受 0.10，但 firm quote 是否成交由做市商在执行时决定；swap 金额已做成 config（SWAP_AMOUNT_USDT），脚本遇 no_quote 不花钱直接报。若执行时被拒，备选：多次领水龙头（若规则允许）或请号主定夺是否自费补足到 $1（未定前不许动钱）。
- **水龙头口径修订（主会话同步）**：两池都必须连钱包领取、无填地址入口，池子未空（Active）。领取并入号主签名批次第 0 步（见签名清单修订）。

## 复检记录

- 第 0 轮：见上（开工拦截，非质量问题）。
- 第一遍（第 1 轮建造自查，2026-12-07 12:3x）：完整性/格式/明显缺陷——单测首跑发现 3 处并已当场修复：①ERC-8021 标记常量少写一组 8021（28 字符→32 字符/16 字节）；②测试里 SDK 向量期望值多写一组 8021（以 ERC-8021 规范布局 [code][len][schema][marker:16B] 复核后改测试，实现无误）；③package.json 的 test 目录通配在本机 Node 下跑偏，改为显式文件列表。修后 13/13 通过；三脚本 payload 路径实跑（register calldata 末尾后缀人工解码 = celo_3ad97156523a + len 0x11 + schema 0x00 + marker ✓；pay 在余额 0 时正确拒绝 exit 2）；实况 dry-run 全流程跑通（balances/preview/policy ALLOW/台账落盘）。
- 第二遍（换角度，子代理评委视角审查中）：重点查政策绕过路径、多做市商 bundle 时 tag 追加、decimals 量纲、README 宣称与代码一致性；结论回来后逐条修并记于此。
- 第二遍结论与逐条修复（2026-12-07 12:31–12:45，子代理只读审查 + 本会话修复）：子代理通读全部源码并对照 attribution-tags/Textile/docs.celo.org/ERC-8004 原文，实跑测试与 demo。共 8 条（高 2 / 中 5 / 完整性 1）+ 低危若干：
  - 【高·已修】报价 60 秒 TTL 与「先 approve 后 swap」人工签名顺序冲突（官方走法是提前 approve）：新增 `swap-textile.mjs --preapprove`（报价前先授权 Reactor）；报价流程改 allowance 感知（额度够只打印 swap）；打印前校验剩余有效期 <120 秒直接拒；README 签名清单同步改版（预授权升为第 2 步）。
  - 【高·已修】日限额记账靠自愿跑 --verify 可绕：台账在 payload 打印时即记 swap_payload_prepared 占位支出，spentTodayUsdt 按 rfqId 去重统计「已广播 ∪ 已备付」，付款腿广播亦计入；--verify 金额改取报价文件的真实 takerPays。
  - 【中·已修】firmRate=0 时滑点检查被跳过（fail-open）：policy 改 fail-closed；顺修过期 NaN 静默失效、滑点 bps 向上取整；+3 条单测。
  - 【中·已修】付款腿政策复检是假动作 + 领奖钱包不在自付黑名单：新增专用 evaluatePayout（实时 preview 折算 USD₮ 等值过限额）；自付黑名单把活动钱包+领奖钱包写死在 policy 代码（HARD_OWN_WALLETS）；+2 条单测。
  - 【中·已修】对 API 返回 payload 零校验：prepareApprovalTx 解码断言 (token, spender, 金额=takerPays)，prepareSwapTx 断言 to==quote.spender，不符拒绝打印；TEXTILE_REACTOR 用作参照提示。
  - 【中·已修】USD₮ approve(0) 重置规则：先读 allowance，非零且不足先打印 approve(0) 再 approve(takerPays)，足够则不打印授权。
  - 【中·已修】Attribution 后缀合并语义：appendSuffix 改为解析并合并已有 Schema 0 后缀的 codes（官方 SDK 行为），toDataSuffix 支持多 code；+1 条合并单测。
  - 【完整性·属实未解】仓库未推 GitHub、三笔链上证据全空——当前最大风险，非代码问题：推仓由主会话浏览器建仓（gh CLI 未登录）；链上动作等号主签名批次；README 的 pending 标注属实。
  - 【低危·已顺手修】takerPays>sellAmount 断言；两脚本走廊名守卫；金额拒绝指数记法；README 三处与代码对齐；付款标签随自定义地址变化。未改：agent.json 的 image/registrations（可选；registrations 注册后回填）。
  - 修复后复验：npm test 19/19 全过；demo 实时跑通；--preapprove 冒烟通过（calldata=approve(Reactor, 0.10 USD₮)）；空余额/未知走廊守卫按预期退出。本地提交 d6850e3。
- **复检状态：两遍完成，第二遍发现已逐条修完并复验，代码层面到改无可改；剩余风险全在链下执行（推仓 + 号主签名批次 + 0.10 USD₮ 下 firm quote 是否成交），已如实列明。**

## 合并轮（2026-12-07 12:53–12:56 CST，当时记）— FairGate 并入本仓，一份作品投 Track 1+2

- **背景（号主 12:52 拍板）**：主会话浏览器实查确认 loops.house 一账号只有一个项目名额（界面无第二个项目入口，官方口径为「一个项目可投多条赛道」）。原定「CorridorPay 投 Track 1、FairGate 独立投 Track 2」的两份方案作废，改为合并成一份作品：CorridorPay 为主体（Track 1），FairGate 为内置付费网关模块（Track 2），共用本仓、本 tag、本主身份。
- **合并了什么**：以 work2（FairGate 独立仓，HEAD f691ff1）的 `git archive HEAD` 只导出已跟踪文件，解入本仓 `fairgate/` 子目录，共 23 个文件：`src/`（10 个 .js：server/gate/auth/pairing/quota/vault/x402/chain/config/agent-client）、`scripts/`（build-portal/check-agent/gen-wallets/register-8004）、`portal/console.template.html`、`portal/portal.config.example.json`、`test/core.test.js`、`package.json`、`package-lock.json`、`.env.example`、`.gitignore`、`README.md`（即 fairgate/README.md）、`RECHECK.md`（模块自身复检记录，随模块保留）。未用文件系统裸拷贝，杜绝把未跟踪文件带进来。
- **剔除了什么（密钥红线核对）**：`.keys/`（service/agent/agent2 私钥与门户配置）、`.env`（含 Agent Vault token 与 CONSOLE_URL 实值）、`node_modules/`、`data/`、`portal/console.html`（构建产物，含实值哈希）一律未进仓——与 work2 的 .gitignore 名单逐项一致；复制后另行全仓扫描 `av_` token 前缀、演示密码、私钥形态的 64 位 hex，除零地址外零命中。`fairgate/.gitignore` 随模块保留，今后在本仓内继续对 fairgate/.keys、fairgate/.env、fairgate/portal/console.html 生效。
- **路径与依赖**：FairGate 的 config 以模块文件位置推导 root（非 cwd），移入子目录后 `.env`/`.keys` 仍指向 fairgate/ 自身，路径零改动；fairgate/ 内 `npm ci` 按其 package-lock 装 92 包（express/viem/@celo/attribution-tags），与根目录依赖互不干扰。
- **测试结果（合并后各跑一遍）**：根目录 `npm test` 19/19 全过（attribution 5 + policy 14，与合并前一致）；`fairgate/` 内 `npm test` 10/10 全过（auth/pairing/quota/vault/x402 离线单测，与独立仓时一致）。合并前后两套均无一处因路径变更失败。
- **顶层 README 重写**：改为一个产品叙事——Module A CorridorPay 核心（Track 1：走廊政策闸 → Textile FX 兑换 → 团队外付款）+ Module B FairGate（Track 2：Agent Vault 登录、按账户配额、x402 按次付费），两模块各自的演示路径、地址与证据位置分节写清；Track 要求对照表扩为两赛道各一份；签名清单新增第 6 步（FairGate 三笔注资）。`agent.json` 不动——主身份仍是 CorridorPay agent（活动钱包 0x111111…fefa）；FairGate 的 service/买方 agent 钱包在 README 中明确标注为「演示中的买方参与方」，不冒充主身份。
- **docs/ 签名页**：仅在副标题下加一行 FairGate 控制台入口链接（https://pandichang.github.io/fairgate/），签名逻辑零改动；改后提取页面内联 JS 做 `node --check` 语法校验通过（原有 JSON 数据块不计），根目录测试复跑 19/19 未受影响。
- **与迎娣 Payguard 的差异（合并后仍成立）**：迎娣作品是买方侧付款审批守卫（一道闸决定「自家 agent 能不能付这笔钱」，投 Track 2+4，含 Altana 变体）。本作品 Track 1 是汇款走廊产品（政策对象是跨境走廊，执行是真实 Textile FX 兑换 + 向 Celo Community Fund 的团队外付款）；Track 2 模块是卖方侧网关（主体是卖 API 的人，机制是 Agent Vault 登录绑定账户 + 按账户配额 + x402 结算收费）。市场侧别（买方/卖方）、机制（审批守卫/登录配额网关）、代码（三套实现各不相同）均不同，共同祖先只有「agent 动钱前先过一道检查」这一抽象想法；合并没有把两边拉近，反而把我方 Track 2 与她的 Track 2 拉开了侧别差异。README 的 Lineage 段已同步写明此对照。
- **遗留（与前轮一致，非合并引入）**：链上证据仍全部 pending——Module A 等号主签名批次（水龙头→注册→预授权→TakerControl→兑换→付款），Module B 等三笔注资到账后跑真链演示；提交表单由主会话在证据齐后填写。
