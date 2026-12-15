# Lớp chất lượng keyword chạy local (từ điển + vector), song song với AI

**Ngày:** 2026-12-11
**Trạng thái:** thiết kế, chờ duyệt

## 1. Ý định và lý do

Keyword hiển thị trên dashboard (hot topics, trending, topic detail) đang lẫn nhiều cụm vô nghĩa. Hai nguyên nhân:

1. **Khi không có AI** (OpenAI hết tiền từ 2026-11-06), RSS/Threads rơi về `extractKeywords()` trong `src/lib/keyword-extractor.ts`. Hàm này ghép 2 **âm tiết** liền nhau, mà tiếng Việt viết cách theo âm tiết chứ không theo từ, nên hay cắt ngang từ: "tăng **trưởng tài** chính" thành `trưởng tài`, "**nhà đầu** tư" thành `nhà đầu`. YouTube và Facebook *luôn* dùng hàm này, kể cả khi có AI.
2. **Khi có AI**, chất lượng cũng không tốt. Mẫu thật ngày 2026-10-28: `qua đời`, `tiếp đà tăng mạnh`, `40 người`, `gần 0%` (chung chung hoặc vô nghĩa khi đứng một mình); `nhân sự xuống thấp nhất 10 năm` (quá dài, hầu như không lặp lại ở bài khác, nên không đếm được độ nóng).

Người dùng muốn một **giải pháp lâu dài, miễn phí**, chạy **song song với AI**: tự chạy được khi AI hỏng hoặc hết tiền, và khi AI có thì AI chỉ là một nguồn ứng viên đi qua cùng bộ kiểm soát chất lượng, không còn là điểm hỏng duy nhất.

## 2. Mục tiêu / Không làm / Thất bại nếu

**Mục tiêu**
- Không còn mảnh cắt ngang từ (`trưởng tài`, `nhà đầu`, `hóa việt`, `sinh sinh`) trong keyword được shortlist.
- Giảm mạnh keyword chung chung (`phát triển`, `tiếp tục`, `hôm nay`, `qua đời`, `official mv`).
- Gom các biến thể cùng một chủ đề thành một keyword để đếm chung. Ví dụ YouTube 2026-11-12 có hơn 15 biến thể của "3 phải 6 đừng" (`3 phai 6 dung official mv`, `mv 3 phải 6 đừng`…).
- Chạy hoàn toàn miễn phí trên GitHub Actions, không gọi API trả phí.
- Chạy được cả khi có lẫn không có OpenAI.

**Không làm (ngoài phạm vi)**
- Không đổi giao diện dashboard, không đổi schema DB: `candidate_topics` vẫn mỗi dòng một `keyword`.
- Không đụng tới phân loại ngành (`match-categories.ts` / classifier) và tóm tắt (`summarize-topics`).
- Không làm sentiment.
- Không chuyển AI sang nhà cung cấp khác (Gemini là việc riêng, để sau).

**Thất bại nếu** (kể cả khi chạy được về mặt kỹ thuật)
- Lỗi tải hoặc chạy mô hình vector làm cả bước `discover` không ghi được dữ liệu. Bắt buộc phải có đường lui.
- Thời gian chạy `discovery-ingest` tăng quá ~10 phút mỗi lần (3 lần/ngày).
- Lọc quá tay đến mức hot topics trống hoặc chỉ còn vài keyword mỗi ngày.

## 3. Ràng buộc

- Node ≥ 22, ESM chạy bằng `tsx` (xem các ghi chú interop CJS/ESM trong codebase), TypeScript, test bằng vitest.
- Chạy trên runner `ubuntu-latest` của GitHub Actions: chỉ có CPU, không GPU, 3 lần/ngày trong `discovery-ingestion.yml`.
- Khối lượng: khoảng 1.000 tiêu đề RSS/ngày (`LOOKBACK_DAYS = 1`), khoảng 200 video YouTube mỗi lần chạy.
- Thư viện vector: `@huggingface/transformers` (ONNX runtime cho Node, bản 4.x còn được cập nhật đến 2026-11). Đã loại `vntk` (bỏ dở từ 2022, phụ thuộc native `crfsuite`/`fasttext`).
- Danh sách từ tiếng Việt và mô hình phải có giấy phép cho phép dùng thương mại hoặc nội bộ (người dùng làm ở công ty fintech).

## 4. Các hướng đã cân nhắc

