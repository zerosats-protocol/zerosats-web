---
id: risks
number: "8"
title: Rủi ro và giới hạn
---

Zerosats là phần mềm mới xử lý tiền thật. Chương này liệt kê những gì có thể sai và những gì giao thức không làm. Hãy đọc trước khi sử dụng.

## 8.1 Rủi ro phần mềm

Các mạch, trình xác thực và ví đã được rà soát nhiều lần, nhưng chưa được một công ty bên thứ ba có trả phí kiểm toán. Lỗi trong mạch hoặc trình xác thực có thể gây mất tiền. Chỉ dùng số tiền bạn chấp nhận được việc mất.

## 8.2 Trang web là một điểm tin cậy

Khóa của bạn được suy ra và bằng chứng được tạo bởi mã mà trang này cung cấp. Nếu mã đó bị tráo, nó có thể đánh cắp khóa. Để giảm rủi ro này:

- chỉ dùng tên miền chính thức, và kiểm tra tên miền trước khi ký (2.2);
- so sánh mã băm bản build hiển thị ở chân trang với mã băm dự án công bố cho mỗi bản phát hành;
- nếu muốn, tự build trang từ mã nguồn đã công bố và so sánh mã băm.

## 8.3 Ít nút trong giai đoạn khởi động

Ban đầu có thể chỉ có một đến ba nút, nên quy tắc hai phần ba (3.5) chỉ dựa vào một hoặc hai nút trong số đó. Khi chỉ có một nút, ví không có nguồn thứ hai để đối chiếu. Bất kỳ ai cũng có thể xóa bỏ sự phụ thuộc này bằng cách chạy một nút và so sánh gốc trạng thái.

## 8.4 Thiết lập tin cậy

Độ vững chắc của bằng chứng phụ thuộc vào nghi thức thiết lập (3.6). Nếu mọi người tham gia đều giữ lại phần đóng góp bí mật và thông đồng, họ có thể giả mạo bằng chứng và tạo ZSAT từ hư không. Nghi thức được tổ chức công khai để ai cũng có thể tham gia và trở thành người trung thực duy nhất cần có.

## 8.5 Giới hạn của quyền riêng tư

- Phía Bitcoin là công khai. Giao dịch riêng tư một phần, giao dịch đúc hay mua đều để lộ địa chỉ Bitcoin đã trả tiền.
- Thời điểm có thể bị liên hệ. Nhận ZSAT rồi chi ngay, hoặc mua rồi chuyển đi đúng số lượng đó, có thể khiến các hành động bị liên kết.
- Quyền riêng tư ở tầng mạng, chẳng hạn ẩn địa chỉ IP với các nút, nằm ngoài phạm vi giao thức. Hãy dùng Tor hoặc VPN nếu điều đó quan trọng với bạn.
<!-- referral-btc -->
- Một lần MINT có người giới thiệu trả vào địa chỉ nhận của người giới thiệu trong cùng giao dịch với khoản thanh toán của người đúc, nên hai địa chỉ Bitcoin này được liên kết công khai trên chuỗi.
<!-- /referral-btc -->

## 8.6 Khóa

- Khóa ZSAT của bạn đến từ chữ ký của một địa chỉ Bitcoin. Kết nối địa chỉ khác sẽ thấy một số dư khác, trống (2.2).
- Cụm mật khẩu, nếu đã đặt, không thể khôi phục.
- Ai có được chữ ký của bạn trên đoạn văn bản tạo khóa đều có thể tiêu ZSAT của bạn.

## 8.7 Giới hạn đã biết

