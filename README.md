# Ghi điểm bài

Web app ghi điểm bài Phỏm, dùng trên một máy, không cần đăng nhập. Dữ liệu lưu trong trình duyệt (localStorage, key `gdb.v1`); sao lưu bằng **Xuất CSV**.

Bản chạy: https://trannhan11196.github.io/ghi-diem-bai/

## Tính năng chính
- Danh sách bàn, lọc/sắp xếp, chọn nhiều để xuất CSV hoặc xóa.
- Tạo bàn: tối đa 10 người, chế độ Tự do / Giới hạn (điểm hoặc số ván), điểm mặc định theo hạng (Nhất tự tính = tổng điểm người thua), Móm, Ù, cảnh báo tổng ván khác 0.
- Nhập ván: Bấm nhanh (Nhất/Nhì/Ba/Bét/Móm, Ù có đền) hoặc Bàn phím; ghi chú; sửa/xóa ván, giữ highlight hạng khi sửa.
- Ăn cây: nhập trong từng ván (tab Ăn cây), có lịch sử từng lượt, xóa được; điểm 1/1/2 (chốt)/2 tính theo từng người ăn trong ván; cảnh báo đền khi một người bị ăn 3 cây.
- Kết thúc: Chốt điểm (cấn trừ ăn cây), bảng xếp hạng, danh hiệu vui, chia sẻ ảnh; Chơi tiếp.
- Biểu đồ điểm tích lũy, quay số chọn người chia, cài lên màn hình chính (PWA, chạy được khi mất mạng).

## Cấu trúc
Không có bước build: `index.html`, `styles.css`, `app.js`, `sw.js`, `manifest.webmanifest`, icon.

## Chạy và kiểm thử trên máy
```bash
python3 -m http.server 8765          # mở http://localhost:8765
npm i -D playwright && npx playwright install chromium
mkdir -p tests/out && node tests/e2e.js && node tests/e2e2.js && node tests/e2e3.js
```
Test chạy kịch bản trên giao diện thật (tạo bàn, bấm nhanh, ăn cây, chốt điểm, giới hạn, xuất CSV...). Nếu đã có Chrome, sửa `executablePath` trong test hoặc bỏ tham số đó.
