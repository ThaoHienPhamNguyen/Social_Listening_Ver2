# YouTube: chỉ lấy video tiếng Việt theo ngành, bỏ danh sách thịnh hành chung

**Ngày:** 2026-12-14
**Phạm vi:** `src/lib/youtube-source.ts`, `src/lib/youtube-title.ts` (mới), `src/lib/youtube-search-client.ts`

## Vấn đề

Keyword YouTube trên dashboard phần lớn vô nghĩa hoặc lạc đề. Ví dụ từ lần chạy 2026-12-13: `breaking any`, `without breaking`, `gta 6 without`, `meri maa`, `farmani naaz`, `ben hen chieu`, `skibidi toilet`, `official mv`, `music video`, `3`, `2026`. Có 4 nguyên nhân:

1. **Tiêu đề không phải tiếng Việt** (tiếng Anh, Hindi, Uzbek, tiếng Việt không dấu). Từ điển tiếng Việt không tách được từ trong các tiêu đề này, nên mỗi từ đứng riêng và bị ghép thành các cụm vụn.
2. **Danh sách thịnh hành chung** (`chart=mostPopular&regionCode=VN`) chủ yếu là nhạc nước ngoài, game và nội dung thiếu nhi, không liên quan tới 3 ngành đang theo dõi (tài chính, giải trí, du lịch).
3. **Tag video** là danh sách từ khoá SEO, và **các từ chỉ định dạng video** (official, mv, teaser, remix, tiktok…) không phải là chủ đề.
4. Số đứng một mình (đã sửa riêng ở commit d50d70e).

## Quyết định (người dùng đồng ý 2026-12-14)

- **Bỏ danh sách thịnh hành chung.** YouTube chỉ còn tìm kiếm theo từ khoá gốc của từng ngành (`youtubeSeedKeywords`). Mỗi keyword vì vậy luôn gắn với một ngành.
- **Chỉ giữ video có tiêu đề tiếng Việt có dấu** (`isVietnameseTitle`). Tìm kiếm thêm `relevanceLanguage=vi`.
- **Chỉ dùng tiêu đề, bỏ tag.** Trước khi đưa vào pipeline keyword, tiêu đề được làm sạch bằng `cleanYouTubeTitle`: bỏ hashtag, nội dung trong ngoặc và các từ chỉ định dạng, thay bằng dấu ngắt câu `|`.

## Hệ quả

- YouTube ra ít keyword hơn nhưng đúng trọng tâm hơn. Không còn keyword YouTube nào thiếu ngành.
- Video tiếng Việt không dấu bị bỏ. Chấp nhận được, vì đây là nhóm sinh ra nhiều keyword vụn nhất.
- Quota YouTube API giảm khoảng 1 đơn vị mỗi lần chạy, do không còn gọi `mostPopular`.
- Đường dự phòng khi tắt `KEYWORD_PIPELINE` cũng không còn dùng danh sách thịnh hành, và cũng lọc tiêu đề tiếng Việt. Ở đường này tag vẫn được dùng như cũ, qua `aggregateYouTubeKeywords`.
