---
id: prior-art
number: "10"
title: 先人たち
---

Zerosats の中に、無から生まれたものはひとつもありません。どの部分も、誰かが先に構想し、作り、証明したものです。もう存在しないプロジェクトもあれば、メーリングリストの投稿ひとつしか残っていないものもあります。それでも彼らは共に、プライバシーは特権ではなく、数学で守れる権利だと示しました。その名をここに記します。

Bitcoin 自体もこうして生まれました。9 ページのホワイトペーパーは、b-money、Hashcash、Haber と Stornetta のタイムスタンプ、Merkle のハッシュツリーを引用しています。どの考えもすでに存在していましたが、組み合わせることで初めて二重支払いの問題が解かれました。Zerosats も同じ道を歩もうとしています。実績のある成果を誠実に組み合わせ、それぞれがどこから来たのかを明記することです。

## 10.1 思想

- **1982 · ブラインド署名と eCash。** David Chaum は、支払いが支払者を明かす必要はないことを示し、のちに DigiCash を創業しました。会社は 1998 年に破産しましたが、その考えは残りました。
- **1992 · サイファーパンク。** Eric Hughes、Timothy C. May、John Gilmore がサイファーパンクのメーリングリストを始めました。翌年の『サイファーパンク宣言』はこう記しています。「電子の時代において、開かれた社会にはプライバシーが必要である。」
- **1997 · Hashcash。** Adam Back は計算をコストの証明として使いました。プルーフ・オブ・ワークの原型です。
- **1998 · b-money。** Wei Dai は匿名の参加者が共同で維持する電子現金を描きました。
- **1998 · Bit Gold。** Nick Szabo は、公開で検証できる計算によって希少なデジタル価値を生む仕組みを提案しました。
- **2004 · RPOW。** Hal Finney は再利用可能なプルーフ・オブ・ワークを作りました。のちに彼は最初の bitcoin 送金を受け取ります。
- **2008 · Bitcoin。** Satoshi Nakamoto がホワイトペーパーを公開し、2009 年 1 月にジェネシスブロックを採掘しました。Zerosats の取引はすべて Bitcoin に書き込まれます。Bitcoin がなければ Zerosats もありません。

## 10.2 プロトコルと暗号

- **Zerocoin、Zerocash、Zcash。** ノート、コミットメント、ナリファイアという非公開台帳のモデルは、この系譜から来ています。Zcash が回路の不具合を公開したことは、レビューに終わりはないことを教えてくれました。
- **Groth16。** Jens Groth（2016 年）による証明方式。Zerosats のすべての証明がこれを使います。
- **Poseidon。** Grassi、Khovratovich、Rechberger、Roy、Schofnegger が設計した、回路内での利用に適したハッシュ関数。
- **Taproot。** Pieter Wuille、Jonas Nick、Tim Ruffing、Anthony Towns らによる BIP 340–342。2021 年に有効化。Zerosats のデータは Taproot のウィットネスに置かれます。
- **Bech32m。** Pieter Wuille による BIP 350。ZSAT アドレスはこれに基づいています。
- **Ordinals。** Casey Rodarmor のインスクリプションは、Bitcoin に任意のデータを書き込む共通の方法を確立しました。
- **Shielded Ordinals。** Bitcoin 上で ordinals の所有を非公開にするプロジェクト。Zerosats はその Groth16 回路を改変して使っています（MIT ライセンス）。
- **Powers of Tau。** Zerosats のセットアップの土台となった、Hermez / PSE の公開セレモニーのすべての参加者に感謝します。正直な参加者は 1 人いれば十分です。

## 10.3 オープンソースソフトウェア

- **circom、circomlib、circomlibjs、snarkjs**（iden3）：回路の記述、コンパイル、証明、検証に使っています。
- **noble と scure**（Paul Miller）：楕円曲線、ハッシュ、暗号、Bitcoin 取引の構築。
- **Bitcoin Core** とその貢献者：すべてのノードが依存しています。
- **Preact、Vite、markdown-it、KaTeX**：このウェブサイト。

ライセンスの全文は、各リポジトリの LICENSE ファイルにあります。

## 10.4 結びに

コードを書き、論文を発表し、不具合を公開し、プライバシーのために声を上げてきたすべての人に感謝します。Zerosats は、同じ道をもう一歩だけ進むものです。

基盤を Bitcoin だけにしたのは、それが最も分散しており、最も時の試練に耐えてきたからです。Zerosats は新しいチェーンを作りません。Bitcoin の上にプライベートな台帳を加えます。
