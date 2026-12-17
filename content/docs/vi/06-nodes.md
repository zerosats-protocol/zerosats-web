---
id: nodes
number: "6"
title: Nút mạng
---

<!-- rehearsal-only -->
> [!NOTE]
> Giai đoạn đầu chưa mở việc đặt cọc, rút cọc và thu nhập của nút mạng trong chương này. Chúng sẽ mở ở giai đoạn hai.
<!-- /rehearsal-only -->

Nút mạng phát lại Bitcoin, cung cấp dữ liệu sổ cái cho ví, chuyển tiếp giao dịch riêng tư hoàn toàn và công bố các điểm kiểm tra có chữ ký. Ai cũng có thể chạy một nút. Nút đã đặt cọc còn kiếm bitcoin từ phí thị trường và từ việc chuyển tiếp bằng phiếu.

## 6.1 Nút làm gì

- **Phát lại** mọi khối Bitcoin kể từ độ cao bắt đầu đúc và tính gốc trạng thái (3.4).
- **Phục vụ** ví: note để quét, lệnh niêm yết, giá và trạng thái mạng lưới, qua một API dữ liệu công khai.
- **Chuyển tiếp** giao dịch riêng tư hoàn toàn và trả phí Bitcoin của chúng, đổi lại phiếu riêng tư (Chương 7).
- **Công bố** một DIGEST có chữ ký ít nhất mỗi {{const:STATUS_DIGEST_INTERVAL_BLOCKS}} khối (3.5).

Mỗi nút cần một nút Bitcoin Core riêng. Cấu hình tham khảo cho mainnet: 2 nhân CPU, 8 GB bộ nhớ và ít nhất 200 GB ổ đĩa.

## 6.2 Đặt cọc

Một nút trở thành nút đã đặt cọc khi khóa ít nhất {{const:MIN_STAKE_ZSAT}} ZSAT trong một giao dịch STAKE. Khoản đặt cọc ghi lại:

- **khóa ký** của nút, do phần mềm nút tạo trên máy chủ của nút. Khóa riêng không bao giờ rời khỏi máy chủ, và trang web không bao giờ yêu cầu nó;
- một **địa chỉ nhận Bitcoin**, mặc định là địa chỉ của ví thực hiện đặt cọc;
- địa chỉ API công khai của nút.

Địa chỉ nhận không thể sửa về sau. Muốn đổi, hãy rút cọc rồi đặt cọc lại.

> [!WARNING]
> Hãy sao lưu tệp khóa ký. Cần có nó để rút cọc; mất tệp thì khoản đặt cọc không thể được giải phóng.

## 6.3 Nút hợp lệ

Một nút đã đặt cọc được tính là hợp lệ khi DIGEST mới nhất của nó không cũ hơn {{const:STATUS_DIGEST_INTERVAL_BLOCKS}} khối. Chỉ nút hợp lệ mới được nhận phí, chuyển tiếp giao dịch riêng tư hoàn toàn và được tính vào ngưỡng mở cửa thị trường (5.1). Không có cơ chế phạt cắt cọc: nút ngừng công bố thì chỉ đơn giản là không được tính cho đến khi công bố lại.

## 6.4 Thu nhập

Mọi khoản thu nhập đều trả bằng bitcoin:

| Nguồn | Số tiền |
| --- | --- |
| Bán trên thị trường | {{bps:NODE_FEE_BPS}} giá bán của mỗi lô, người bán trả |
| Mua | {{const:BUYER_FIXED_FEE_SATS}} sats mỗi BUY, người mua trả |
| Chuyển tiếp riêng tư hoàn toàn | {{const:VOUCHER_PRICE_SATS}} sats cho mỗi phiếu được dùng, thanh toán định kỳ (việc thanh toán chưa được kích hoạt; xem 7.6), trừ phần phí thanh toán được chia (7.6). Phí thợ đào của giao dịch được chuyển tiếp do nút tự trả |

## 6.5 Rút cọc

Yêu cầu UNSTAKE được ký bằng khóa ký của nút trên máy chủ, rồi gửi từ trang web. Khoản đặt cọc được giải phóng sau {{const:UNSTAKE_DELAY_BLOCKS}} khối (khoảng hai tuần), trở về thành một note được che chắn của người đặt cọc.

## 6.6 Cách đọc trạng thái mạng lưới

Trang **Trạng thái mạng lưới**, có liên kết ở chân trang, hiển thị những gì các nút báo cáo:

| Mục | Ý nghĩa |
| --- | --- |
| Độ cao khối Bitcoin | Khối mới nhất mà nút đã xử lý |
| Gốc trạng thái | Bản tóm tắt toàn bộ sổ cái của nút tại độ cao đó |
| Số nút thống nhất | Bao nhiêu nút báo cáo cùng một gốc ở cùng độ cao |
| Kiểm tra có chữ ký | DIGEST mới nhất của mỗi nút và độ cao của nó |
| Đúc / thị trường | Giai đoạn, số phần đã bán, giá hiện tại, thời gian đến lần đánh giá giá tiếp theo |
| Địa chỉ nhận tiền đúc | Địa chỉ ngân quỹ; mọi khoản tiền đúc đều kiểm tra được trên bất kỳ trình khám phá Bitcoin nào |

Khi các nút bất đồng, trang sẽ hiện cảnh báo. Phần lớn bất đồng chỉ thoáng qua: một nút chậm một khối. Nếu cảnh báo kéo dài, hãy tạm hoãn giao dịch và so sánh gốc giữa các nút. Trọng tài cuối cùng là trình xác thực: ai cũng có thể dùng nó phát lại chuỗi và xem gốc nào đúng.
