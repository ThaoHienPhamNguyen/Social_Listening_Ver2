# Gom keyword theo sự kiện

**Ngày:** 2026-12-14
**Trạng thái:** thiết kế, chờ duyệt
**Liên quan:** `2026-12-11-local-keyword-quality-design.md` (pipeline keyword local)

## 1. Ý định

Mục tiêu của danh sách hot topic là **cho người xem biết keyword nào đang trending**. Hiện một sự kiện bị tách thành nhiều keyword lẻ, mỗi keyword đứng một mình thì khó hiểu và chia nhỏ độ nóng của sự kiện. Ví dụ thật ngày 2026-12-13: 13 bài báo về **Ngày của Phở 2026** sinh ra 8 keyword: `ngày của phở` (5 bài), `khách chọn phở` (4), `triệu tô phở` (3), `hội phở 2026` (2), `từng gói phở đệ nhất` (2), `phở bò kho`, `hương vị phở việt`, `sắn phở vịt` (1 bài mỗi cụm).

Người dùng muốn thấy **một** keyword là tên sự kiện (`ngày của phở` hoặc `hội phở 2026`), với độ nóng của cả sự kiện.

## 2. Mục tiêu / Không làm

**Mục tiêu**
- Các văn bản (bài báo, video, bài đăng) cùng nói về một sự kiện trong một lần chạy được gom thành một nhóm, mang **một** keyword đại diện.
- Độ nóng của keyword đại diện = số văn bản trong nhóm (13 bài ở ví dụ trên), không chia nhỏ ra nữa.
- Keyword đại diện là tên tự nói lên được trend.

**Không làm lần này**
- Hiện tiêu đề bài báo tiêu biểu trên dashboard: để thành bước riêng, sau.
- Không đổi schema DB, không đổi giao diện dashboard.
- Không gom xuyên nguồn (RSS với YouTube), cũng không gom xuyên ngày. Phần đặt tên ổn định qua các ngày đã có ở bước canonicalize.

**Thất bại nếu**
- Gom nhầm các sự kiện khác nhau vào cùng một nhóm, ví dụ mọi tin "giá vàng" và "lãi suất" thành một. Gom thiếu còn chấp nhận được, gom nhầm thì không.

## 3. Thiết kế

Thêm một bước **gom sự kiện** vào `KeywordPipeline.run`, ngay sau bước chọn keyword cho từng văn bản và trước bước canonicalize. Chỉ chạy ở tầng `full` (cần vector).

1. **Gom văn bản:** nhúng (embedding) toàn bộ văn bản của lần chạy (vector đã có sẵn từ bước chọn keyword, không tốn thêm). Hai văn bản cùng nhóm nếu độ giống tiêu đề ≥ `EVENT_THRESHOLD` **và** chúng **có chung ít nhất một keyword** sau bước chọn. Điều kiện thứ hai là chốt an toàn chống gom nhầm: tiêu đề giống nhau về văn phong nhưng khác sự kiện thì thường không có chung keyword. Nhóm được tạo theo kiểu liên thông: A–B cùng nhóm, B–C cùng nhóm thì A, B, C chung một nhóm.
2. **Đặt tên cho nhóm từ chính tiêu đề các bài** (`event-label.ts`, người dùng chỉnh lại 2026-12-14: tên phải vừa có hành động vừa có chi tiết, như `trúng vietlott 52 tỷ đồng`, chứ không chỉ `52 tỷ đồng`). Tên là cụm chữ liền nhau mà ít nhất một nửa số bài (tối thiểu 2) cùng có, tối đa 8 âm tiết, đã bỏ hư từ ở hai đầu và một số từ đệm ở giữa (hơn, một, khoảng). Cách xếp hạng: độ dài thắng cho tới 5 âm tiết; vượt mức đó thì ưu tiên cụm có nhiều bài cùng chứa hơn, rồi cụm xuất hiện sớm hơn trong tiêu đề (vế đầu của tiêu đề thường là chủ đề), rồi cụm dài hơn. Nếu không có cụm nào đạt thì quay về cách chọn trong số keyword của các văn bản trong nhóm:
   1. keyword xuất hiện trong **nhiều văn bản nhất** của nhóm;
   2. hoà thì ưu tiên **tên riêng** (khối viết hoa trong văn bản gốc) hoặc cụm **có năm hoặc số**;
   3. vẫn hoà thì ưu tiên cụm ngắn hơn, rồi tới thứ tự xuất hiện.
3. **Gán lại:** mọi văn bản trong nhóm nhận keyword `[tên nhóm]`. Các keyword phụ của nhóm không còn thành trend riêng. Văn bản không thuộc nhóm nào giữ nguyên keyword như hiện nay.
4. Sau đó **canonicalize như cũ** để giữ tên ổn định qua các lần chạy và các ngày.

