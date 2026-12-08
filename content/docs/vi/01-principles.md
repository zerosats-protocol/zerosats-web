---
id: principles
number: "1"
title: Nguyên tắc
---

Zerosats được xây trên một vài quy tắc không nhân nhượng. Chương này nêu rõ các quy tắc đó, và cũng nói thẳng những chỗ chính dự án đang giữ khóa.

## 1.1 Bitcoin là lớp nền duy nhất

Zerosats không có chuỗi riêng và không phát hành tài sản bắc cầu. Mọi giao dịch Zerosats đều là giao dịch Bitcoin. Bitcoin sắp thứ tự và xác nhận chúng; phần mềm xác thực đọc lại chúng. Chừng nào Bitcoin còn chạy, sổ cái Zerosats luôn có thể được dựng lại từ đó.

## 1.2 Riêng tư theo mặc định

Không có địa chỉ ZSAT công khai. Mọi số dư đều là note được che chắn: số tiền và chủ sở hữu không bao giờ xuất hiện trên chuỗi. Phần còn công khai chỉ là phía Bitcoin của mỗi giao dịch, ví dụ địa chỉ trả tiền đúc hoặc tiền mua.

## 1.3 Phát hành công bằng

Toàn bộ {{const:TOTAL_SUPPLY_ZSAT}} ZSAT được tạo qua đúc công khai, với mức giá đã cố định trong quy tắc trước khối đầu tiên. Không có đào trước, không có phần cho đội ngũ, không có vòng gọi vốn, không có phần dự trữ. Nhà sáng lập dự án, nếu có đúc, cũng theo đúng điều kiện như mọi người.

## 1.4 Không có khóa nào chạm vào số dư

Không có khóa nào có thể đóng băng số dư, đúc ngoài quy tắc hay viết lại lịch sử. Quy tắc nằm trong phần mềm xác thực, và mỗi nút mạng tự thực thi độc lập. Quy tắc chỉ có thể thay đổi qua một phiên bản quy tắc mới (8.8). Trong giai đoạn bảo hộ, chỉ nút của chính dự án quyết định phiên bản mới có được chốt hay không; sau giai đoạn đó, các nút hợp lệ bỏ phiếu. Mỗi người vận hành tự chọn chạy phần mềm nào, nhưng nút còn ở phiên bản cũ sẽ bị đánh dấu OUTDATED từ độ cao mà quy tắc mới có hiệu lực.

## 1.5 Cho thấy, không tuyên bố

Tài liệu này mô tả những gì phần mềm thực sự làm. Nó không hứa hẹn về giá, lợi nhuận hay niêm yết. Điều gì kiểm chứng được thì đều kiểm chứng được trên chuỗi, và còn đối chiếu được với mã nguồn đã công bố; mọi con số ở đây đều được sinh ra từ hằng số của trình xác thực.

## 1.6 Mã nguồn và giấy phép

Mã nguồn của trình xác thực, các mạch và trang web này được công bố theo GNU General Public License v3.0 only (GPL-3.0-only) tại <https://github.com/zerosats-protocol>.

## 1.7 Công bố

Dự án nắm giữ một số ít địa chỉ. Mỗi địa chỉ được cố định trong tham số đồng thuận và công khai, nên ai cũng thấy được tiền của giao thức đi đâu.

| Địa chỉ | Nhận gì | Ai kiểm soát | Cách kiểm tra |
| --- | --- | --- | --- |
<!-- referral-zsat -->
| Ngân quỹ (Bitcoin) | Số sats trả cho mỗi phần được đúc | Nhà sáng lập dự án | Địa chỉ Bitcoin công khai, xem trên bất kỳ trình khám phá khối nào |
<!-- /referral-zsat -->
<!-- referral-btc -->
| Ngân quỹ (Bitcoin) | Số sats trả cho mỗi phần được đúc, trừ 10% mà lần MINT có người giới thiệu trả cho người giới thiệu (4.5) | Nhà sáng lập dự án | Địa chỉ Bitcoin công khai, xem trên bất kỳ trình khám phá khối nào |
<!-- /referral-btc -->
<!-- referral-zsat -->
| Địa chỉ không người giới thiệu (ZSAT, được che chắn) | Thưởng giới thiệu của mỗi lần MINT không có người giới thiệu (4.5) | Nhà sáng lập dự án | Mọi nút đều tính được tổng đã nhận; khóa xem công khai cho phép ai cũng giải mã từng note nhận vào |
<!-- /referral-zsat -->
| Địa chỉ không người giới thiệu (Bitcoin) | Phần giới thiệu {{bps:REFERRER_FEE_BPS}} của giao dịch thị trường khi người mua chưa có người giới thiệu đã đăng ký (5.5) | Nhà sáng lập dự án | Địa chỉ Bitcoin công khai, xem trên bất kỳ trình khám phá khối nào |
| Ví phiếu riêng tư (Bitcoin) | Tiền mua phiếu riêng tư (Chương 7) | Dự án, đa chữ ký 2-of-3 | Địa chỉ Bitcoin công khai; các lần thanh toán được ghi trên chuỗi |

<!-- referral-zsat -->
Trong phần còn lại của tài liệu này, “địa chỉ không người giới thiệu” là địa chỉ phù hợp ngữ cảnh trong hai địa chỉ trên: địa chỉ ZSAT cho phần thưởng đúc, địa chỉ Bitcoin cho phí thị trường.
<!-- /referral-zsat -->
<!-- referral-btc -->
Trong phần còn lại của tài liệu này, “địa chỉ không người giới thiệu” là địa chỉ Bitcoin ở trên.
<!-- /referral-btc -->

<!-- referral-zsat -->
Mọi khoản chi từ ngân quỹ hoặc các địa chỉ không người giới thiệu đều được công bố, kèm mục đích. Khóa xem chỉ cho thấy địa chỉ được che chắn nhận gì, không cho thấy chi gì; vì vậy với địa chỉ ZSAT, việc công bố này là bản ghi duy nhất về khoản chi.
<!-- /referral-zsat -->
<!-- referral-btc -->
Mọi khoản chi từ ngân quỹ hoặc địa chỉ không người giới thiệu đều được công bố, kèm mục đích.
<!-- /referral-btc -->

> [!NOTE]
> Nút của chính dự án cũng như mọi nút khác: khóa công khai của nó được công bố trên trang này và trên chuỗi, nhưng ví không ưu tiên nó khi so sánh gốc trạng thái (3.5). Vai trò đặc biệt duy nhất của nó là quyết định một thay đổi quy tắc có được chốt hay không trong giai đoạn bảo hộ (8.8).
