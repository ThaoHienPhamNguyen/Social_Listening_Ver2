# Google Trends: chuyển từ scraper không chính thức sang RSS feed chính thức

**Ngày:** 2026-11-13
**Phạm vi:** `src/lib/google-trends-source.ts`, `src/rank-and-select.ts`

## Vấn đề

Từ **2026-11-05**, `candidate_topics` không còn dòng `source = 'google_trends'` nào. Gọi thử từ local:

```
GoogleTrendsApi.dailyTrends failed: Invalid response format: missing nested JSON
```

`@alkalisummer/google-trends-js@0.3.7` scrape một endpoint nội bộ của Google (`batchexecute`). Google đã đổi định dạng response của endpoint đó → thư viện không parse được. Đây **không phải rate limit** (không có 429). 0.3.7 là bản mới nhất, gói không cập nhật từ 2025-09 → không có bản để nâng cấp.

## Quyết định

Thay bằng RSS feed công khai của Google: `https://trends.google.com/trending/rss?geo=VN`.

- Là endpoint công khai, ổn định hơn nhiều so với scrape API nội bộ; không cần thêm dependency (dùng `rss-parser` sẵn có, đã dùng cho sub-project 1).
- Mỗi `<item>`: `<title>` → `keyword`, `<ht:approx_traffic>` (dạng `"100+"`, `"1000+"`) → `metric_value` (lấy số sàn của khoảng).
- Gỡ hẳn `@alkalisummer/google-trends-js`, `normalizeGrowthRate()`, `resolveGoogleTrendsApi()`.

## Hệ quả / đánh đổi

| | Scraper cũ | RSS feed |
|---|---|---|
| Số topic / lần | ~80 | ~10 (thực tế lần fetch 2026-11-13: 10 item) |
| Traffic | số cụ thể | khoảng làm tròn (`100+`, `200+`, `500+`, `1000+`) |
| Growth | `trafficGrowthRate` có sẵn | **không có** |

- **`growth_rate`:** Google Trends giờ fetch với `growth_rate: null`, và `rank-and-select.ts` **bỏ ngoại lệ `google_trends`** — tính growth từ baseline 7 ngày của chính `candidate_topics`, giống YouTube/RSS/Threads/Facebook. Phần lớn keyword trending là mới mỗi ngày → sẽ nhận sentinel `999`. Vì feed chỉ có ~10 item, nhỏ hơn hoặc bằng `topPerSource` mặc định (10), nên toàn bộ keyword Google Trends trong ngày vẫn vào shortlist — thứ tự giữa chúng không ảnh hưởng gì.
- **Baseline lẫn đơn vị cũ/mới:** lịch sử cũ dùng traffic của scraper, đơn vị khác. Dòng `google_trends` cuối cùng của scraper là 2026-11-05, đã nằm ngoài cửa sổ 7 ngày tính từ 2026-11-13 → không bị lẫn.
- **Feed trống = lỗi:** nếu feed parse thành công nhưng không có item nào, `fetchCandidates()` throw, để thay đổi định dạng trong tương lai hiện thành lỗi trong kết quả run thay vì một ngày trống im lặng (chính kiểu lỗi đã khiến sự cố này không ai phát hiện suốt 1 tuần).

## Không làm trong thay đổi này

- `ht:news_item` (bài báo liên quan đến mỗi trend) có sẵn trong feed, có thể dùng làm context cho phân loại category / summary sau này — chưa dùng.
- `/help` vẫn còn câu mô tả discovery layer cũ (đã ghi nợ từ Apify redesign) — không đổi ở đây.
