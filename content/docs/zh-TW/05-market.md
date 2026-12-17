---
id: market
number: "5"
title: 市場
---

<!-- rehearsal-only -->
> [!NOTE]
> 上線第一階段還沒有開放本章的功能，要等第二階段。
<!-- /rehearsal-only -->

鑄造結束後，ZSAT 只能透過協議內的市場換成比特幣。賣方掛單，買方用一筆比特幣交易付款並收到 ZSAT，兩邊在同一筆交易裡同時完成，沒有託管方，也沒有撮合伺服器。

## 5.1 開市條件

市場在鑄造結束後，滿足以下任一條件時開放：

1. 有效質押節點數不少於 {{const:MIN_VALID_NODES_TO_OPEN}} 個，並連續保持 {{const:OPEN_WARMUP_BLOCKS}} 個區塊。
2. 鑄造結束 {{const:MARKET_OPEN_FALLBACK_DELAY_BLOCKS}} 個區塊（約一週）後仍未開放的，門檻降為 {{const:MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK}} 個有效質押節點，同樣需要連續保持 {{const:OPEN_WARMUP_BLOCKS}} 個區塊。

市場一旦開放就不再關閉。一個節點要成為有效質押節點，須質押 {{const:MIN_STAKE_ZSAT}} ZSAT。

> [!NOTE]
> 開市門檻只看鏈上可以核對的資料，不由任何人宣佈。網站上的“開市倒計時”是按同一規則算出來的估計值。

## 5.2 掛單和包

賣方用一筆 LIST 交易掛單。一筆掛單可以拆成 1 到 {{const:MAX_LIST_LOTS}} 個包，每個包有固定的 ZSAT 數量和總價，只能整包買走，不能拆開買。每個包的總價不少於 {{const:MIN_LOT_PRICE_SATS}} sats。

賣方掛單時，每個包需預付 {{const:ANCHOR_REFUND_SATS_PER_SHARE}} sats 作為錨定金額。成交或撤單時，這筆錢如數退回賣方。

## 5.3 價格和價位

價格以“每枚 ZSAT 多少 sats”表示，只能取價位表上的整數值。價位之間的間隔隨價格升高而變大：

| 價格區間（sats/ZSAT） | 價位間隔 |
| --- | --- |
{{table:PRICE_TICK_FIXED_INTERVALS}}

1,000 sats/ZSAT 以上，每個數量級 S（1,000、10,000……）分三段：S 到 2S 之間間隔 S/10，2S 到 5S 之間間隔 S/4，5S 到 10S 之間間隔 S/2。

## 5.4 買入

買方用一筆 BUY 交易一次買 1 到 {{const:MAX_BUY_LOTS}} 個包。所選的包中只要有一個已經不能買（已成交、已撤單或不存在），整筆 BUY 無效。錢包在構建交易前會先檢查，不會讓使用者付出這樣一筆款。

BUY 交易是半隱私的：買方用自己的比特幣付款，這一側在鏈上公開；買到的 ZSAT 進入買方的隱私位址，金額和歸屬不公開。

## 5.5 費用

每成交一個包，費用按以下方式結算，全部以比特幣支付：

| 誰付 | 金額 | 付給誰 |
| --- | --- | --- |
| 賣方 | 成交價的 {{bps:REFERRER_FEE_BPS}} | 買方繫結的引薦人；買方沒有引薦人時，付給無引薦人位址（第 1 章） |
| 賣方 | 成交價的 {{bps:NODE_FEE_BPS}} | 掛單確認時分配給它的節點：由區塊雜湊從該區塊的有效質押節點（見第 1 章）中選出，不是轉送該掛單的節點；沒有這樣的節點時，付給無引薦人位址 |
| 買方 | 每筆 BUY 固定 {{const:BUYER_FIXED_FEE_SATS}} sats | 該 BUY 中第一個 lot 的分配節點 |

比例計算向下取整，零頭歸賣方。引薦人在 CLAIM 交易裡登記收款位址之前，原本付給他的那部分同樣付給無引薦人位址。

## 5.6 現價

“現價”是協議對市場價格的參考值，用於計算掛單銷燬（第 5.7 節）。它按以下規則變化：

- **開市價**：鑄造最後到達的那個階段的價格。
- **評估時點**：每 {{const:PRICE_EVAL_INTERVAL_BLOCKS}} 個區塊評估一次，每次最多變動一個價位。
- **按成交調整**：只統計總額不少於 {{const:MIN_BUY_TOTAL_SATS}} sats 的 BUY。視窗內這樣的 BUY 至少有 {{const:PRICE_MIN_SALES_FOR_ADJUSTMENT}} 筆時，取按成交量加權的中位價。中位價低於現價，現價下調一個價位；中位價高於現價，並且現價上的掛單已全部賣完，現價上調一個價位。
- **無人買入時下調**：現價上還有掛單，且距上次價格變動已滿 {{const:PRICE_NO_BUYER_TIMEOUT_BLOCKS}} 個區塊時，現價下調一個價位。
- **下跌限速**：在任意 {{const:PRICE_DOWN_WINDOW_BLOCKS}} 個區塊內，現價最多下跌 {{const:MAX_PRICE_DOWN_TICKS_PER_WINDOW}} 個價位。上漲不設限制。

## 5.7 低於現價掛單的銷燬

掛單價可以低於現價，但賣方要在掛單時額外銷燬一部分 ZSAT。每個包單獨計算銷燬比例：

```latex
\text{burnBps} = \min\left(\left\lfloor \frac{(P_{\text{current}} - P_{\text{list}}) \times 10000}{P_{\text{current}}} \right\rfloor,\ {{const:MAX_LISTING_BURN_BPS}}\right)
```

銷燬數量等於該包的 ZSAT 數量乘以 burnBps ÷ 10,000，在掛單時一併銷燬，撤單也不退回。掛單價不低於現價時不銷燬。

> [!EXAMPLE]
> 現價 40 sats/ZSAT，掛單價 36。burnBps = ⌊(40 − 36) × 10000 ÷ 40⌋ = 1,000，即 10%。掛出 1,000 ZSAT 的包，需另外銷燬 100 ZSAT。

這條規則讓低價拋售有成本，但成本有上限：銷燬比例最高 {{bps:MAX_LISTING_BURN_BPS}}。
