---
id: abstract
number: "0"
title: Tóm tắt
---

<!-- rehearsal-only -->
> [!WARNING]
> **Đây là trang diễn tập.** Trang này diễn tập việc ra mắt trên mạng signet của Bitcoin theo quy tắc của mainnet. Coin diễn tập không có giá trị, sẽ bị hủy khi kết thúc diễn tập và không được chuyển sang mainnet. Khóa chứng minh do một mình dự án tạo ra, nên dự án có thể giả mạo chứng minh trên mạng này.
>
> Việc ra mắt gồm hai giai đoạn. Giai đoạn đầu chỉ mở **đúc** và **đăng ký giới thiệu**. Nhận, chuyển, thị trường, phiếu riêng tư và đặt cọc nút mạng phải chờ giai đoạn hai, chưa ấn định thời điểm. Tài liệu này cũng mô tả các chức năng đó, nhưng hiện chưa dùng được.
<!-- /rehearsal-only -->

Zerosats (ZSAT) là một token chỉ tồn tại ở dạng được che chắn. Dữ liệu của nó được ghi lên Bitcoin, và các quy tắc được thực thi bởi phần mềm xác thực. Số dư, số tiền và người nhận không được công khai. Bất kỳ ai cũng có thể chạy một nút mạng, dựng lại cùng một trạng thái công khai từ các khối Bitcoin theo cùng quy tắc, và tự kiểm tra.

## 0.1 Vấn đề

Sổ cái của Bitcoin hoàn toàn công khai. Khi một địa chỉ đã gắn với danh tính, mọi khoản thu chi trong quá khứ và tương lai của nó đều có thể bị truy vết. Zerosats bổ sung trên Bitcoin một sổ cái chứng minh được các quy tắc mà không để lộ người nắm giữ. Giao dịch vẫn do Bitcoin sắp thứ tự và xác nhận; ai giữ bao nhiêu ZSAT thì chỉ người nắm giữ biết.

## 0.2 Cách hoạt động

1. **Dữ liệu được ghi lên Bitcoin.** Mỗi giao dịch Zerosats là một nhóm giao dịch Bitcoin, với phần dữ liệu đã mã hóa nằm trong dữ liệu witness của Taproot. Bitcoin lo việc sắp thứ tự và xác nhận; Zerosats không có chuỗi đồng thuận riêng.
2. **Số dư là các note.** Số dư ZSAT là các note riêng tư do khóa cục bộ kiểm soát. Trên chuỗi chỉ xuất hiện cam kết (commitment) của note, không bao giờ có giá trị hay chủ sở hữu.
3. **Bằng chứng không tiết lộ giữ vững quy tắc.** Khi chi tiêu, người nắm giữ tạo một bằng chứng rằng các note đầu vào là của mình, chưa bị chi và có tổng bằng đầu ra, mà không tiết lộ các giá trị đó. Hệ thống bằng chứng là Groth16.
4. **Mỗi nút mạng tự phát lại độc lập.** Các nút xử lý khối Bitcoin theo thứ tự và mỗi nút tính ra cùng một gốc trạng thái. Các nút không bỏ phiếu về số dư; khi gốc trạng thái không khớp, nút sẽ cảnh báo để người vận hành kiểm tra.

## 0.3 Phát hành và thị trường

<!-- referral-zsat -->
Tổng cung là {{const:TOTAL_SUPPLY_ZSAT}} ZSAT, toàn bộ được tạo qua đúc công khai, không giữ lại phần nào. Mỗi phần đúc mang lại cho người đúc {{const:ZSAT_PER_SHARE}} ZSAT và tạo thêm {{const:REFERRAL_REWARD_ZSAT_PER_SHARE}} ZSAT làm thưởng giới thiệu; nếu không có người giới thiệu, khoản thưởng này được ghi vào địa chỉ không người giới thiệu (Chương 1). Việc đúc diễn ra qua {{const:MINT_STAGE_COUNT}} giai đoạn, mỗi giai đoạn {{const:MINT_STAGE_SHARES}} phần, giá tăng dần theo giai đoạn.
<!-- /referral-zsat -->
<!-- referral-btc -->
Tổng cung là {{const:TOTAL_SUPPLY_ZSAT}} ZSAT, toàn bộ được tạo qua đúc công khai, không giữ lại phần nào. Mỗi phần đúc mang lại cho người đúc {{const:ZSAT_PER_SHARE}} ZSAT. Việc giới thiệu không tạo ra ZSAT: một lần MINT có người giới thiệu trả 10% giá bằng bitcoin cho người giới thiệu (4.5). Việc đúc diễn ra qua {{const:MINT_STAGE_COUNT}} giai đoạn, mỗi giai đoạn {{const:MINT_STAGE_SHARES}} phần, giá tăng dần theo từng giai đoạn.
<!-- /referral-btc -->

Sau khi đúc kết thúc, người nắm giữ có thể niêm yết ZSAT để bán trên thị trường của giao thức. Mỗi giao dịch mua bán được thanh toán nguyên tử trong một giao dịch Bitcoin, không có bên lưu ký (Chương 5).

## 0.4 Những điều Zerosats không làm

- Không có địa chỉ ZSAT công khai. Mọi ZSAT chỉ di chuyển giữa các địa chỉ được che chắn; phía thanh toán bằng Bitcoin là công khai.
- Không có khóa nào chạm được vào số dư. Không ai có thể đóng băng, lạm phát hay sửa số dư của người khác. Việc nâng cấp giao thức theo quy tắc ở 8.8, trong đó có giai đoạn bảo hộ sau khi ra mắt: khi đó chỉ nút của chính dự án quyết định.
- Không phụ thuộc vào việc niêm yết trên sàn tập trung, và không hứa hẹn về giá.

## 0.5 Cấu trúc tài liệu

| Chương | Nội dung |
| --- | --- |
| 1 Nguyên tắc | Các quy tắc không thay đổi, và những gì dự án tự nắm giữ |
| 2 Hướng dẫn sử dụng | Kết nối, đúc, nhận, gửi và giao dịch, từng bước |
| 3 Cách hoạt động | Note, bằng chứng, nút mạng, gốc trạng thái và thiết lập tin cậy |
| 4 Đúc | Tổng cung, giá theo giai đoạn, thời gian đúc, giới thiệu và nhận |
| 5 Thị trường | Niêm yết, giá, phí và đốt |
| 6 Nút mạng | Chạy và đặt cọc nút, thu nhập, cách đọc trạng thái mạng lưới |
| 7 Phiếu riêng tư | Phí của chế độ riêng tư hoàn toàn và cách trả cho nút |
| 8 Rủi ro và giới hạn | Điều gì có thể sai, và những gì Zerosats không làm |
| 9 Tham chiếu | Hằng số và thuật ngữ |
| 10 Những người đi trước | Những thành quả mà Zerosats dựa vào |

Mọi con số trong tài liệu được sinh ra lúc build từ các hằng số của trình xác thực, nên luôn khớp với quy tắc mà các nút thực sự áp dụng.
