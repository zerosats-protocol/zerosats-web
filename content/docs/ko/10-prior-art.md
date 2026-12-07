---
id: prior-art
number: "10"
title: 앞선 이들
---

Zerosats에는 무에서 나온 것이 하나도 없습니다. 모든 부분은 누군가 먼저 상상하고, 만들고, 증명한 것입니다. 사라진 프로젝트도 있고, 메일링 리스트의 글 하나만 남은 것도 있습니다. 그래도 그들은 함께 보여 주었습니다. 프라이버시는 특권이 아니라 수학으로 지킬 수 있는 권리라는 것을. 그 이름들을 여기에 적습니다.

비트코인 자체도 이렇게 태어났습니다. 아홉 쪽짜리 백서는 b-money, Hashcash, Haber와 Stornetta의 타임스탬프, Merkle의 해시 트리를 인용합니다. 각각의 아이디어는 이미 있었지만, 이를 결합해 처음으로 이중 지불 문제를 풀었습니다. Zerosats도 같은 길을 가려 합니다. 검증된 성과를 정직하게 결합하고, 각각이 어디서 왔는지 밝히는 것입니다.

## 10.1 사상

- **1982 · 블라인드 서명과 eCash.** David Chaum은 결제가 지불자를 드러낼 필요가 없음을 보였고, 이후 DigiCash를 세웠습니다. 회사는 1998년 파산했지만 그 생각은 남았습니다.
- **1992 · 사이퍼펑크.** Eric Hughes, Timothy C. May, John Gilmore가 사이퍼펑크 메일링 리스트를 시작했습니다. 이듬해 「사이퍼펑크 선언」은 이렇게 썼습니다. "전자 시대의 열린 사회에는 프라이버시가 필요하다."
- **1997 · Hashcash.** Adam Back은 계산을 비용의 증명으로 썼습니다. 작업 증명의 전신입니다.
- **1998 · b-money.** Wei Dai는 익명의 참여자들이 함께 유지하는 전자 현금을 그렸습니다.
- **1998 · Bit Gold.** Nick Szabo는 공개적으로 검증 가능한 계산으로 희소한 디지털 가치를 만드는 구상을 제시했습니다.
- **2004 · RPOW.** Hal Finney는 재사용 가능한 작업 증명을 만들었습니다. 그는 훗날 최초의 비트코인 송금을 받았습니다.
- **2008 · 비트코인.** Satoshi Nakamoto가 백서를 발표하고 2009년 1월 제네시스 블록을 채굴했습니다. 모든 Zerosats 거래는 비트코인에 기록됩니다. 비트코인이 없었다면 Zerosats도 없습니다.

## 10.2 프로토콜과 암호학

- **Zerocoin, Zerocash, Zcash.** 노트, 커밋먼트, 널리파이어로 이뤄진 비공개 원장 모델은 이 계보에서 왔습니다. Zcash가 회로 버그를 공개한 일은 검토에 끝이 없다는 것을 가르쳐 주었습니다.
- **Groth16.** Jens Groth(2016)의 증명 시스템. Zerosats의 모든 증명이 이를 씁니다.
- **Poseidon.** Grassi, Khovratovich, Rechberger, Roy, Schofnegger가 설계한, 회로 안에서 쓰기 좋은 해시 함수.
- **Taproot.** Pieter Wuille, Jonas Nick, Tim Ruffing, Anthony Towns 등이 쓴 BIP 340–342. 2021년 활성화. Zerosats의 데이터는 Taproot 증인에 담깁니다.
- **Bech32m.** Pieter Wuille의 BIP 350. ZSAT 주소가 이를 기반으로 합니다.
- **Ordinals.** Casey Rodarmor의 인스크립션은 비트코인에 임의의 데이터를 기록하는 공통된 방식을 정착시켰습니다.
- **Shielded Ordinals.** 비트코인 위에서 ordinals의 소유를 비공개로 만든 프로젝트. Zerosats는 그 Groth16 회로를 고쳐 썼습니다(MIT 라이선스).
- **Powers of Tau.** Zerosats의 신뢰 설정이 기반으로 삼은 Hermez / PSE 공개 세리머니의 모든 참여자에게 감사합니다. 정직한 참여자는 한 명이면 충분합니다.

## 10.3 오픈소스 소프트웨어

- **circom, circomlib, circomlibjs, snarkjs**(iden3): 회로를 작성, 컴파일, 증명, 검증하는 데 씁니다.
- **noble과 scure**(Paul Miller): 타원 곡선, 해시, 암호, 비트코인 거래 구성.
- **Bitcoin Core**와 기여자들: 모든 노드가 이에 의존합니다.
- **Preact, Vite, markdown-it, KaTeX**: 이 웹사이트.

전체 라이선스 전문은 각 저장소의 LICENSE 파일에 있습니다.

## 10.4 맺으며

코드를 쓰고, 논문을 내고, 버그를 공개하고, 프라이버시를 위해 목소리를 낸 모든 분께 감사합니다. Zerosats는 같은 길 위에서 한 걸음 더 내딛는 것일 뿐입니다.

비트코인만을 기반으로 삼은 것은, 가장 탈중앙화되어 있고 가장 오랜 시간의 검증을 견뎌 왔기 때문입니다. Zerosats는 새 체인을 만들지 않습니다. 비트코인 위에 비공개 원장을 더할 뿐입니다.
