# Tạm dừng Apify (Threads deep-crawl)

**Ngày:** 2026-12-11
**Lý do:** tài khoản Apify hết credit. Job `deep-crawl` lỗi ở mọi lần chạy (từ chối ngay, không tốn tiền) và làm workflow *Discovery ingestion* luôn báo đỏ. Người dùng quyết định: trước mắt chỉ thu thập dữ liệu miễn phí, phần có phí tính sau.

## Đã thay đổi

- Gỡ 2 job khỏi `.github/workflows/discovery-ingestion.yml`:
  - `deep-crawl`: gọi Apify lấy bài Threads.
  - `aggregate-engagement`: chỉ tổng hợp tương tác từ dữ liệu Apify (Threads/Facebook), không có Apify thì không còn gì để tổng hợp.
- `rank-and-select` giờ chỉ phụ thuộc `discovery-ingest`, còn `summarize-topics` chỉ phụ thuộc `rank-and-select`.
- **Không xoá code** Apify trong `src/` (`deep-crawl.ts`, `apify-*-client.ts`, `aggregate-engagement.ts`…) cùng test của chúng, để khôi phục chỉ cần sửa workflow.

## Hệ quả

- Không có dữ liệu Threads mới. Thực tế Threads đã không có dữ liệu từ 2026-11-11, khi Apify bắt đầu lỗi.
- Các chỉ số tương tác (engagement) trên dashboard đứng yên ở dữ liệu cũ.
- Facebook deep-crawl (`npm run deep-crawl-facebook`) vốn không nằm trong lịch chạy, nên không bị ảnh hưởng.
- Secret `APIFY_TOKEN` trên GitHub vẫn để nguyên, chỉ là không job nào dùng.

## Khôi phục khi đã nạp lại credit Apify

1. Thêm lại 2 job dưới đây vào `jobs:` trong `discovery-ingestion.yml`.
2. Đổi `rank-and-select.needs` thành `[discovery-ingest, deep-crawl]`, `summarize-topics.needs` thành `[rank-and-select, deep-crawl]`.
3. Hoàn tác các thay đổi trong `tests/discovery-workflow.test.ts` (xem commit tạm dừng này trong `git log`).
4. Kiểm tra `APIFY_TOKEN` trong GitHub Secrets còn hợp lệ.

```yaml
  deep-crawl:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'npm'
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
      - run: npm run deep-crawl
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SUPABASE_SERVICE_KEY: ${{ secrets.SUPABASE_SERVICE_KEY }}
          APIFY_TOKEN: ${{ secrets.APIFY_TOKEN }}
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}

  aggregate-engagement:
    needs: [deep-crawl]
    if: ${{ !cancelled() }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'npm'
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
      - run: npm run aggregate-engagement
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SUPABASE_SERVICE_KEY: ${{ secrets.SUPABASE_SERVICE_KEY }}
```
