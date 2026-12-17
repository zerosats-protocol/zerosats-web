---
id: market
number: "5"
title: 市场
---

<!-- rehearsal-only -->
> [!NOTE]
> 上线第一段还没有开放本章的功能，要等第二段。
<!-- /rehearsal-only -->

铸造结束后，ZSAT 只能通过协议内的市场换成比特币。卖方挂单，买方用一笔比特币交易付款并收到 ZSAT，两边在同一笔交易里同时完成，没有托管方，也没有撮合服务器。

## 5.1 开市条件

市场在铸造结束后，满足以下任一条件时开放：

1. 有效质押节点数不少于 {{const:MIN_VALID_NODES_TO_OPEN}} 个，并连续保持 {{const:OPEN_WARMUP_BLOCKS}} 个区块。
2. 铸造结束 {{const:MARKET_OPEN_FALLBACK_DELAY_BLOCKS}} 个区块（约一周）后仍未开放的，门槛降为 {{const:MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK}} 个有效质押节点，同样需要连续保持 {{const:OPEN_WARMUP_BLOCKS}} 个区块。

市场一旦开放就不再关闭。一个节点要成为有效质押节点，须质押 {{const:MIN_STAKE_ZSAT}} ZSAT。

> [!NOTE]
> 开市门槛只看链上可以核对的数据，不由任何人宣布。网站上的“开市倒计时”是按同一规则算出来的估计值。

## 5.2 挂单和包

卖方用一笔 LIST 交易挂单。一笔挂单可以拆成 1 到 {{const:MAX_LIST_LOTS}} 个包，每个包有固定的 ZSAT 数量和总价，只能整包买走，不能拆开买。每个包的总价不少于 {{const:MIN_LOT_PRICE_SATS}} sats。

卖方挂单时，每个包需预付 {{const:ANCHOR_REFUND_SATS_PER_SHARE}} sats 作为锚定金额。成交或撤单时，这笔钱如数退回卖方。

## 5.3 价格和价位

价格以“每枚 ZSAT 多少 sats”表示，只能取价位表上的整数值。价位之间的间隔随价格升高而变大：

| 价格区间（sats/ZSAT） | 价位间隔 |
| --- | --- |
{{table:PRICE_TICK_FIXED_INTERVALS}}

1,000 sats/ZSAT 以上，每个数量级 S（1,000、10,000……）分三段：S 到 2S 之间间隔 S/10，2S 到 5S 之间间隔 S/4，5S 到 10S 之间间隔 S/2。

## 5.4 买入

买方用一笔 BUY 交易一次买 1 到 {{const:MAX_BUY_LOTS}} 个包。所选的包中只要有一个已经不能买（已成交、已撤单或不存在），整笔 BUY 无效。钱包在构建交易前会先检查，不会让用户付出这样一笔款。

BUY 交易是半隐私的：买方用自己的比特币付款，这一侧在链上公开；买到的 ZSAT 进入买方的隐私地址，金额和归属不公开。

## 5.5 费用

每成交一个包，费用按以下方式结算，全部以比特币支付：

| 谁付 | 金额 | 付给谁 |
| --- | --- | --- |
| 卖方 | 成交价的 {{bps:REFERRER_FEE_BPS}} | 买方绑定的引荐人；买方没有引荐人时，付给无引荐人地址（第 1 章） |
| 卖方 | 成交价的 {{bps:NODE_FEE_BPS}} | 挂单确认时分配给它的节点：由区块哈希从该区块的有效质押节点（见第 1 章）中选出，不是转发该挂单的节点；没有这样的节点时，付给无引荐人地址 |
| 买方 | 每笔 BUY 固定 {{const:BUYER_FIXED_FEE_SATS}} sats | 该 BUY 中第一个 lot 的分配节点 |

比例计算向下取整，零头归卖方。引荐人在 CLAIM 交易里登记收款地址之前，原本付给他的那部分同样付给无引荐人地址。

## 5.6 现价

“现价”是协议对市场价格的参考值，用于计算挂单销毁（第 5.7 节）。它按以下规则变化：

- **开市价**：铸造最后到达的那个阶段的价格。
- **评估时点**：每 {{const:PRICE_EVAL_INTERVAL_BLOCKS}} 个区块评估一次，每次最多变动一个价位。
- **按成交调整**：只统计总额不少于 {{const:MIN_BUY_TOTAL_SATS}} sats 的 BUY。窗口内这样的 BUY 至少有 {{const:PRICE_MIN_SALES_FOR_ADJUSTMENT}} 笔时，取按成交量加权的中位价。中位价低于现价，现价下调一个价位；中位价高于现价，并且现价上的挂单已全部卖完，现价上调一个价位。
- **无人买入时下调**：现价上还有挂单，且距上次价格变动已满 {{const:PRICE_NO_BUYER_TIMEOUT_BLOCKS}} 个区块时，现价下调一个价位。
- **下跌限速**：在任意 {{const:PRICE_DOWN_WINDOW_BLOCKS}} 个区块内，现价最多下跌 {{const:MAX_PRICE_DOWN_TICKS_PER_WINDOW}} 个价位。上涨不设限制。

## 5.7 低于现价挂单的销毁

挂单价可以低于现价，但卖方要在挂单时额外销毁一部分 ZSAT。每个包单独计算销毁比例：

```latex
\text{burnBps} = \min\left(\left\lfloor \frac{(P_{\text{current}} - P_{\text{list}}) \times 10000}{P_{\text{current}}} \right\rfloor,\ {{const:MAX_LISTING_BURN_BPS}}\right)
```

销毁数量等于该包的 ZSAT 数量乘以 burnBps ÷ 10,000，在挂单时一并销毁，撤单也不退回。挂单价不低于现价时不销毁。

> [!EXAMPLE]
> 现价 40 sats/ZSAT，挂单价 36。burnBps = ⌊(40 − 36) × 10000 ÷ 40⌋ = 1,000，即 10%。挂出 1,000 ZSAT 的包，需另外销毁 100 ZSAT。

这条规则让低价抛售有成本，但成本有上限：销毁比例最高 {{bps:MAX_LISTING_BURN_BPS}}。