**Bổ sung 2026-12-14 (người dùng đồng ý sau khi xem kết quả đánh giá):**
- **Nối qua tên riêng chung** (`name-anchors.ts`): hai văn bản giống nghĩa (cosine ≥ `EVENT_THRESHOLD`) cũng được nối nếu cùng nhắc một tên riêng, như "Tăng Duy Tân" hay "Ngày của Phở", kể cả khi không có keyword chung. Tên riêng đọc từ chữ viết hoa: bỏ qua cụm Viết Hoa Từng Chữ và VIẾT HOA TOÀN BỘ, chữ "của" được phép nằm giữa tên, và bỏ hư từ mở đầu câu ("Đến Ngày của Phở"). Chỉ dùng tên **từ 3 âm tiết trở lên**, vì tên 2 chữ thường là tỉnh hoặc thành phố ("Lạng Sơn" từng nối tin nghệ thuật với tin du lịch). Tên nào xuất hiện ở quá 3% số văn bản (tối thiểu 8) cũng bị bỏ, vì quá phổ biến (ví dụ "Việt Nam").
- **Tên nhóm luôn có chủ thể:** nếu cụm được chọn không chứa tên riêng nào mà các bài trong nhóm cùng nhắc, ghép tối đa 2 tên (mỗi tên 2–4 âm tiết) vào đầu, ví dụ `bích phương, tăng duy tân: 2 năm yêu kín tiếng`. Phần chủ thể ghép vào đầu **không tính** vào giới hạn 8 âm tiết của tên nhóm (giới hạn chỉ áp cho cụm chữ lấy từ tiêu đề), nên tên đầy đủ có thể dài tới 8 + 2×4 âm tiết.
- **Sửa sau review (2026-12-14):**
  - Tên nhóm bỏ ngày tháng ở cuối (`lãi suất bidv mới nhất ngày 13/12` → `lãi suất bidv mới nhất`), và tên nhóm đã lưu hôm trước (từ 4 âm tiết trở lên, hoặc có dạng `chủ thể: cụm`) được giữ lại ở bước canonicalize dù không nằm trong tập ứng viên hôm nay, để tên sự kiện không đổi mỗi ngày. Mảnh keyword cũ 2 âm tiết vẫn bị lọc như trước.
  - Từ đệm (hơn, một, khoảng) chỉ bị bỏ khi đứng trước con số ("hơn 52 tỷ"), để không làm hỏng tên như "Một bát thương".
  - Tên riêng dùng để nối phải xuất hiện ít nhất một lần **không** ở đầu câu/vế ("Người Hà Nội đổ xô…" không tạo tên `người hà nội`), kết thúc ở dấu phẩy, tách ở gạch nối liền ("Bích Phương-Tăng Duy Tân"), và bỏ một danh sách nhỏ tên quá phổ biến (`hồ chí minh`, `thành phố hồ chí minh`, `tp hồ chí minh`, `việt nam`, `hà nội`).
  - Nối chỉ qua tên riêng (không chung keyword nào) cần độ giống ≥ `EVENT_THRESHOLD + ANCHOR_EXTRA_THRESHOLD` (0.03), vì tiêu đề khuôn mẫu cùng nhắc tên lãnh đạo thường là các sự kiện khác nhau.
- Kết quả trên dữ liệu thật: nhóm Tăng Duy Tân và Bích Phương gom được 9 bài, nhóm Ngày của Phở gom được 5 bài (trước đó là 3).

`EVENT_THRESHOLD` nằm trong `config.ts`, chốt bằng bước đánh giá. Áp dụng cho mọi nguồn dùng pipeline (RSS, YouTube, Threads, Facebook).

## 4. Đánh giá

Mở rộng `npm run eval-keywords` để in **các nhóm sự kiện**: tên nhóm, số văn bản, danh sách tiêu đề. Chạy trên 2026-12-13 (có ví dụ Ngày của Phở) và một ngày khác. Người dùng duyệt danh sách nhóm và top-20 trước khi đưa lên. Kiểm tra cụ thể:
- 13 bài phở thành **một** nhóm (hoặc 2 nhóm lớn), tên là `ngày của phở` hoặc `hội phở 2026`.
- Không nhóm nào chứa các sự kiện rõ ràng khác nhau.

## 5. Các cách đã cân nhắc

| Cách | Đánh giá |
|---|---|
| Hạ ngưỡng ghép keyword (0.92 xuống thấp hơn) | `khách chọn phở` với `triệu tô phở` vốn khác nghĩa nhau, hạ ngưỡng sẽ ghép nhầm hàng loạt cụm khác. Loại |
| Gom chỉ theo bài báo có chung keyword | Bỏ sót: `hội phở 2026` và `khách chọn phở` không chung bài nào. Dùng làm chốt an toàn thay vì tiêu chí chính |
| **Gom theo độ giống tiêu đề + chung keyword (chọn)** | Bắt được sự kiện nhiều bài, có chốt chống gom nhầm, miễn phí |