| | Hướng | Đánh đổi |
|---|---|---|
| A | Chỉ dùng từ điển: tách từ theo danh sách từ tiếng Việt, chỉ giữ từ trọn vẹn hoặc tên riêng | Nhẹ, nhanh, chặn hết mảnh cắt ngang từ. Nhưng không loại được từ đúng chính tả mà chung chung, và không gom được biến thể |
| B | Chỉ dùng vector: chấm điểm cụm theo độ gần nghĩa với tiêu đề, gom cụm gần nghĩa | Loại được từ chung chung, gom được chủ đề. Nhưng nặng hơn, và vẫn có thể chọn mảnh vì mảnh gần nghĩa với từ đầy đủ |
| **C** | **Kết hợp: từ điển chặn mảnh trước, vector chấm điểm và gom sau. AI (khi có) là một nguồn ứng viên đi qua cùng pipeline** | **Chất lượng tốt nhất, độc lập với AI. Khối lượng làm nhiều nhất** |

**Người dùng chọn C** (2026-12-11), vì muốn một lớp tự chạy được và kiểm soát chất lượng cả output của AI.

## 5. Thiết kế

### 5.1 Luồng xử lý

```
văn bản (tiêu đề RSS / tiêu đề+tag YouTube / bài Threads, Facebook)
  │
  ├─► [1] Tách từ bằng từ điển ──► [2] Sinh ứng viên ──┐
  │                                                    ├─► [3] Chấm điểm vector theo từng văn bản
  └─► (nếu có) cụm do AI trả về ───────────────────────┘          │
                                                                  ▼
                                    keyword đã chọn cho từng văn bản (≤ 3)
                                                                  │
                                    [4] Gom theo ngày, mọi văn bản của một nguồn
                                                                  ▼
                                    keyword chuẩn (canonical) + metric cộng dồn
                                                                  │
                                    aggregate-*-keywords.ts như hiện tại ─► candidate_topics
```

### 5.2 Các bước

**[1] Tách từ bằng từ điển.** Tách theo **từ dài nhất khớp được** (longest-match), từ trái sang phải trên các âm tiết đã viết thường, dựa vào một danh sách từ tiếng Việt (gồm cả từ ghép 2–4 âm tiết) được đóng gói trong repo. Âm tiết không khớp từ nào thì thành từ đơn. Chuỗi viết hoa liên tiếp ở giữa câu (logic `extractEntityPhrases` hiện có) được giữ thành một khối tên riêng, không bị tách.

**[2] Sinh ứng viên.** Ứng viên là chuỗi 1–3 **từ** liền nhau (không phải âm tiết), cộng với khối tên riêng và cụm có số (`apec 2027`, `goty 2026`). Bỏ ứng viên bắt đầu hoặc kết thúc bằng stop word, bỏ ứng viên nằm trong danh sách chung chung (mở rộng từ `GENERIC_PHRASES` hiện có). Vì ranh giới ứng viên luôn trùng ranh giới từ, `trưởng tài` không bao giờ xuất hiện.

**[3] Chấm điểm vector (theo từng văn bản).** Dùng một mô hình embedding đa ngôn ngữ (xem 5.4) để nhúng văn bản và từng ứng viên, điểm = độ tương đồng cosine. Chọn tối đa 3 ứng viên theo MMR (vừa gần nghĩa với văn bản, vừa khác nhau), và chỉ giữ ứng viên có điểm vượt ngưỡng `MIN_SCORE`. Cụm do AI trả về (khi có) được nhập vào cùng tập ứng viên và chấm điểm y hệt, không được ưu tiên.

**[4] Gom theo ngày.** Nhúng toàn bộ keyword đã chọn của một nguồn trong một lần chạy, rồi gom những keyword có cosine ≥ `MERGE_THRESHOLD` vào cùng một nhóm. Keyword đại diện của nhóm là biến thể xuất hiện ở **nhiều văn bản nhất**; nếu hoà thì lấy biến thể ngắn hơn. Metric của nhóm là tổng metric các thành viên, mỗi văn bản chỉ tính một lần cho mỗi nhóm. Phần đếm của `aggregate-rss-keywords.ts` / `aggregate-youtube-keywords.ts` chạy trên keyword đã chuẩn hoá này.

**Tên keyword chuẩn phải ổn định giữa các lần chạy và giữa các ngày** *(quyết định của Claude)*. Workflow chạy 3 lần/ngày và ghi đè theo `(source, keyword, date)`, còn `rank-and-select.ts` tính growth từ lịch sử 7 ngày theo **đúng chuỗi keyword**. Nếu tên nhóm đổi qua lại ("mv 3 phải 6 đừng" ↔ "3 phải 6 đừng") thì sẽ ra dòng trùng trong ngày, và growth bị reset liên tục. Vì vậy, trước khi đặt tên một nhóm, so nhóm đó với các keyword đã lưu của **cùng nguồn trong 7 ngày gần nhất** (đọc từ `candidate_topics`). Nếu có keyword cũ đạt cosine ≥ `MERGE_THRESHOLD` thì **dùng lại đúng tên cũ**. Chỉ khi không khớp mới đặt tên mới theo luật trên. Chấp nhận khoảng 7 ngày đầu sau khi chuyển đổi growth kém chính xác, vì đa số chuỗi keyword là mới (giống mọi keyword mới hiện nay).

