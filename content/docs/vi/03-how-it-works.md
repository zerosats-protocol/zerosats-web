---
id: design
number: "3"
title: Cách hoạt động
---

Chương này giải thích cách Zerosats duy trì một sổ cái riêng tư trên một chuỗi công khai, và mỗi bên có thể hay không thể kiểm chứng điều gì.

## 3.1 Note

Một số dư ZSAT là tập hợp các note. Một note ghi số tiền, khóa của chủ sở hữu và một giá trị ngẫu nhiên. Trên chuỗi chỉ công bố cam kết của note: một giá trị băm không tiết lộ gì về nội dung. Mọi cam kết tạo thành một cây Merkle, và mọi nút đều giữ cùng một cây.

Khi chi một note, chủ sở hữu công bố nullifier của nó: một giá trị suy ra từ note và khóa bí mật của chủ sở hữu. Mỗi note chỉ có đúng một nullifier, nên lần chi thứ hai cho cùng một note sẽ bị từ chối. Không ai khác có thể nối một nullifier với cam kết mà nó xuất phát.

## 3.2 Bằng chứng

Để chi tiêu, người nắm giữ chứng minh bằng bằng chứng không tiết lộ rằng:

- các note đầu vào tồn tại trong cây cam kết;
- người nắm giữ sở hữu chúng;
- các nullifier được tính đúng;
- đầu vào và đầu ra cân bằng chính xác.

Bằng chứng không tiết lộ số tiền, chủ sở hữu hay vị trí đầu vào nào. Zerosats dùng bằng chứng Groth16 trên đường cong BN254, tạo trong trình duyệt và được mọi nút xác minh. MINT không cần bằng chứng vì đầu vào là khoản thanh toán bitcoin công khai; mọi giao dịch khác chi ZSAT đều cần.

## 3.3 Ghi lên Bitcoin

Mỗi giao dịch Zerosats được mang bởi các giao dịch Bitcoin. Dữ liệu đã mã hóa nằm trong witness của Taproot; các đầu ra Bitcoin mang các khoản thanh toán, như tiền đúc hay tiền bán trên thị trường. Vì Bitcoin bảo đảm mỗi đầu ra chỉ được chi một lần, một giao dịch mua bán và việc chuyển ZSAT tương ứng sẽ cùng thành công hoặc cùng không xảy ra.

## 3.4 Nút mạng và gốc trạng thái

Nút đọc từng khối Bitcoin kể từ độ cao bắt đầu đúc, áp dụng quy tắc và cập nhật trạng thái sổ cái: cây cam kết, các nullifier đã chi, lệnh niêm yết, khoản đặt cọc và phiếu riêng tư. Toàn bộ trạng thái được tóm lại thành một giá trị băm duy nhất, gọi là gốc trạng thái. Hai nút trung thực đã xử lý cùng các khối luôn tính ra cùng một gốc.

Các nút không bỏ phiếu và không thể dùng số đông để lật quy tắc. Nút tính ra gốc khác đơn giản là đã tính sai, và ai cũng có thể chứng minh điều đó bằng cách phát lại chuỗi với trình xác thực. Cũng có thể so sánh gốc trạng thái do nhiều nút đưa ra.

## 3.5 Điểm kiểm tra có chữ ký (DIGEST)

Mỗi nút đã đặt cọc công bố một điểm kiểm tra có chữ ký, gọi là DIGEST, ít nhất một lần mỗi {{const:STATUS_DIGEST_INTERVAL_BLOCKS}} khối. DIGEST được ghi lên Bitcoin và gắn khóa của nút với một độ cao khối, giá trị băm của khối đó và gốc trạng thái tại độ cao đó.

Một khi đã được đào, DIGEST không thể sửa hay rút lại. Vì vậy, một nút không thể cho những người dùng khác nhau thấy những gốc khác nhau mà không để lại bằng chứng công khai.

Ví hỏi nhiều nút và so sánh gốc trạng thái của chúng tại khối cao nhất mà tất cả đều đã đạt tới. Nút không trả lời thì không được tính. Một gốc được coi là thống nhất khi ít nhất hai phần ba số nút đã trả lời báo cáo gốc đó: khi đó ví chỉ đọc dữ liệu từ những nút này và cảnh báo về nút báo cáo gốc khác. Khi không gốc nào đạt hai phần ba, ví không dùng nút nào trong số đó và không thể ký cho đến khi chúng thống nhất. Không nút nào được ưu tiên, kể cả nút của chính dự án.

> [!NOTE]
> Khi chỉ có một nút, cách kiểm chứng độc lập duy nhất của người dùng là tự chạy một nút và so sánh gốc trạng thái. Ai cũng có thể làm điều đó.

## 3.6 Thiết lập tin cậy

Groth16 cần một nghi thức thiết lập một lần cho mỗi mạch. Thiết lập là an toàn miễn là có ít nhất một người tham gia đã hủy phần đóng góp bí mật của mình. Trước mainnet, Zerosats sẽ tổ chức một nghi thức đa bên công khai. Các đóng góp, biên bản và khóa cuối cùng sẽ được công bố, và giá trị băm của mỗi khóa xác minh được cố định trong tham số đồng thuận.

<!-- signet-only -->
Mạng thử nghiệm signet hiện dùng khóa chứng minh dành cho phát triển, không được tạo qua nghi thức. Coin thử nghiệm không có giá trị nên điều này không ảnh hưởng đến việc thử nghiệm; mainnet sẽ dùng khóa do nghi thức tạo ra.
<!-- /signet-only -->

<!-- rehearsal-only -->
Mạng diễn tập dùng một bộ khóa chứng minh riêng. Một mình dự án tạo ra bộ khóa này, không qua nghi thức đa bên công khai, nên dự án có thể giả mạo chứng minh trên mạng này. Coin diễn tập không có giá trị và sẽ bị hủy khi kết thúc diễn tập. Mainnet sẽ không dùng bộ khóa này mà dùng khóa do nghi thức tạo ra.
<!-- /rehearsal-only -->

## 3.7 Những gì vẫn công khai

Zerosats ẩn số dư, số tiền và việc ai trả ZSAT cho ai. Nó không ẩn:

- phía Bitcoin: các địa chỉ trả tiền đúc, tiền mua hoặc phí ở chế độ riêng tư một phần;
- loại giao dịch và thời điểm;
- lệnh niêm yết trên thị trường: kích thước và giá của mỗi lô là công khai để người mua có thể mua.
