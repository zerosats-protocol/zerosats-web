# Signet testing / Signet 测试

## Known privacy issue (en)

In frontend version `019860b` and earlier, every market BUY wrote the buyer's wallet identity public key
(`ownerPk` in the ZSAT address) as `buyerPk` in the on-chain BUY record. This lets observers link that ZSAT
identity to the BTC payment address and link multiple purchases by the same identity. Starting with `7301475`,
new BUY transactions use a one-time public key. Records already on chain cannot be withdrawn. The funds in these
notes are unaffected; after upgrading to validator `7be18c529`, balances display correctly.

## 已知隐私问题（zh-CN）

`019860b` 及更早版本的前端，每一笔市场买单都把买方的钱包身份公钥（ZSAT 地址里的 `ownerPk`）
作为 `buyerPk` 写进链上的 BUY 记录。因此，观察者可以把买方的 ZSAT 身份与付款的 BTC 地址关联，
也可以把同一身份的多次买入关联起来。从 `7301475` 起，新买单改用一次性公钥。已经上链的记录无法撤回。
这些票据的资金不受影响；升级到验证器 `7be18c529` 后，余额会正确显示。

## Full privacy: what the relay node sees (en)

A full-privacy transfer is relayed by one node: the node pays the Bitcoin fee and the wallet pays it in privacy
vouchers. To quote and relay, that node receives the transfer's nullifiers and outputs, so it can link the requesting
IP address to those nullifiers. This is expected in the design and is not hidden by the page; use a VPN or Tor if the
IP address matters. The page only relays through a node whose payout script belongs to a valid staked node (on signet
it warns when the node data cannot yet show deviant or outdated nodes; mainnet refuses), checks the quoted fee rate,
size and voucher count, and sends the retry request over HTTPS only.

## 全隐私：中继节点能看到什么（zh-CN）

全隐私转账由一个节点中继：节点付比特币网络费，钱包用隐私券结算。为了报价和中继，这个节点会收到这笔转账的 nullifier
和输出，因此能把发起请求的 IP 地址和这些 nullifier 联系起来。这是设计中预期的情况，网页不会隐藏；如果在意 IP，请用 VPN
或 Tor。网页只通过收款地址属于有效质押节点的节点中继（signet 上节点数据还不能显示作恶或过旧节点时会提示，主网直接拒绝），
并核对报价里的费率、大小和扣券数；补发请求只走 HTTPS。
