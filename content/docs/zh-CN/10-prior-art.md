---
id: prior-art
number: "10"
title: 致敬前辈
---

零聪里没有一样东西是凭空产生的。每一部分都有人先设想过、做出来过、证明过。有些项目已经关闭，有些只留下一封邮件列表里的帖子。但它们一起证明了：隐私不是特权，是可以用数学守住的权利。他们的名字应当写在这里。

比特币本身就是这样诞生的。中本聪的白皮书只有 9 页，引用了 b-money、Hashcash、Haber 与 Stornetta 的时间戳，以及 Merkle 的哈希树。这些想法各自早已存在；组合在一起，第一次解决了双重支付。零聪也想走同样的路：诚实地组合前人验证过的成果，并写明每一样来自哪里。

## 10.1 思想

- **1982 · 盲签名与 eCash。** David Chaum 证明了付款可以不暴露付款人，后来创办 DigiCash。公司在 1998 年破产，这个想法却留了下来。
- **1992 · 密码朋克。** Eric Hughes、Timothy C. May 和 John Gilmore 发起密码朋克邮件列表。一年后，《密码朋克宣言》写道："在电子时代，开放社会需要隐私。"
- **1997 · Hashcash。** Adam Back 用计算来证明付出的代价，这是工作量证明的前身。
- **1998 · b-money。** Wei Dai 描述了一种由匿名参与者共同维护的电子现金。
- **1998 · Bit Gold。** Nick Szabo 设想用可公开验证的计算来产生稀缺的数字价值。
- **2004 · RPOW。** Hal Finney 做出了可重复使用的工作量证明。后来，他收到了第一笔比特币转账。
- **2008 · 比特币。** 中本聪发表白皮书，2009 年 1 月挖出创世区块。每一笔零聪交易都写在比特币上；没有比特币，就没有零聪。

## 10.2 协议与密码学

- **Zerocoin、Zerocash 与 Zcash。** 票据、承诺值和作废符这一套隐私账本模型来自这一脉工作。Zcash 对电路漏洞的公开披露也告诉我们：审查永远没有终点。
- **Groth16。** Jens Groth 于 2016 年提出的证明系统，零聪的每一个证明都用它。
- **Poseidon。** Grassi、Khovratovich、Rechberger、Roy 和 Schofnegger 设计的哈希函数，专为电路内使用。
- **Taproot。** BIP 340–342，由 Pieter Wuille、Jonas Nick、Tim Ruffing、Anthony Towns 等人撰写，2021 年激活。零聪的数据就放在 Taproot 见证里。
- **Bech32m。** BIP 350，Pieter Wuille 撰写。ZSAT 地址格式建立在它之上。
- **Ordinals。** Casey Rodarmor 的铭文为在比特币上写入任意数据确立了通用做法。
- **Shielded Ordinals。** 在比特币上实现 ordinals 的隐私所有权；零聪改编了它的 Groth16 电路（MIT 许可）。
- **Powers of Tau。** 感谢 Hermez / PSE 公开仪式的每一位参与者，零聪的可信设置建立在它之上。只要有一人诚实就足够。

## 10.3 开源软件

- **circom、circomlib、circomlibjs 和 snarkjs**（iden3）：电路用它们编写、编译、生成证明和验证。
- **noble 和 scure**（Paul Miller）：椭圆曲线、哈希、加密和比特币交易构建。
- **Bitcoin Core** 及其贡献者：每个节点都依赖它。
- **Preact、Vite、markdown-it 和 KaTeX**：本网站。

完整的许可证文本见各仓库的 LICENSE 文件。

## 10.4 结语

谢谢所有写下代码、发表论文、公开漏洞、为隐私发声的人。零聪只是在同一条路上，又往前走了一小步。

我们选择比特币作为唯一的基础层，因为它最去中心化，也最经得起时间的考验。零聪不发新链，只在比特币之上加一层隐私账本。
