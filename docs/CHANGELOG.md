# Nhật Kí Phát Triển (Development Changelog) — Cầu Mây 3D

Tài liệu này ghi lại lịch sử các thay đổi về tính năng, góc nhìn camera, sửa lỗi và cải tiến trong dự án **Cầu Mây 3D**.

---

## 2026-12-14 — Góc Nhìn Hành Động kiểu _Just Volleyball_ (`CAM: ACTION`) & Ổn Định Lò Xo Ở FPS Thấp

### 1. Giữ nguyên góc nhìn trên cao (`CAM: HIGH`)

- Giữ nguyên toàn bộ nhánh camera broadcast trên cao (`mode === 'tps'`) và camera màn hình chờ (`attractMode`) trong `apps/client/src/render/cameraController.ts` để đảm bảo khả năng quan sát toàn sân không thay đổi.

### 2. Phát triển lại góc nhìn thứ 1 thành `CAM: ACTION` (phong cách _Just Volleyball_)

- **Tái thiết kế `computeFpsCameraPose` & `BroadcastCameraController`**:
  - Đặt camera bám sát phía sau lưng nhân vật (`backDist = 3.75m × zoom`, `baseHeight = 2.48m` cân đối theo chiều cao mô hình chibi `1.38m`), hướng nhìn thẳng qua mép lưới (`1.52m`) sang toàn bộ sân đối phương.
  - Giữ đường chân trời luôn phẳng (`rollRad = 0`) nhằm bảo toàn cảm giác chiều sâu sân và độ chính xác khi rê chuột ngắm.
  - Sử dụng góc nhìn mặc định `72°` FOV kèm Dynamic FOV thích ứng theo tỷ lệ khung hình, tốc độ cầu và pha bật nhảy/đập cầu, đồng thời xoay bám ngang mượt theo vị trí cầu pha trộn với tâm sân/hướng ngắm.
- **Hỗ trợ zoom bằng con lăn chuột (`0.72×` – `1.45×`)**:
  - Bổ sung lắng nghe sự kiện `wheel` trong `apps/client/src/input/keyboardMouseInput.ts` và phương thức `adjustFollowZoom()` trong `BroadcastCameraController`.
  - Cho phép thu gọn lại cận cảnh sau vai (`0.72×`, tương tự chế độ `action`) hoặc kéo lùi rộng hơn (`1.45×`, tương tự chế độ `dynamic`) tùy theo sở thích quan sát.
- **Hiển thị nhân vật thật & tinh gọn HUD (`main.ts`, `index.html`, `style.css`)**:
  - Luôn hiển thị đầy đủ mô hình nhân vật 3D của người chơi và vòng tròn định vị dưới chân (`localPlayerMarker`) trong cả hai chế độ camera (ẩn mũi tên lơ lửng trên đầu khi ở `CAM: ACTION` để tránh che khuất tầm nhìn phía trước).
  - Chiếu thanh nạp lực (Power Bar) lên ngay phía trên đầu nhân vật 3D ở cả hai góc nhìn.
  - Gỡ bỏ bàn chân giả góc nhìn thứ 1 (`apps/client/src/render/firstPersonFoot.ts`) và tâm ngắm cố định giữa màn hình (`#fps-crosshair`).
  - Cập nhật nhãn nút chuyển đổi góc nhìn trên HUD thành **`CAM: HIGH`** ↔ **`CAM: ACTION`** (phím tắt `V`) cùng thanh gợi ý phím tắt ở cạnh dưới.

### 3. Sửa lỗi (Bugfix) — Ổn định co giãn (`springStep`) ở FPS thấp

- **Nguyên nhân**: Trong quá trình kiểm tra trực quan ở môi trường phần mềm SwiftShader FPS thấp (`dt ≈ 0.1s`), hàm `springStep()` ở `apps/client/src/render/character/easing.ts` chạy 1 bước Euler đơn với `stiffness = 220..280`, dẫn đến phân kỳ lũy thừa làm hệ số co giãn `squashSy` dao động mạnh khiến nhân vật/quả cầu bị dẹt hoặc biến mất luân phiên theo khung hình.
- **Cách khắc phục**: Chia nhỏ bước tích phân con tối đa `maxSubDt = 1/60s` trong `springStep()` và giới hạn tỷ lệ an toàn `[0.45, 1.65]` trong `applyVolumeSquash()`.

### 4. Kiểm thử & Tệp thay đổi

- **Kiểm thử**:
  - Cập nhật bộ unit test cho `computeFpsCameraPose` và `BroadcastCameraController` tại `apps/client/tests/cameraController.test.ts` (kiểm tra bố cục toàn thân qua lưới, đối xứng 2 đội, nhảy/cứu cầu, phạm vi zoom `0.72×–1.45×`, và giữ nguyên kiểm thử góc nhìn trên cao cho màn hình điện thoại ngang).
  - Bổ sung unit test hồi quy độ ổn định lò xo ở `dt = 0.1s` tại `apps/client/tests/easing.test.ts`.
  - Xác nhận đạt toàn bộ `npm run format:check`, `npm run typecheck`, `npm run lint`, `npm run test` (`72/72`), `npm run build` và kiểm tra trực quan trên trình duyệt (`0` lỗi console/page).
- **Danh sách tệp thay đổi**:
  - Thêm mới: `docs/CHANGELOG.md`
  - Chỉnh sửa: `apps/client/src/render/cameraController.ts`, `apps/client/src/input/keyboardMouseInput.ts`, `apps/client/src/main.ts`, `apps/client/src/render/character/easing.ts`, `apps/client/index.html`, `apps/client/src/style.css`, `apps/client/tests/cameraController.test.ts`, `apps/client/tests/easing.test.ts`, `README.md`
  - Xóa bỏ: `apps/client/src/render/firstPersonFoot.ts`

---

## Lịch Sử Các Mốc Trước Đó (2026-12-13)

- **`63d0967`** — `fix: reframe broadcast camera to show full player/court on wide mobile and enlarge touch controls`: Điều chỉnh khung hình camera broadcast để hiển thị đầy đủ 2 đường biên cuối sân trên điện thoại màn hình rộng và phóng to cụm nút cảm ứng.
- **`7150b5a`** — `feat: mobile landscape camera zoom, curved MOBA buttons, auto-fullscreen, and PWA install prompt`: Bổ sung giao diện nút cong kiểu MOBA cho mobile xoay ngang, tự động toàn màn hình và lời nhắc cài đặt PWA.
- **`027a749`** — `feat: add local player ground ring/pointer and strict 3v3 positional bot coordination`: Thêm vòng tròn định vị dưới chân người chơi, mũi tên chỉ hướng và điều phối vị trí bot 3v3 theo vai trò.
- **`2177720`** — `feat: Cau May 3D full-stack game with landing page, FPS/TPS, Bot AI, PWA, and authoritative multiplayer`: Khởi tạo phiên bản full-stack đầy đủ gồm trang chủ, mô phỏng vật lý cầu mây 60 Hz, Bot AI 4 cấp độ, PWA offline và máy chủ multiplayer WebSocket + Docker.