- **Lô tối thiểu**: tổng giá của mỗi lô phải ít nhất {{const:MIN_LOT_PRICE_SATS}} sats. Một phần {{const:ZSAT_PER_SHARE}} ZSAT chỉ đạt mức này khi giá từ {{const:ONE_SHARE_MIN_LIST_PRICE_SATS_PER_ZSAT}} sats/ZSAT trở lên, nên dưới mức giá đó một phần đơn lẻ không thể niêm yết riêng; hãy gộp hai phần hoặc chờ giá tăng. Trang web này chỉ niêm yết theo các cỡ lô chuẩn 1, 2, 5 × 10ⁿ ZSAT, nên lô nhỏ nhất là cỡ chuẩn nhỏ nhất trị giá ít nhất {{const:MIN_LOT_PRICE_SATS}} sats ở giá niêm yết. Khi số dư chưa đủ một lô, trang niêm yết sẽ báo ngay.
- **Trả dư khi đúc**: khi sắp bán hết, MINT có thể nhận ít phần hơn yêu cầu; phần trả dư không được hoàn lại (4.4).
<!-- referral-btc -->
- **Đúc với 90% giá**: tiền giới thiệu là 10% giá của lần MINT, nên người đúc tự giới thiệu ví thứ hai của mình thực chất đúc với 90% giá. Giao thức không thể phân biệt điều này với một lần giới thiệu thật.
- **Tiền giới thiệu do lần MINT không hợp lệ trả**: 10% được trả ngay trong giao dịch MINT. Nếu MINT không hợp lệ, chẳng hạn được xác nhận sau thời gian đúc, khoản tiền giới thiệu cũng không được hoàn lại, giống phần còn lại của khoản thanh toán.
- **Đăng ký và tổ chức lại khối**: nếu một lần tổ chức lại khối xóa việc đăng ký của người giới thiệu, các lần MINT ghi tên người đó trong khoảng thời gian ấy vẫn trả vào địa chỉ của người giới thiệu, nhưng việc giới thiệu không được ghi nhận và không gắn địa chỉ thanh toán. Vì vậy chỉ nên chia sẻ liên kết sau khi việc đăng ký đã được xác nhận.
<!-- /referral-btc -->
- **Ví**: chỉ hỗ trợ UniSat và OKX Wallet, chỉ địa chỉ Taproot.
- **Kênh giao dịch**: thị trường là cách tích hợp duy nhất để đổi ZSAT lấy bitcoin. Không có niêm yết trên sàn và không hứa hẹn điều đó.

## 8.8 Thay đổi quy tắc

Quy tắc đồng thuận được cố định từ khởi nguyên. Mọi thay đổi đều cần một phiên bản quy tắc mới, với mã băm quy tắc được công bố trong đề xuất nâng cấp trên chuỗi. Phiên bản mới trước hết được đề xuất và bày tỏ ủng hộ trong một khoảng thời gian xác định; nếu được chốt, nó còn phải chờ thêm một khoảng trễ trước khi có hiệu lực. Ai quyết định việc chốt tùy vào từng giai đoạn:

- **Giai đoạn bảo hộ.** Từ khi bắt đầu đúc đến {{const:UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT}} khối (khoảng sáu tháng) sau khi đúc bán hết, và không bao giờ quá {{const:UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START}} khối (khoảng 18 tháng) kể từ khi bắt đầu đúc. Nếu đợt đúc kết thúc mà chưa bán hết, giai đoạn này kéo dài đến giới hạn đó. Trong thời gian này, chỉ nút của chính dự án quyết định một đề xuất có được chốt hay không: khoản đặt cọc của nút phải đang hoạt động và phải ủng hộ đúng đề xuất đó; sự ủng hộ của các nút khác được ghi lại nhưng không được tính. Số nút hợp lệ không ảnh hưởng gì trong giai đoạn này.
- **Sau giai đoạn bảo hộ.** Một đề xuất chỉ được chốt khi có ít nhất {{const:MIN_VALID_NODES_TO_LOCK_IN}} nút hợp lệ đang chạy và ít nhất {{bps:NORMAL_THRESHOLD_BPS}} số khoản đặt cọc đang hoạt động ủng hộ ({{bps:EMERGENCY_THRESHOLD_BPS}} với bản sửa lỗi khẩn cấp), mỗi khoản đặt cọc tính một phiếu. Khi số nút hợp lệ ít hơn mức đó, không đề xuất nào được chốt, kể cả đề xuất mà nút của chính dự án ủng hộ.

Thời điểm kết thúc giai đoạn bảo hộ do quy tắc đồng thuận xác định: mỗi nút tự tính từ độ cao bắt đầu đúc và độ cao bán hết, và nó tự động có hiệu lực mà không cần thông báo. Sau giai đoạn bảo hộ, không bên nào có thể đơn phương thay đổi quy tắc.

Mỗi người vận hành tự chọn chạy phần mềm nào. Nút còn ở phiên bản cũ sẽ bị đánh dấu OUTDATED từ độ cao mà quy tắc mới có hiệu lực, và không còn được tính là nút hợp lệ.

> [!WARNING]
> Chúng tôi không phòng vệ trước việc khóa ký của nút dự án bị đánh cắp. Trong giai đoạn bảo hộ, người nắm giữ khóa đó có thể tự mình chốt một phiên bản quy tắc mới.

## 8.9 Tính năng đang lên kế hoạch

Các tính năng dưới đây không có trong phần mềm bạn đang dùng. Việc liệt kê ở đây không phải là cam kết về thời điểm phát hành.

| Tính năng | Trạng thái |
| --- | --- |
| Trò chuyện nhóm riêng tư cho người nắm giữ | Đang lên kế hoạch, chưa ra mắt |
