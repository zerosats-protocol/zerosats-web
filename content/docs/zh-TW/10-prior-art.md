---
id: prior-art
number: "10"
title: 致敬前輩
---

零聰裡沒有一樣東西是憑空產生的。每一部分都有人先設想過、做出來過、證明過。有些專案已經關閉，有些只留下一封郵件列表裡的帖子。但它們一起證明了：隱私不是特權，是可以用數學守住的權利。他們的名字應當寫在這裡。

比特幣本身就是這樣誕生的。中本聰的白皮書只有 9 頁，引用了 b-money、Hashcash、Haber 與 Stornetta 的時間戳，以及 Merkle 的雜湊樹。這些想法各自早已存在；組合在一起，第一次解決了雙重支付。零聰也想走同樣的路：誠實地組合前人驗證過的成果，並寫明每一樣來自哪裡。

## 10.1 思想

- **1982 · 盲簽名與 eCash。** David Chaum 證明了付款可以不暴露付款人，後來創辦 DigiCash。公司在 1998 年破產，這個想法卻留了下來。
- **1992 · 密碼朋克。** Eric Hughes、Timothy C. May 和 John Gilmore 發起密碼朋克郵件列表。一年後，《密碼朋克宣言》寫道："在電子時代，開放社會需要隱私。"
- **1997 · Hashcash。** Adam Back 用計算來證明付出的代價，這是工作量證明的前身。
- **1998 · b-money。** Wei Dai 描述了一種由匿名參與者共同維護的電子現金。
- **1998 · Bit Gold。** Nick Szabo 設想用可公開驗證的計算來產生稀缺的數字價值。
- **2004 · RPOW。** Hal Finney 做出了可重複使用的工作量證明。後來，他收到了第一筆比特幣轉帳。
- **2008 · 比特幣。** 中本聰發表白皮書，2009 年 1 月挖出創世區塊。每一筆零聰交易都寫在比特幣上；沒有比特幣，就沒有零聰。

## 10.2 協議與密碼學

- **Zerocoin、Zerocash 與 Zcash。** 票據、承諾值和作廢符這一套隱私帳本模型來自這一脈工作。Zcash 對電路漏洞的公開披露也告訴我們：審查永遠沒有終點。
- **Groth16。** Jens Groth 於 2016 年提出的證明系統，零聰的每一個證明都用它。
- **Poseidon。** Grassi、Khovratovich、Rechberger、Roy 和 Schofnegger 設計的雜湊函式，專為電路內使用。
- **Taproot。** BIP 340–342，由 Pieter Wuille、Jonas Nick、Tim Ruffing、Anthony Towns 等人撰寫，2021 年啟用。零聰的資料就放在 Taproot 見證裡。
- **Bech32m。** BIP 350，Pieter Wuille 撰寫。ZSAT 位址格式建立在它之上。
- **Ordinals。** Casey Rodarmor 的銘文為在比特幣上寫入任意資料確立了通用做法。
- **Shielded Ordinals。** 在比特幣上實現 ordinals 的隱私所有權；零聰改編了它的 Groth16 電路（MIT 許可）。
- **Powers of Tau。** 感謝 Hermez / PSE 公開儀式的每一位參與者，零聰的可信設定建立在它之上。只要有一人誠實就足夠。

## 10.3 開源軟體

- **circom、circomlib、circomlibjs 和 snarkjs**（iden3）：電路用它們編寫、編譯、生成證明和驗證。
- **noble 和 scure**（Paul Miller）：橢圓曲線、雜湊、加密和比特幣交易構建。
- **Bitcoin Core** 及其貢獻者：每個節點都依賴它。
- **Preact、Vite、markdown-it 和 KaTeX**：本網站。

完整的許可證文本見各儲存庫的 LICENSE 檔案。

## 10.4 結語

謝謝所有寫下程式碼、發表論文、公開漏洞、為隱私發聲的人。零聰只是在同一條路上，又往前走了一小步。

我們選擇比特幣作為唯一的基礎層，因為它最去中心化，也最經得起時間的考驗。零聰不發新鏈，只在比特幣之上加一層隱私帳本。
