---
id: prior-art
number: "10"
title: Những người đi trước
---

Không có gì trong Zerosats được tạo ra từ hư không. Mỗi phần đều đã có người hình dung, xây dựng hoặc chứng minh trước. Có dự án đã không còn; có dự án chỉ còn lại một bài đăng trên danh sách thư. Nhưng cùng nhau, họ đã cho thấy quyền riêng tư không phải đặc quyền, mà là một quyền mà toán học có thể bảo vệ. Tên của họ xứng đáng được ghi ở đây.

Chính Bitcoin cũng ra đời như vậy. Sách trắng chín trang của nó trích dẫn b-money, Hashcash, phương pháp đóng dấu thời gian của Haber và Stornetta, và cây băm của Merkle. Mỗi ý tưởng đã có sẵn; khi kết hợp lại, lần đầu tiên chúng giải được bài toán chi tiêu hai lần. Zerosats cố gắng đi theo con đường ấy: kết hợp trung thực những thành quả đã được kiểm chứng, và nói rõ mỗi phần đến từ đâu.

## 10.1 Ý tưởng

- **1982 · Chữ ký mù và eCash.** David Chaum chỉ ra rằng một khoản thanh toán không cần để lộ người trả, rồi sau đó lập ra DigiCash. Công ty phá sản năm 1998; ý tưởng thì không.
- **1992 · Cypherpunk.** Eric Hughes, Timothy C. May và John Gilmore lập danh sách thư cypherpunk. Một năm sau, *Tuyên ngôn Cypherpunk* viết: "Quyền riêng tư là điều cần thiết cho một xã hội mở trong thời đại điện tử."
- **1997 · Hashcash.** Adam Back dùng tính toán làm bằng chứng của chi phí, tiền thân của bằng chứng công việc.
- **1998 · b-money.** Wei Dai mô tả một loại tiền điện tử do những người tham gia ẩn danh cùng duy trì.
- **1998 · Bit Gold.** Nick Szabo đề xuất giá trị số khan hiếm được tạo ra bằng tính toán có thể kiểm chứng công khai.
- **2004 · RPOW.** Hal Finney xây dựng bằng chứng công việc có thể tái sử dụng. Về sau, ông nhận giao dịch bitcoin đầu tiên.
- **2008 · Bitcoin.** Satoshi Nakamoto công bố sách trắng và đào khối khởi nguyên vào tháng 1 năm 2009. Mọi giao dịch Zerosats đều được ghi lên Bitcoin; không có Bitcoin thì không có Zerosats.

## 10.2 Giao thức và mật mã

- **Zerocoin, Zerocash và Zcash.** Mô hình sổ cái riêng tư gồm note, cam kết và nullifier đến từ dòng nghiên cứu này. Việc Zcash công khai các lỗi mạch dạy rằng rà soát không bao giờ là đủ.
- **Groth16.** Hệ thống bằng chứng của Jens Groth (2016). Mọi bằng chứng của Zerosats đều dùng nó.
- **Poseidon.** Hàm băm do Grassi, Khovratovich, Rechberger, Roy và Schofnegger thiết kế, phù hợp để dùng bên trong mạch.
- **Taproot.** BIP 340–342 của Pieter Wuille, Jonas Nick, Tim Ruffing, Anthony Towns và những người khác, kích hoạt năm 2021. Dữ liệu Zerosats nằm trong witness của Taproot.
- **Bech32m.** BIP 350 của Pieter Wuille. Địa chỉ ZSAT được xây dựng trên nó.
- **Ordinals.** Inscription của Casey Rodarmor đã tạo ra một cách chung để ghi dữ liệu tùy ý lên Bitcoin.
- **Shielded Ordinals.** Quyền sở hữu ordinals riêng tư trên Bitcoin, với các mạch Groth16 mà Zerosats đã điều chỉnh để dùng (giấy phép MIT).
- **Powers of Tau.** Cảm ơn mọi người tham gia nghi thức công khai Hermez / PSE mà thiết lập của Zerosats dựa vào. Chỉ cần một người trung thực là đủ.

## 10.3 Phần mềm mã nguồn mở

- **circom, circomlib, circomlibjs và snarkjs** (iden3): các mạch được viết, biên dịch, chứng minh và xác minh bằng chúng.
- **noble và scure** (Paul Miller): đường cong elliptic, hàm băm, mã hóa và dựng giao dịch Bitcoin.
- **Bitcoin Core** và những người đóng góp: mọi nút đều dựa vào nó.
- **Preact, Vite, markdown-it và KaTeX**: trang web này.

Toàn văn giấy phép có trong tệp LICENSE của mỗi kho mã.

## 10.4 Lời kết

Cảm ơn tất cả những ai đã viết mã, công bố bài báo, công khai lỗi và lên tiếng vì quyền riêng tư. Zerosats chỉ là thêm một bước nhỏ trên cùng con đường ấy.

Chúng tôi chọn Bitcoin làm lớp nền duy nhất vì nó phi tập trung nhất và đã chịu thử thách của thời gian lâu nhất. Zerosats không tạo chuỗi mới. Nó thêm một sổ cái riêng tư lên trên Bitcoin.
