---
id: minting
number: "4"
title: Đúc
---

<!-- referral-zsat -->
Mọi ZSAT đang tồn tại đều được tạo ra qua đúc công khai. Không có đào trước, không có phần cho đội ngũ, không có phần dự trữ. Bất kỳ ai có ví Bitcoin đều có thể đúc, với cùng mức giá và cùng quy tắc, từ khối đầu tiên đến khối cuối cùng của thời gian đúc.
<!-- /referral-zsat -->
<!-- referral-btc -->
Mọi ZSAT đang tồn tại đều được tạo ra qua đúc công khai. Không có đào trước, không có phần cho đội ngũ, không có phần dự trữ. Bất kỳ ai có ví Bitcoin đều có thể đúc, theo cùng quy tắc và cùng bảng giá giai đoạn, từ khối đầu tiên đến khối cuối cùng của thời gian đúc.
<!-- /referral-btc -->

## 4.1 Tổng cung và giai đoạn

Việc đúc bán ra {{const:MINT_STAGE_COUNT}} giai đoạn, mỗi giai đoạn {{const:MINT_STAGE_SHARES}} phần. Phần là đơn vị đúc:

<!-- referral-zsat -->
- người đúc nhận {{const:ZSAT_PER_SHARE}} ZSAT cho mỗi phần;
- mỗi phần còn tạo thêm {{const:REFERRAL_REWARD_ZSAT_PER_SHARE}} ZSAT làm thưởng giới thiệu (4.5).
<!-- /referral-zsat -->
<!-- referral-btc -->
- người đúc nhận {{const:ZSAT_PER_SHARE}} ZSAT cho mỗi phần;
- việc giới thiệu không tạo ra ZSAT: tiền giới thiệu được trả bằng bitcoin (4.5).
<!-- /referral-btc -->

Khi mọi giai đoạn bán hết, tổng cung đúng bằng {{const:TOTAL_SUPPLY_ZSAT}} ZSAT. Không loại giao dịch nào khác có thể tạo ra ZSAT.

## 4.2 Giá

Giá cố định theo từng giai đoạn, tính bằng sats/ZSAT, và tăng lên khi các giai đoạn bán hết:

| Giai đoạn | Giá (sats/ZSAT) | Giá mỗi phần (sats) |
| --- | --- | --- |
{{table:MINT_STAGE_PRICES}}

Nếu một lần đúc vượt qua ranh giới giai đoạn, số phần thuộc giai đoạn nào thì trả theo giá của giai đoạn đó. Giá của giai đoạn cuối cùng đạt tới cũng là giá mở cửa của thị trường (Chương 5).

> [!NOTE]
> Bảng giá là một phần của quy tắc đồng thuận. Không ai có thể thay đổi nó trong thời gian đúc.

## 4.3 Thời gian đúc

Việc đúc bắt đầu tại khối Bitcoin {{const:MINT_START_HEIGHT}} và kéo dài {{const:MINT_DURATION_BLOCKS}} khối, hoặc kết thúc sớm khi mọi phần đã bán hết. Giao dịch MINT được xác nhận ngoài thời gian này sẽ bị bỏ qua; số bitcoin đã trả không được hoàn lại.

## 4.4 Thực hiện MINT

MINT là một giao dịch Bitcoin do ví của trang này tạo:

1. Chọn từ 1 đến {{const:MAX_MINT_SHARES_PER_TX}} phần. Muốn nhiều hơn, hãy đúc nhiều lần.
2. Nhập mã giới thiệu nếu muốn (4.5).
3. Kiểm tra tổng tiền và ký trong ví Bitcoin.

<!-- referral-zsat -->
Giao dịch trả tiền các phần vào địa chỉ ngân quỹ công khai của giao thức, đồng thời mua {{const:VOUCHERS_PER_MINT}} phiếu riêng tư với giá {{const:VOUCHER_PRICE_SATS}} sats mỗi phiếu, trả vào quỹ phiếu (Chương 7). MINT không cần bằng chứng không tiết lộ: mọi nút đều tính ra note đã đúc từ giao dịch công khai.
<!-- /referral-zsat -->
<!-- referral-btc -->
Giao dịch trả tiền các phần vào địa chỉ ngân quỹ công khai của giao thức (khi có người giới thiệu: 90% vào ngân quỹ, 10% cho người giới thiệu, xem 4.5), đồng thời mua {{const:VOUCHERS_PER_MINT}} phiếu riêng tư với giá {{const:VOUCHER_PRICE_SATS}} sats mỗi phiếu, trả vào quỹ phiếu (Chương 7). MINT không cần bằng chứng không tiết lộ: mọi nút đều tính ra note đã đúc từ giao dịch công khai.
<!-- /referral-btc -->

