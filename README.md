# LGIT-V4 Daily Report Web App

Web app tĩnh chạy trực tiếp trên **GitHub Pages**, tự động tổng hợp quân số & nội dung công việc hàng ngày của từng nhà thầu từ nhóm Zalo `LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)`.

## Tính năng chính
- **Tự động tách tin nhắn Zalo** (tiếng Việt, Hàn, Anh): nhận diện ngày, nhà thầu, `Total`, `Korean`, `Manager`, `Safety`, `Worker`, `Signal`, khu vực/trục (`1F/2F/RF/WWT/X-Y`), đầu việc.
- **Dashboard trực quan**: KPI tổng hợp, biểu đồ nhân lực theo nhà thầu, xu hướng theo ngày, xem dạng thẻ hoặc bảng, lọc theo ngày/nhà thầu/từ khóa.
- **Xuất nhanh**: Copy tóm tắt gửi lại Zalo & xuất CSV (UTF-8 BOM mở trực tiếp bằng Excel).
- **3 cách cập nhật tự động lên Git**:
  1. **Trực tiếp trên Web App**: dán tin nhắn ở tab *Nhập báo cáo Zalo* -> bấm *Lưu & Push lên GitHub*.
  2. **GitHub Actions (tự động)**: upload file `inbox/YYYY-MM-DD.txt` hoặc chạy workflow *Auto Update Daily Reports* (dán text trực tiếp trên điện thoại/PC).
  3. **Script Python cục bộ**:
     ```bash
     python scripts/update_report.py --file inbox/2026-12-30.txt --push
     ```

## Đưa lên GitHub Pages (1 lần duy nhất)
1. Tạo repo mới trên GitHub (ví dụ `lgitv4-daily-report`).
2. Push thư mục này lên nhánh `main`:
   ```bash
   git init
   git add .
   git commit -m "feat: initial LGIT-V4 daily report web app"
   git branch -M main
   git remote add origin https://github.com/<USER>/<REPO>.git
   git push -u origin main
   ```
3. Vào **Settings -> Pages -> Source**: chọn **GitHub Actions**.
4. (Tùy chọn) Để bấm *Lưu & Push lên GitHub* ngay trên web: tạo **Fine-grained Personal Access Token** (quyền `Contents: Read & Write` cho repo này) và nhập ở tab *Đồng bộ Git & Tự động*. Token chỉ lưu cục bộ trong `localStorage` của trình duyệt.

## Tự động soi nhóm Zalo (`LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)`)
Zalo không mở API miễn phí để đọc nhóm cá nhân, nên dùng Playwright + session Zalo Web lưu cục bộ trong `.zalo-profile/` (đã gitignore, không bao giờ push cookie lên Git):

```powershell
# 1) Cài Playwright 1 lần
pip install playwright
playwright install chromium

# 2) Quét mã QR Zalo Web 1 lần để lưu phiên đăng nhập
python scripts/zalo_watcher.py --login

# 3) Chạy thử 1 lần (đọc nhóm -> parse -> cập nhật JSON/CSV -> push Git)
python scripts/zalo_watcher.py --once --push

# 4) Đăng ký Windows Task Scheduler tự chạy mỗi sáng (08:00, 08:30, 09:00, 10:00)
.\scripts\setup_zalo_task.ps1
```

Hoặc để chạy liên tục mỗi 5 phút khi máy đang bật:
```powershell
python scripts/zalo_watcher.py --watch --interval 300 --headless --push
```

## Lưu ý Zalo
Nếu phiên đăng nhập Zalo Web hết hạn, chỉ cần chạy lại `python scripts/zalo_watcher.py --login` để quét QR mới. File text thô mỗi lần quét được lưu tại `inbox/YYYY-MM-DD_zalo_raw.txt` để đối chiếu.
