---
id: market
number: "5"
title: Thị trường
---

<!-- rehearsal-only -->
> [!NOTE]
> Giai đoạn đầu chưa mở các chức năng trong chương này. Chúng sẽ mở ở giai đoạn hai.
<!-- /rehearsal-only -->

Sau khi đúc kết thúc, thị trường của giao thức là cách duy nhất để đổi ZSAT lấy bitcoin. Người bán niêm yết; người mua trả tiền trong một giao dịch Bitcoin và nhận ZSAT. Hai bên thanh toán trong cùng một giao dịch, không có bên lưu ký và không có máy chủ khớp lệnh.

## 5.1 Điều kiện mở cửa

Sau khi đúc kết thúc, thị trường mở khi đáp ứng một trong hai điều kiện:

1. Có ít nhất {{const:MIN_VALID_NODES_TO_OPEN}} nút đã đặt cọc hợp lệ, duy trì liên tục trong {{const:OPEN_WARMUP_BLOCKS}} khối.
2. Nếu thị trường vẫn đóng sau {{const:MARKET_OPEN_FALLBACK_DELAY_BLOCKS}} khối (khoảng một tuần) kể từ khi đúc kết thúc, ngưỡng giảm xuống {{const:MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK}} nút đã đặt cọc hợp lệ, cũng duy trì trong {{const:OPEN_WARMUP_BLOCKS}} khối.

Đã mở thì thị trường không bao giờ đóng. Một nút đặt cọc hợp lệ đặt cọc {{const:MIN_STAKE_ZSAT}} ZSAT.

> [!NOTE]
> Ngưỡng mở cửa chỉ phụ thuộc vào dữ liệu ai cũng kiểm tra được trên chuỗi; không ai công bố nó. Bộ đếm ngược trên trang này là ước tính tính từ cùng quy tắc.

## 5.2 Niêm yết và lô

Người bán niêm yết bằng giao dịch LIST. Một lệnh niêm yết chia thành 1 đến {{const:MAX_LIST_LOTS}} lô. Mỗi lô có số ZSAT và tổng giá cố định, được mua trọn, không bao giờ mua một phần. Giá mỗi lô không thấp hơn {{const:MIN_LOT_PRICE_SATS}} sats.

Khi niêm yết, người bán trả trước một khoản neo {{const:ANCHOR_REFUND_SATS_PER_SHARE}} sats cho mỗi lô. Khoản này được hoàn lại đầy đủ khi lô bán được hoặc lệnh niêm yết bị hủy.

## 5.3 Giá và bước giá

Giá được niêm bằng sats/ZSAT và phải là số nguyên nằm trên lưới bước giá. Bước giá rộng dần khi giá tăng:

| Khoảng giá (sats/ZSAT) | Bước giá |
| --- | --- |
{{table:PRICE_TICK_FIXED_INTERVALS}}

Trên 1.000 sats/ZSAT, mỗi bậc S (1.000, 10.000, …) có ba dải: bước S/10 từ S đến 2S, bước S/4 từ 2S đến 5S, và bước S/2 từ 5S đến 10S.

## 5.4 Mua

Người mua lấy từ 1 đến {{const:MAX_BUY_LOTS}} lô trong một giao dịch BUY. Nếu bất kỳ lô nào đã chọn không còn mua được (đã bán, đã hủy hoặc không xác định), cả giao dịch BUY sẽ không hợp lệ. Ví kiểm tra điều này trước khi tạo giao dịch và không để người dùng trả tiền cho một BUY như vậy.

BUY là riêng tư một phần: người mua trả từ ví Bitcoin của mình, điều này công khai trên chuỗi; ZSAT mua được về địa chỉ được che chắn của người mua, số lượng và chủ sở hữu được ẩn.

## 5.5 Phí

Mỗi lô khớp thanh toán các khoản phí sau, tất cả bằng bitcoin:

| Ai trả | Số tiền | Trả cho |
| --- | --- | --- |
| Người bán | {{bps:REFERRER_FEE_BPS}} giá bán | Người giới thiệu gắn với người mua; nếu người mua không có, trả cho địa chỉ không người giới thiệu (Chương 1) |
| Người bán | {{bps:NODE_FEE_BPS}} giá bán | Nút được gán cho lệnh niêm yết khi nó được xác nhận: chọn theo băm khối trong các nút đã stake hợp lệ tại khối đó (xem Chương 1), không phải nút đã chuyển tiếp lệnh. Nếu không có nút như vậy, địa chỉ không người giới thiệu |
| Người mua | {{const:BUYER_FIXED_FEE_SATS}} sats mỗi BUY | Nút được gán cho lot đầu tiên của BUY đó |

Phần trăm được làm tròn xuống; phần dư thuộc về người bán. Cho đến khi người giới thiệu đăng ký địa chỉ nhận trong một giao dịch CLAIM, phần của họ cũng được trả cho địa chỉ không người giới thiệu.

## 5.6 Giá hiện tại

Giá hiện tại là giá tham chiếu của giao thức, dùng để tính lượng đốt khi niêm yết (5.7). Nó thay đổi như sau:

- **Giá mở cửa**: giá của giai đoạn đúc cuối cùng đạt tới.
- **Đánh giá**: mỗi {{const:PRICE_EVAL_INTERVAL_BLOCKS}} khối, mỗi lần dịch chuyển tối đa một bước giá.
- **Điều chỉnh theo giao dịch**: chỉ tính các BUY có tổng từ {{const:MIN_BUY_TOTAL_SATS}} sats trở lên. Khi trong khung có ít nhất {{const:PRICE_MIN_SALES_FOR_ADJUSTMENT}} BUY như vậy, lấy giá trung vị có trọng số theo khối lượng. Nếu thấp hơn giá hiện tại, giá giảm một bước; nếu cao hơn và mọi lô niêm yết ở giá hiện tại đã bán hết, giá tăng một bước.
- **Giảm khi không có người mua**: nếu vẫn còn lô niêm yết ở giá hiện tại và đã qua {{const:PRICE_NO_BUYER_TIMEOUT_BLOCKS}} khối kể từ lần đổi giá trước, giá giảm một bước.
- **Giới hạn giảm**: trong bất kỳ {{const:PRICE_DOWN_WINDOW_BLOCKS}} khối nào, giá hiện tại giảm tối đa {{const:MAX_PRICE_DOWN_TICKS_PER_WINDOW}} bước. Việc tăng giá không bị giới hạn.

## 5.7 Đốt khi niêm yết dưới giá hiện tại

Người bán có thể niêm yết dưới giá hiện tại nhưng phải đốt thêm ZSAT khi niêm yết. Tỷ lệ đốt được tính cho từng lô:

```latex
\text{burnBps} = \min\left(\left\lfloor \frac{(P_{\text{current}} - P_{\text{list}}) \times 10000}{P_{\text{current}}} \right\rfloor,\ {{const:MAX_LISTING_BURN_BPS}}\right)
```

Lượng đốt bằng số ZSAT của lô × burnBps ÷ 10.000. Nó bị đốt ngay khi niêm yết và không được trả lại khi hủy. Niêm yết bằng hoặc trên giá hiện tại thì không đốt gì.

> [!EXAMPLE]
> Giá hiện tại 40 sats/ZSAT, giá niêm yết 36. burnBps = ⌊(40 − 36) × 10000 ÷ 40⌋ = 1.000, tức 10%. Niêm yết một lô 1.000 ZSAT sẽ đốt thêm 100 ZSAT.

Cơ chế này khiến việc bán dưới giá hiện tại tốn kém, nhưng có mức trần: tỷ lệ đốt không bao giờ vượt quá {{bps:MAX_LISTING_BURN_BPS}}.