**Phạm vi gom** *(quyết định của Claude)*: gom trên **toàn bộ văn bản của một nguồn trong một lần chạy**, không tách theo category. Category vẫn gắn như hiện nay sau khi gom.

### 5.3 Tích hợp

- Một module mới (ví dụ `src/lib/keyword-quality/`) đưa ra một interface dạng `TopicExtractor` hiện có: `extractTopics(texts: string[]): Promise<string[][]>`, cùng một bước gom theo ngày.
- **RSS** (`rss-topic-source.ts`): khi có AI, gọi `OpenAiTopicExtractor` như cũ rồi đưa kết quả làm ứng viên bổ sung. AI lỗi hoặc không có key thì pipeline local vẫn chạy đầy đủ, thay cho `extractKeywords()`.
- **YouTube** (`aggregate-youtube-keywords.ts`): tiêu đề và tag đi qua pipeline local thay cho `extractKeywords()` + tag thô.
- **Threads / Facebook** (`deep-crawl.ts`, `deep-crawl-facebook.ts`, hiện đang tạm dừng vì Apify): dùng cùng pipeline. Nối dây luôn trong dự án này để khi bật lại Apify là có ngay.
- **Mọi nơi lưu keyword đều dùng keyword chuẩn sau bước [4]** *(quyết định của Claude)*: `topic_article_data` (link bài cho tóm tắt), cùng cột `keyword` trên các dòng bài Threads/Facebook (`topic_social_data`, dữ liệu page Facebook) mà `aggregate-engagement` dùng để nhóm tương tác. Như vậy mọi bảng khớp với `candidate_topics`.
- `extractKeywords()` cũ được giữ làm **đường lui cuối**: chỉ dùng khi chính pipeline local lỗi.

### 5.4 Mô hình và từ điển

- **Mô hình embedding:** một mô hình đa ngôn ngữ nhỏ, có bản ONNX lượng tử hoá dùng được với `@huggingface/transformers`, hỗ trợ tiếng Việt tốt. Ứng viên: `multilingual-e5-small`, `paraphrase-multilingual-MiniLM-L12-v2`. Chọn bằng bước đánh giá ở mục 6. Mô hình được cache bằng `actions/cache` giữa các lần chạy.
- **Danh sách từ:** một danh sách từ tiếng Việt công khai, lưu thành file dữ liệu trong repo, không tải lúc chạy. **Chỉ nhận giấy phép dễ dãi**: MIT, Apache-2.0, BSD, CC0, CC-BY *(quyết định của Claude, vì người dùng làm ở fintech)*. Loại GPL, CC-BY-SA (share-alike), "chỉ dùng cho nghiên cứu" và loại không ghi giấy phép. Nếu không tìm được danh sách nào đủ độ phủ từ ghép với giấy phép này, dừng lại và báo người dùng trước khi chọn danh sách khác. Mô hình embedding áp dụng cùng tiêu chí giấy phép.

### 5.5 Đường lui và khả năng quan sát

Các tầng lùi, từ tốt nhất đến kém nhất:
1. Đầy đủ: từ điển + vector (+ AI nếu có).
2. Mô hình tải hoặc chạy lỗi: chỉ dùng từ điển [1][2], chọn ứng viên theo luật đơn giản, bỏ bước gom [4].
3. Pipeline local lỗi: dùng `extractKeywords()` cũ.

Mỗi lần chạy phải **log rõ đã chạy ở tầng nào**. Nếu không ở tầng 1 thì ghi vào `result.errors` để workflow báo đỏ. Không được lặp lại tình huống lỗi im lặng cả tuần như sự cố 2026-11.

**AI lỗi thì không tính là pipeline hỏng** *(quyết định của Claude)*. AI giờ chỉ là nguồn phụ, nên AI lỗi (hết tiền, sai key) vẫn tính là tầng 1 và workflow không báo đỏ. Nếu không, workflow sẽ đỏ mãi cho tới khi nạp tiền. Tuy vậy, lỗi AI phải **hiện rõ**: in cảnh báo GitHub (`::warning::`) để nó lên trang tổng kết của run, và **ngừng gọi AI cho phần còn lại của lần chạy** sau lỗi đầu tiên, để không gọi thất bại hàng chục lần.

## 6. Đánh giá: làm sao biết đã tốt hơn