> [!WARNING]
> Khi sắp bán hết, số phần còn lại có thể ít hơn số bạn yêu cầu. Khi đó MINT chỉ nhận số phần còn lại, và số sats trả dư **không được hoàn lại**, cũng không đúc thêm ZSAT. Ví kiểm tra lượng còn lại trước khi bạn ký và cảnh báo; giao dịch tạo bằng công cụ khác không có bước kiểm tra này.

## 4.5 Giới thiệu

<!-- referral-zsat -->
Mỗi lần MINT cho người đúc một mã giới thiệu. Chia sẻ hay không là tùy bạn.

- MINT ghi tên một người giới thiệu đủ điều kiện sẽ ghi có cho người đó {{const:REFERRAL_REWARD_ZSAT_PER_SHARE}} ZSAT mỗi phần.
- Người giới thiệu đầu tiên được ghi nhận cho một địa chỉ Bitcoin sẽ gắn vĩnh viễn với địa chỉ đó. Các lần đúc và mua trên thị trường sau này từ địa chỉ đó đều dùng cùng người giới thiệu.
- Bạn không thể tự giới thiệu mình. Mã của chính bạn, mã không xác định hoặc không đủ điều kiện sẽ bị bỏ qua; MINT vẫn hợp lệ và phần thưởng theo quy tắc không người giới thiệu bên dưới.
- Khi không có người giới thiệu, phần thưởng vào địa chỉ không người giới thiệu (Chương 1). Địa chỉ này do nhà sáng lập dự án kiểm soát; số đã nhận có thể kiểm tra công khai (Chương 1).

Người giới thiệu còn nhận một phần phí thị trường, trả vào địa chỉ nhận Bitcoin mà họ tự đăng ký và có thể đổi sau (Chương 5).
<!-- /referral-zsat -->
<!-- referral-btc -->
Mỗi lần MINT cho người đúc một mã giới thiệu. Chia sẻ hay không là tùy bạn.

- Một lần MINT có người giới thiệu trả 10% giá (làm tròn xuống) bằng bitcoin vào địa chỉ nhận đã đăng ký của người giới thiệu, ngay trong cùng giao dịch, và phần còn lại vào ngân quỹ. Dù có người giới thiệu hay không, người đúc đều nhận ZSAT theo toàn bộ giá.
- Để được trả, người giới thiệu phải đã đúc ít nhất một phần và đã đăng ký một địa chỉ nhận Taproot. Việc đăng ký là một giao dịch CLAIM không có bản ghi, được phép ngay trong thời gian đúc. Chỉ chia sẻ liên kết sau khi việc đăng ký có ít nhất 1 xác nhận.
- Người giới thiệu đầu tiên được ghi nhận cho một địa chỉ Bitcoin sẽ gắn vĩnh viễn với địa chỉ đó. Các lần đúc và mua trên thị trường sau này từ địa chỉ đó đều dùng cùng người giới thiệu, bất kể nhập mã nào.
- Không trả tiền giới thiệu khi mã là của chính bạn, không xác định, thuộc người giới thiệu chưa đúc ít nhất một phần hoặc chưa đăng ký địa chỉ nhận, hoặc khi 10% thấp hơn 546 sats. Khi đó toàn bộ giá vào ngân quỹ và MINT vẫn hợp lệ. Ví sẽ báo cho bạn trước khi ký.
- Ví chỉ tạo một lần MINT có người giới thiệu khi ít nhất hai nút thống nhất về địa chỉ nhận của người giới thiệu.

Người giới thiệu còn nhận một phần phí thị trường, trả vào cùng địa chỉ nhận đó (Chương 5).
<!-- /referral-btc -->

## 4.6 Khóa cho đến khi nhận

<!-- referral-zsat -->
ZSAT đã đúc, thưởng giới thiệu và phiếu riêng tư đều bị khóa cho đến khi đúc kết thúc. Sau đó, mỗi người nắm giữ tự nhận bằng giao dịch CLAIM. Một CLAIM gộp được tối đa {{const:MAX_CLAIM_OWNERS}} lần đúc; nhiều hơn thì ví tự chia thành các bước. Việc nhận không có hạn chót.
<!-- /referral-zsat -->
<!-- referral-btc -->
ZSAT đã đúc và phiếu riêng tư đều bị khóa cho đến khi đúc kết thúc. Sau đó, mỗi người nắm giữ tự nhận bằng giao dịch CLAIM. Một CLAIM gộp được tối đa {{const:MAX_CLAIM_OWNERS}} lần đúc; nhiều hơn thì ví tự chia thành các bước. Việc nhận không có hạn chót.
<!-- /referral-btc -->

Việc khóa giữ cho mọi người ở cùng một vị thế trong thời gian đúc: trước khi đúc kết thúc, không ai có thể bán, chuyển hay đặt cọc.
