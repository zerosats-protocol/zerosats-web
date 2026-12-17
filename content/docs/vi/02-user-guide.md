---
id: guide
number: "2"
title: Hướng dẫn sử dụng
---

Chương này đi qua Zerosats từ góc nhìn người nắm giữ: kết nối, đúc, nhận, gửi và giao dịch. Mọi bước đều diễn ra trong ví của trang này và được ký bằng ví Bitcoin của chính bạn.

## 2.1 Cần chuẩn bị gì

- Một ví Bitcoin trên trình duyệt: UniSat hoặc OKX Wallet.
- Một địa chỉ **Taproot** trong ví đó (địa chỉ mainnet bắt đầu bằng `bc1p`, địa chỉ signet bắt đầu bằng `tb1p`). Các loại địa chỉ khác sẽ bị từ chối.
- Đủ bitcoin cho việc bạn định làm, cộng phí mạng.

<!-- signet-only -->
### Thử nghiệm trên signet

Trang này hiện chạy trên mạng thử nghiệm signet của Bitcoin. Bitcoin và ZSAT dùng để thử nghiệm không có giá trị; mạng thử nghiệm có thể được đặt lại mà không giữ số dư.

1. **Ví**: tiện ích mở rộng trình duyệt UniSat và ứng dụng OKX Wallet đều đã được thử nghiệm trên signet. Chuyển mạng của ví sang signet và dùng địa chỉ Taproot (bắt đầu bằng `tb1p`).
2. **Bitcoin signet**: nhận từ vòi công khai <https://bitcoinsignetfaucet.com> bằng cách nhập địa chỉ `tb1p` của bạn. Vòi này do bên thứ ba vận hành, không thuộc Zerosats. Hạn mức theo trang của vòi; hiện mỗi lần 1.000 đến 10.000 sats, tối đa 5 lần cho mỗi IP và địa chỉ trong 24 giờ.
3. **Mua ZSAT**: giai đoạn đúc trên signet đã kết thúc, nên ZSAT thử nghiệm chỉ có thể mua trên thị trường (2.7). Mỗi lô có tổng giá ít nhất {{const:MIN_LOT_PRICE_SATS}} sats, mỗi lần mua cộng thêm phí cố định {{const:BUYER_FIXED_FEE_SATS}} sats và phí mạng. Với hạn mức hiện tại của vòi, tối đa khoảng 50.000 sats mỗi ngày, gom đủ cho một lô mất ít nhất 3 ngày.
<!-- /signet-only -->

<!-- rehearsal-only -->
### Sử dụng trang diễn tập

1. **Ví**: chuyển mạng của ví sang signet và dùng địa chỉ Taproot (bắt đầu bằng `tb1p`).
2. **Bitcoin signet**: nhận từ vòi công khai <https://bitcoinsignetfaucet.com> bằng cách nhập địa chỉ `tb1p` của bạn. Vòi này do bên thứ ba vận hành, không thuộc Zerosats. Hạn mức theo trang của vòi.
3. **Hiện có thể làm**: đúc (2.3) và đăng ký giới thiệu (2.8). Nhận, chuyển và mua bán (2.4 đến 2.7) chưa mở.
<!-- /rehearsal-only -->

## 2.2 Kết nối và tạo khóa ZSAT

Lần đầu kết nối, trang sẽ yêu cầu ví Bitcoin của bạn ký đoạn văn bản sau:

```
Zerosats - sign only on zerosats.com
This signature creates your ZSAT private keys. Any other website asking you to sign this text is phishing.
network: mainnet - key-v1
```

Trên signet, dòng này là `network: signet - key-v1`.

<!-- signet-only -->
Mạng thử nghiệm ở địa chỉ <https://signet.zerosats.com>. Đây là tên miền con của zerosats.com, nên ký đoạn văn bản này ở đây là bình thường; trang mainnet chính là zerosats.com. Đừng ký ở bất kỳ địa chỉ nào khác, kể cả các tên miền có cách viết gần giống.
<!-- /signet-only -->

<!-- rehearsal-only -->
Trên trang diễn tập, dòng này là `network: rehearsal - key-v1`. Trang diễn tập ở địa chỉ <https://preview.zerosats.com>. Đây là tên miền con của zerosats.com, nên ký đoạn văn bản này ở đây là bình thường; trang mainnet chính là zerosats.com. Đừng ký ở bất kỳ địa chỉ nào khác, kể cả các tên miền có cách viết gần giống.
<!-- /rehearsal-only -->

Nghĩa là: chỉ ký trên zerosats.com; chữ ký này tạo ra khóa riêng ZSAT của bạn; bất kỳ trang nào khác yêu cầu ký đoạn này đều là lừa đảo.

Khóa ZSAT được suy ra từ chữ ký đó ngay trong trình duyệt và không bao giờ được gửi lên máy chủ nào.

- **Luôn kết nối bằng cùng một địa chỉ Bitcoin.** Cùng địa chỉ và cùng đoạn văn bản luôn cho ra cùng bộ khóa. Địa chỉ khác cho ra khóa khác, tức một số dư khác (trống).
- **Khôi phục** chỉ cần ví Bitcoin của bạn: khôi phục ví, kết nối cùng địa chỉ, ký lại.
- **Cụm mật khẩu tùy chọn.** Bạn có thể thêm một cụm mật khẩu vào quá trình suy khóa. Nó bảo vệ thêm nếu ví Bitcoin bị lộ, nhưng không thể khôi phục: mất cụm mật khẩu là mất khóa.

> [!WARNING]
> Chỉ ký đoạn văn bản này trên trang chính thức. Ai có được chữ ký này đều suy ra được khóa ZSAT của bạn. Không nhân viên hỗ trợ nào sẽ hỏi bạn chữ ký đó.