- **Bộ mẫu:** tiêu đề RSS thật của vài ngày trong tháng 10 (lúc AI còn chạy, `topic_article_data` có output AI để so) và tháng 11 (lúc chạy regex), cộng với tiêu đề YouTube.
- **Script đánh giá offline:** in bảng so sánh cạnh nhau, gồm regex cũ / AI cũ (nếu có) / pipeline mới, cho keyword từng tiêu đề và top-20 keyword của ngày.
- **Chỉ số tự động:** tỉ lệ mảnh cắt ngang từ trong top keyword (mục tiêu ≈ 0), số keyword/ngày (không được tụt quá mạnh), thời gian chạy.
- **Người dùng duyệt** top-20 của 2–3 ngày mẫu, và chốt luôn các ngưỡng `MIN_SCORE`, `MERGE_THRESHOLD` cùng việc chọn mô hình **trước khi** đưa lên production.
- **Cách triển khai** *(quyết định của Claude)*: code được merge sau một **công tắc (biến môi trường), mặc định tắt**, nên đường cũ vẫn chạy trên production. Script đánh giá tạo ra một gói so sánh để người dùng duyệt. Người dùng đồng ý thì mới bật công tắc trong workflow. Nhờ vậy không phải dừng giữa chừng để chờ duyệt mới được merge.

## 7. Phần để người làm tự quyết

- Cấu trúc file và module cụ thể, tên hàm.
- Giá trị ban đầu của `MIN_SCORE`, `MERGE_THRESHOLD` và số ứng viên tối đa: chốt bằng bước đánh giá.
- Thuật toán gom ở [4] (single-link, ngưỡng tham lam…), miễn là ổn định và chạy nhanh với vài trăm keyword.
- Cách cache mô hình trong Actions.

## 8. Việc tiếp theo sau dự án này

- **Chạy lại keyword RSS giai đoạn 2026-11-06 → 2026-12-04** bằng pipeline mới. Người dùng đã đồng ý chạy lại, và giờ làm được miễn phí. Đây là việc riêng sau khi pipeline đã chạy ổn trên production.
- Chuyển AI sang Gemini miễn phí (tuỳ chọn, để sau).

## 2026-12-15: clause-fragment and amount filters

Production 2026-12-14 shortlisted "vàng sắp", "nhưng nhà đất", "bảo vệ 3.000 tỷ", "1,8 tỷ đồng", "hơn 52 tỉ". `candidates.ts` now rejects a candidate that:

- starts or ends on a conjunction / aspect adverb (`EDGE_FUNCTION_WORDS`: nhưng, mà, hay, sắp, vẫn, đang…), or has "nhưng" inside;
- is only an amount (numbers, money/quantity units, qualifiers like hơn/gần), or opens on a unit whose number was cut off ("tỉ đồng mở đường");
- ends on an amount not preceded by an entity ("bảo vệ 3.000 tỷ" dropped, "vietlott 52 tỷ đồng" kept);
- opens on a number and has ≤4 syllables ("20 chuyến bay", "2027 nghe").

Eval on 2026-12-14 RSS (440 titles): amount phrases gone from the top 20; "giá vàng thế giới giảm" became the top group (9 articles).

### General fragment rules (2026-12-15, same day)

User asked for general rules instead of one-off word lists. Root causes found and fixed:

- **Tone-mark placement** (`tone-marks.ts`): the word list is mostly old style ("văn hoá", "khoẻ"), titles new style ("văn hóa"), so common words were never matched and split ("màu văn hóa"). Lexicon and input are both mapped to new style.
- **Double-encoded HTML entities**: `decodeHtmlEntities` now decodes until stable, and the pipeline decodes its input (stored titles held "&apos;", producing "việt nam&apos").
- **Name detection splitting words** (`segmenter.ts`): a lone capitalized syllable that forms a dictionary word with a neighbour is not a name ("Điểm đến Di sản"); a clause-initial capitalized word joins a name starting right after it unless it is an opener/title ("Lâm Đồng", not "Ông Trump").
- **Predicate words** (`candidates.ts`): candidates containing negation/modal words (không, chưa, cần, muốn, phải, có thể…) are subject+predicate fragments ("song hye kyo không ngờ"); nouns like "không gian", "cần sa" excepted. "bị" is an edge word.
- **Corpus boundary check** (`generateCandidatesForTexts`): a phrase that in all of its 2+ occurrences sits next to the same word is a piece of the longer phrase and is dropped in favour of it.
- **Event labels** (`event-label.ts`): after the contiguous shared phrase, append in order any word that ≥ half the members use later in the same clause (skipping time/date words), so 8 gold articles get "giá vàng giảm" rather than "giá vàng".
- Added "điểm đến", "việt nam" to the word-list supplement.

Eval 2026-12-14: "giá vàng giảm" is the top keyword (13 articles); residual fragments from the screenshot are gone.
