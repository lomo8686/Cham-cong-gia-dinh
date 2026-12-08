# Chấm công gia đình

Web chấm công việc nhà cho gia đình **cố định 6 người**, cài được trên điện thoại
iOS và Android (PWA), đồng bộ trực tiếp lên **một file Google Sheets chung**.
Thuần HTML/CSS/JS — không framework, không build step — để đọc, sửa và
giải thích được từng dòng khi vấn đáp.

## 1. Gia đình & việc nhà

| Thành viên | Mặc định | Việc nhà | Màu | Điểm |
| --- | --- | --- | --- | --- |
| 6 người, cố định | Thành viên 1–6 | Phơi quần áo | Xanh dương `#2563eb` | 10 |
| Không thêm, không xóa | Đổi tên/màu ở tab Cài đặt | Đổ rác | Cam `#ea580c` | 10 |
| | | Quét nhà | Tím `#7c3aed` | 10 |
| | | Rửa bát | Xanh ngọc `#0d9488` | 10 |

**Đổi tên thật của 6 người** — cách 1 (khuyên dùng): mở app, vào tab
**Cài đặt**, sửa tên từng người, app tự lưu ở máy và đồng bộ lên Sheets.
Cách 2: sửa `name` trong `DEFAULT_MEMBERS` ở đầu file `app.js`, rồi push lại.

## 2. Cách hoạt động

- **Hôm nay:** chọn "Bạn là ai", bấm **Đã làm xong** để chấm công kèm giờ,
  có nút **Hoàn tác**. Mỗi việc chỉ chấm 1 lần/ngày, chỉ đúng người được
  phân công hôm đó mới bấm được.
- **Lịch tuần:** việc xoay đều theo chu kỳ 6 ngày, mốc thứ Hai 2026-12-07.
  Công thức: ngày `d`, việc thứ `c` giao cho thành viên `(d + c) % 6`.
  Sau 6 ngày mỗi việc đã đi qua đủ 6 người, mỗi ngày có 2 người nghỉ.
  Chạm vào tên người được phân công để đổi người cho ngày đó (lưu ở
  `overrides`, không phá chu kỳ chung).
- **Bảng điểm:** xếp hạng theo tuần / tháng / tất cả + lịch sử chấm công.
- **Cài đặt:** đổi tên/màu thành viên, đổi tên/điểm/màu việc nhà, liên kết
  Google Sheets. **Không có nút xuất Excel/CSV** — dữ liệu chảy thẳng lên
  Sheets theo mục 3.
- **Dữ liệu:** lưu ở máy bằng `localStorage`, key `chamcong.giadinh.v1`.
  Mất mạng vẫn chấm công bình thường, app đánh dấu `pendingSync` và tự
  gửi lại khi có mạng.

## 3. Liên kết Google Sheets (làm 1 lần, khoảng 10 phút)

File Sheets chung sẽ có 4 tab do Apps Script tự tạo: `ChamCong`,
`TongKet`, `ThanhVien`, `LichLam`. Tab `ChamCong` **chỉ thêm dòng mới**,
không bao giờ ghi đè dòng cũ (nhận biết trùng bằng cột ID).

1. Tạo file Google Sheets mới (ví dụ tên "Chấm công gia đình"), chia sẻ
   cho 6 người trong nhà (quyền Xem là đủ, vì web ghi qua Apps Script).
2. Trong file Sheets: **Extensions → Apps Script**. Xóa code mẫu, dán toàn
   bộ nội dung file `Code.gs` trong repo này, bấm Save.
3. **Deploy → New deployment → Web app:**
   - Execute as: **Me**
   - Who has access: **Anyone** (ai có link cũng gửi được — chỉ dùng trong nhà,
     đừng đăng link công khai)
   - Bấm **Deploy**, copy URL dạng `https://script.google.com/macros/s/…/exec`.
4. Mở web chấm công → tab **Cài đặt** → dán URL vào ô
   "URL Apps Script Web App" → **Lưu liên kết** → **Đồng bộ ngay**.
   Trạng thái lần đồng bộ gần nhất hiện ngay dưới nút. Mỗi lần chấm công
   xong app tự gửi lên Sheets; khi ngoại tuyến sẽ gửi bù sau.
5. Kiểm tra: mở Sheets, tab `ChamCong` phải có dòng mới sau khi chấm công
   thử; tab `TongKet` có điểm từng người; tab `LichLam` có lịch 7 ngày.

> Lỗi hay gặp: dán nhầm URL trang chỉnh sửa Apps Script thay vì URL
> `/exec` sau khi Deploy; quên bấm **New deployment** sau khi sửa `Code.gs`
> (sửa code xong phải Deploy lại thì URL mới nhận code mới).

## 4. Đưa lên GitHub Pages

```bash
# Trong thư mục này
git init
git add .
git commit -m "Web chấm công gia đình: PWA 6 thành viên, đồng bộ Google Sheets"
git branch -M main
git remote add origin https://github.com/<tên-bạn>/<tên-repo>.git
git push -u origin main
```

Rồi trên GitHub: **Settings → Pages → Build and deployment → Source:
Deploy from a branch → Branch: main, thư mục `/ (root)` → Save.**
Chờ 1–2 phút, mở `https://<tên-bạn>.github.io/<tên-repo>/`.

> Không có token, mật khẩu hay link Sheets thật nào trong repo này.
> URL Apps Script chỉ nhập trong app ở máy từng người, không commit lên Git.

## 5. Cài app trên điện thoại

- **Android (Chrome):** mở link Pages → menu ⋮ → **Install app / Thêm vào
  màn hình chính**. Mở từ icon như app thật, dùng được offline.
- **iOS (Safari):** mở link bằng **Safari** (không dùng Chrome trên iOS) →
  nút Chia sẻ → **Add to Home Screen / Thêm vào Màn hình chính**.

## 6. Cấu trúc file

| File | Để làm gì |
| --- | --- |
| `index.html` | Khung app: 4 tab Hôm nay / Lịch tuần / Bảng điểm / Cài đặt |
| `style.css` | Giao diện mobile-first, sáng/tối theo hệ thống, màu việc ở `:root` |
| `app.js` | Toàn bộ logic: Store, xoay việc, chấm công, điểm, đồng bộ Sheets |
| `manifest.json` | Khai báo PWA (tên, màu, icon) để cài đặt |
| `sw.js` | Service Worker: cache app shell để mở offline |
| `Code.gs` | Google Apps Script: nhận JSON từ web, ghi vào 4 tab Sheets |
| `icons/` | Icon PWA 192/512px + SVG |
| `.nojekyll` | Để GitHub Pages phục vụ đúng file, không qua Jekyll |

## 7. Chạy thử ở máy

```bash
# Kiểm tra cú pháp JS
node --check app.js
# Chạy thử ở máy (không cần server, nhưng nên dùng server tĩnh để SW chạy)
python3 -m http.server 8000
# Mở http://localhost:8000
```
