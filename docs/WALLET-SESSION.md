# Wallet session lifecycle

An empty `getAccounts()` result means the extension is locked. The page keeps the connected session and shows a quiet
unlock hint. A failed or unavailable lookup also leaves the session alone; the next focus check can try again. When the
first reported account differs from the connected address, the page clears the session and asks for a new connection.

The derived wallet, including its key material, exists only in page memory during a connection. It is never written to
localStorage, sessionStorage, IndexedDB, a URL, or another persistent store. After 30 minutes without user activity,
or 30 minutes hidden, the page clears that memory and asks for a fresh connection. It compares wall clock timestamps
on activity, visibility changes, and a periodic check, since background timers can be throttled.

This is a wallet-side safety choice, not a consensus rule. Locking the extension protects the extension's own Bitcoin
signing operations: a later signature request still needs its unlock. The derived keys already reside in this page's
memory while connected, so a brief extension lock does not remove them. The idle limit bounds that exposure when the
page is left unattended.

LIST anchor presignatures are different: they are not secrets. Each one is a SIGHASH_SINGLE|ANYONECANPAY signature
over one lot's anchor, made to be published by nodes for any buyer, and it cannot spend anything else. Until each lot
closes they stay in localStorage, namespaced by network and a hash of the wallet identity, so a refresh or a
closed tab does not lose them: the next wallet connection or market page visit uploads them again.

## 预签名分发

节点只在内存里保存锚点预签名，节点之间不会互相转发。卖家浏览器在每包关闭前保留预签名，并根据每个一致节点的
statusView `presigned` 状态补传缺失的包；售出或撤单后才清除。主网上线前需要验证器支持节点持久化或节点间
转发预签名。
