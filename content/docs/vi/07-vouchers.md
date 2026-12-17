---
id: vouchers
number: "7"
title: Phiếu riêng tư
---

<!-- rehearsal-only -->
> [!NOTE]
> Khi đúc, bạn mua kèm phiếu riêng tư, nhưng chỉ có thể nhận và dùng chúng sau khi giai đoạn hai mở.
<!-- /rehearsal-only -->

Phiếu riêng tư là phí chuyển tiếp mà người nắm giữ trả trước cho các nút. Giao dịch trả bằng phiếu được một nút phát lên mạng, và nút cũng trả luôn phí thợ đào Bitcoin. Người nắm giữ không trả phí thợ đào từ địa chỉ Bitcoin của mình, nên không có địa chỉ Bitcoin nào của họ bị liên kết với giao dịch trên chuỗi.

## 7.1 Giao dịch nào dùng phiếu

Các giao dịch sau dùng phiếu khi gửi ở chế độ riêng tư hoàn toàn:

- TRANSFER: thanh toán giữa các địa chỉ được che chắn.
- LIST: niêm yết trên thị trường.
- Chuyển phiếu: gửi phiếu sang một địa chỉ được che chắn khác.

BUY đòi hỏi người mua trả bằng bitcoin, nên luôn là riêng tư một phần và không dùng phiếu.

## 7.2 Có phiếu bằng cách nào

- **Khi đúc**: mỗi giao dịch MINT mua kèm {{const:VOUCHERS_PER_MINT}} phiếu, giá {{const:VOUCHER_PRICE_SATS}} sats mỗi phiếu.
- **Sau khi đúc kết thúc**: một giao dịch VOUCHER_BUY mua từ 1 đến {{const:MAX_VOUCHERS_PER_BUY}} phiếu, giá {{const:VOUCHER_PRICE_SATS}} sats mỗi phiếu. VOUCHER_BUY trong thời gian đúc là không hợp lệ.

Cả hai khoản đều trả vào ví phiếu do giao thức chỉ định. Trả thiếu làm cả giao dịch không hợp lệ; trả dư không được hoàn lại.

## 7.3 Một giao dịch dùng bao nhiêu phiếu

Số phiếu phụ thuộc vào kích thước giao dịch và mức phí thợ đào lúc đó:

```latex
\text{requiredVouchers} = \max\left(1,\ \left\lceil \frac{\text{vsize} \times \text{feeRate}}{ {{const:VOUCHER_FEE_COVER_SATS}} } \right\rceil\right)
```

vsize là kích thước ảo của giao dịch tính bằng vB; feeRate là mức phí thợ đào tính bằng sat/vB. Một phiếu trang trải {{const:VOUCHER_FEE_COVER_SATS}} sats phí thợ đào, và mỗi giao dịch dùng ít nhất một phiếu.

> [!EXAMPLE]
> Một giao dịch chuyển 405 vB: ở 9 sat/vB, 405 × 9 = 3.645 sats, nên cần 1 phiếu; ở 20 sat/vB, 405 × 20 = 8.100 sats, nên cần 3 phiếu.

Ví hiển thị số phiếu trong phần tóm tắt trước khi ký. Ví và các nút tuân theo công thức này; trình xác thực ghi lại số phiếu mà mỗi giao dịch thực sự khai báo.

## 7.4 Khi không đủ phiếu

Nếu số phiếu còn lại không đủ, ví dừng lại và để người nắm giữ chọn: mua thêm phiếu, hoặc chuyển sang chế độ riêng tư một phần và trả phí thợ đào từ ví Bitcoin của mình. Ở chế độ riêng tư một phần, số ZSAT và người nhận vẫn được ẩn, nhưng địa chỉ Bitcoin trả phí sẽ thấy được trên chuỗi. Ví không bao giờ tự chuyển chế độ.

## 7.5 Hạn dùng và chuyển nhượng

Phiếu không bao giờ hết hạn. Có thể gửi phiếu sang địa chỉ được che chắn khác, nhưng chỉ gửi riêng: một note gửi cho người nhận chứa ZSAT hoặc phiếu, không bao giờ cả hai.

## 7.6 Các nút được trả tiền thế nào

1. **Ghi có**: khi một nút chuyển tiếp giao dịch trả bằng phiếu và giao dịch được xác nhận, trình xác thực ghi có cho nút số phiếu đã dùng. Nút phải là nút đã đặt cọc hợp lệ và không bị đánh dấu sai lệch trạng thái; nếu không, phiếu vẫn bị tiêu nhưng không ghi có cho ai.
2. **Chốt kỳ**: sổ được chốt mỗi {{const:VOUCHER_SETTLEMENT_PERIOD_BLOCKS}} khối, chỉ tính các khoản ghi có đã có 6 xác nhận tại thời điểm chốt.
3. **Danh sách thanh toán**: mỗi nút được nhận N × {{const:VOUCHER_PRICE_SATS}} − {{const:VOUCHER_SETTLEMENT_NODE_FEE_SATS}} sats, trong đó N là toàn bộ phiếu chưa trả tại thời điểm chốt. {{const:VOUCHER_SETTLEMENT_NODE_FEE_SATS}} sats bị trừ là phần phí thợ đào của giao dịch thanh toán mà nút đó gánh. Danh sách được sắp theo quy tắc cố định và tính băm, nên nút nào cũng tự tính ra cùng một danh sách.
4. **Thanh toán**: ví phiếu trả theo danh sách và ghi số kỳ cùng giá trị băm danh sách vào OP_RETURN trong cùng giao dịch. Phiếu chỉ được đánh dấu đã trả khi khoản thanh toán khớp danh sách từng mục; nếu không, khoản đó không được tính và khoản nợ chuyển sang kỳ sau.

Ví phiếu do dự án giữ trong một địa chỉ đa chữ ký 2-of-3 và được dùng để thanh toán phí phiếu cho các nút. Một ví nóng nhỏ hơn chỉ giữ khoảng bốn tuần tiền chi trả; phần mềm nút tự động trả từ đó, và chỉ trả đúng các địa chỉ và số tiền trong danh sách công khai.

> [!NOTE]
> Việc ghi có bắt đầu từ giao dịch chuyển tiếp đầu tiên. Việc thanh toán định kỳ, tức các bước 2 đến 4 ở trên, sẽ được kích hoạt trong một bản phát hành phần mềm sau; trước đó, các khoản chưa trả tiếp tục được cộng dồn.

> [!NOTE]
> Danh sách, tình trạng thanh toán và số kỳ quá hạn của mỗi kỳ đều được công bố qua API dữ liệu của mọi nút, nên ai cũng kiểm tra được.