## 2.3 Đúc

Trong thời gian đúc (Chương 4), mở **Đúc**, chọn số phần, nhập mã giới thiệu nếu muốn, kiểm tra tóm tắt rồi ký. Trước khi ký, ví hiển thị giá chính xác, kể cả khi lần đúc vượt qua ranh giới giai đoạn.

ZSAT đã đúc được hiển thị là *chờ nhận* cho đến khi đợt đúc kết thúc.

## 2.4 Nhận

<!-- referral-zsat -->
Sau khi đúc kết thúc, ví hiển thị những gì bạn có thể nhận: ZSAT đã đúc, thưởng giới thiệu và phiếu riêng tư. Nhấn **Nhận ZSAT của tôi** và ký. Lượng lớn sẽ tự động được chia thành nhiều bước. Việc nhận không có hạn chót.
<!-- /referral-zsat -->
<!-- referral-btc -->
Sau khi đúc kết thúc, ví hiển thị những gì bạn có thể nhận: ZSAT đã đúc và phiếu riêng tư. Nhấn **Nhận ZSAT của tôi** và ký. Lượng lớn sẽ tự động được chia thành nhiều bước. Việc nhận không có hạn chót.
<!-- /referral-btc -->

## 2.5 Gửi ZSAT

Mở **Chuyển**, nhập địa chỉ ZSAT của người nhận (`zsat1…`) và số tiền. Chọn cách trả phí mạng:

| Chế độ | Ai trả phí Bitcoin | Những gì thấy được trên chuỗi |
| --- | --- | --- |
| **Riêng tư hoàn toàn** | Một nút chuyển tiếp giao dịch và trả phí; bạn dùng phiếu riêng tư (Chương 7) | Không có địa chỉ Bitcoin của bạn. Thời điểm vẫn có thể bị đối chiếu (xem 8.5) |
| **Riêng tư một phần** | Ví Bitcoin của chính bạn | Địa chỉ Bitcoin đã trả phí; số tiền và người nhận vẫn được ẩn |

Trước khi gửi, ví tạo bằng chứng không tiết lộ ngay trong trình duyệt. Việc này mất vài giây; hãy giữ trang mở cho đến khi xong.

## 2.6 Nhận ZSAT từ người khác

Chia sẻ địa chỉ ZSAT từ bảng ví. Note đến được tìm thấy bằng cách quét với khóa xem của bạn; chúng xuất hiện khi giao dịch được xác nhận và các nút đã xử lý khối đó.

## 2.7 Mua và bán

Khi thị trường mở (Chương 5):

- **Mua**: chọn lô trên thang giá, hoặc nhập số lượng để ví tự chọn từ những lô niêm yết sớm nhất. Bạn trả bằng bitcoin từ ví của mình; ZSAT về địa chỉ được che chắn của bạn.
- **Bán**: chọn số lượng và một mức giá trên lưới bước giá, chia thành các lô rồi niêm yết. Niêm yết dưới giá hiện tại sẽ đốt thêm ZSAT (5.7); ví hiển thị lượng đốt trước khi bạn ký.
- **Hủy**: lệnh niêm yết chưa bán có thể hủy bất cứ lúc nào. Số sats neo được hoàn lại.

## 2.8 Giới thiệu người khác

<!-- referral-zsat -->
Mỗi lần đúc cho bạn một mã giới thiệu (`zref1…`). Để nhận phần giới thiệu từ phí thị trường, hãy đăng ký một địa chỉ nhận Taproot trên trang **Giới thiệu**. Bạn có thể đổi sau; thay đổi có hiệu lực sau một thời gian chờ ngắn. Quy tắc giới thiệu ở mục 4.5 và 5.5.
<!-- /referral-zsat -->
<!-- referral-btc -->
Mỗi lần đúc cho bạn một mã giới thiệu (`zref1…`). Hãy đăng ký một địa chỉ nhận Taproot trên trang **Giới thiệu**; bạn có thể làm việc này ngay trong thời gian đúc. Chỉ chia sẻ liên kết sau khi việc đăng ký có ít nhất 1 xác nhận. Từ đó, mỗi lần MINT dùng mã của bạn sẽ trả 10% giá bằng bitcoin vào địa chỉ này, ngay trong cùng giao dịch; bạn cũng nhận phần giới thiệu từ phí thị trường. Nếu muốn dễ đối chiếu, bạn có thể dùng một địa chỉ chỉ nhận tiền giới thiệu (phải là địa chỉ Taproot do chính bạn kiểm soát). Bạn có thể đổi địa chỉ sau; thay đổi có hiệu lực sau một thời gian chờ ngắn. Quy tắc giới thiệu ở mục 4.5 và 5.5.
<!-- /referral-btc -->

## 2.9 Sự cố thường gặp

| Thông báo | Cách xử lý |
| --- | --- |
| Hãy chuyển ví sang địa chỉ Taproot | UniSat: Cài đặt → Loại địa chỉ → Taproot. OKX Wallet: chuyển địa chỉ Bitcoin của tài khoản sang Taproot. |
| Số dư bằng 0 sau khi kết nối lại | Bạn đã kết nối bằng địa chỉ khác hoặc cụm mật khẩu khác. Kết nối lại bằng địa chỉ và cụm mật khẩu ban đầu. |
| Không đủ phiếu riêng tư | Mua thêm phiếu, hoặc chủ động chọn riêng tư một phần. Ví không bao giờ tự chuyển thay bạn. |
| Các nút không thống nhất về trạng thái chuỗi | Chờ vài khối và xem trang trạng thái mạng lưới (6.6). Đừng giao dịch cho đến khi các nút thống nhất. |
