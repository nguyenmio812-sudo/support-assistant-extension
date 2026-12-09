# Support Assistant Extension — MVP scaffold

## Tách riêng Follow up khách và Crisp Issue (0.17.0)

- **Crisp Issue**: theo dõi lỗi, link Crisp/Jira, trạng thái Jira, ưu tiên và checkbox Đã báo khách. Danh sách chia Ưu tiên / Đang xử lý / Đã báo khách.
- **Follow up khách**: hỏi thăm khách, link Crisp, tên/tiêu đề, note, lịch nhắc và hoàn tất. Có form và danh sách riêng; không có Jira, sync status hoặc checkbox Đã báo khách.
- Cùng một link Crisp có thể được thêm vào cả hai tab thành hai record độc lập. Sửa note, hoàn tất, đổi link hoặc xóa trong một tab không tác động record ở tab còn lại.
- Dữ liệu cũ được migrate một lần: issue hiện có giữ trong Crisp Issue; record đã đặt lịch không có Jira chuyển sang Follow up khách. Nếu issue có Jira và đã đặt lịch, giữ issue và tạo record hỏi thăm riêng để bảo toàn lịch/note.
- Chỉ cần **Reload** extension và mở lại side panel. Không gỡ/cài lại.

## Follow up 0.16.0 và cập nhật bằng Reload

Extension đã cài dạng Load unpacked: vào `chrome://extensions` hoặc `edge://extensions`, tìm **Support Assistant (Internal)** và bấm **Reload**. Mở lại side panel. Không gỡ extension, không cần Load unpacked lại; issue, note và cấu hình cũ được giữ trong browser profile hiện tại.

- Tab **Follow up khách**: thêm tab Crisp hiện tại hoặc dán link thủ công. Có ô **Note cho link follow** và ngày/giờ nhắc tùy chọn; không cần Jira hoặc AI.
- Card có nút **Note / Lịch nhắc**, preset **Sau 1 giờ / Mai 09:00**, **Chỉ lưu note**, **Hoãn 1 giờ**, **Hoàn tất follow up** và **Hủy lịch**.
- Bấm **Bật nhắc desktop** để cấp quyền thông báo tùy chọn. Nếu không bật, lịch và badge quá hạn vẫn hoạt động. Nội dung notification không chứa note hoặc tên khách.
- Nhắc chạy ở background khi side panel đóng. Khi browser đã thoát hoặc máy ngủ, sẽ kiểm tra và nhắc bù lúc hoạt động lại; thông báo có thể trễ do browser/OS.
- Giờ nhập dùng timezone browser và được ghi rõ cạnh form. Lịch lưu dưới dạng UTC timestamp, giữ nguyên thời điểm qua Reload/restart.
- Hoàn tất follow up độc lập checkbox **Đã báo khách**. Mở link không tự hoàn tất. Đổi/xóa link Crisp hủy lịch cũ để tránh mở sai hội thoại; có thể đặt lại lịch cho link mới.
- Lưu trữ có migration một lần và mutation tập trung ở worker; sync Jira không ghi lại snapshot cũ. Link Crisp trùng dùng lại item hiện có.

Kiểm tra giao diện bằng dữ liệu giả: `node scripts/preview-follow-up.cjs`, mở `http://127.0.0.1:4173`. Harness không đọc dữ liệu hay credential từ extension thật. Thông báo trong harness là mock; cần thử thông báo desktop trên extension sau Reload.

## Giao diện 0.15.0

- Side panel responsive, không còn cố định chiều rộng 380px.
- Hai khu vực Tóm tắt và Issue Tracking có phân cấp thao tác rõ ràng hơn.
- Issue card tách title, Jira status, liên kết, priority, trạng thái báo khách và lỗi đồng bộ.
- Settings tách riêng Security, AI provider và Jira, có nút hiện/ẩn credential cục bộ.
- Toàn bộ storage keys, issue fields và API/message contracts được giữ nguyên; không cần migrate dữ liệu.

## Cài vào Chrome/Edge để chạy thử
1. Mở `chrome://extensions` (hoặc `edge://extensions`)
2. Bật "Developer mode"
3. Chọn "Load unpacked" → trỏ vào thư mục `support-assistant-extension`
4. Ghim extension lên toolbar, click icon → mở Side Panel

## Trước khi dùng
1. Vào **Cài đặt** (nút góc trên side panel) → chọn provider và nhập:
   - **OpenAI**: OpenAI API key, mặc định `gpt-6.1-terra`; hoặc
   - **Claude**: Anthropic API key, mặc định `claude-sonnet-5-5`.
   - Gói ChatGPT/Claude không bao gồm API usage; mỗi provider cần API billing riêng.
   - Jira base URL / email / API token / project key (nếu muốn test tạo issue)
2. Mở hội thoại trên trang HTTPS thuộc Crisp → mở side panel → bấm **Tóm tắt cuộc trò chuyện**

## Cách hoạt động (quan trọng)
- **Không có gì tự động chạy khi mở trang hay mở side panel.** `content.js` KHÔNG được khai báo tự inject (không có `content_scripts` trong `manifest.json`).
- Chỉ khi agent bấm nút **"Tóm tắt cuộc trò chuyện"**, `sidepanel.js` mới:
  1. Inject `content.js` vào đúng tab đang active tại thời điểm bấm (`chrome.scripting.executeScript`).
  2. Gọi hàm trích xuất text từ trang đó.
  3. Che email/số điện thoại/token theo best-effort rồi gửi text sang `background.js` → gọi provider đã chọn để tóm tắt/chấm priority/gắn tag.
- Extension chỉ xin quyền truy cập HTTPS thuộc `crisp.chat` ở lần đầu agent chủ động bấm nút **Tóm tắt**. Jira tenant được xin quyền tùy chọn lúc lưu cấu hình; OpenAI và Claude API là hai host cố định phục vụ provider tương ứng.
  - *Lý do không dùng riêng `activeTab`*: quyền `activeTab` chỉ cấp cho đúng tab đang active **tại thời điểm bạn mở side panel** (click icon extension) — nếu sau đó bạn chuyển tab rồi mới bấm Tóm tắt, tab mới sẽ KHÔNG có quyền và bị lỗi `Cannot access contents of the page`. Vì side panel của bạn cần hoạt động trên tab bất kỳ đang xem, phải xin host permission rộng thay vì phụ thuộc gesture của `activeTab`.

### Trích xuất nội dung (content.js) — tránh đọc lẫn nhiều hội thoại
Bản trước bị lỗi đọc lẫn nội dung từ sidebar danh sách hội thoại khác (do fallback đọc toàn bộ `document.body`). Bản này trích xuất theo thứ tự ưu tiên:
1. **Theo vị trí hình học (geometry)** — chỉ lấy text nằm trong dải cột giữa màn hình (mặc định 22%–68% chiều rộng viewport), tự động loại bỏ sidebar trái (danh sách hội thoại) và panel phải (thông tin khách). Cách này không phụ thuộc class CSS nên hoạt động được trên nhiều tool (Crisp/Intercom/Zendesk...) có layout 3 cột tương tự.
2. Nếu (1) không đọc đủ text → thử theo selector đặc thù từng nền tảng (best-effort).
3. Nếu vẫn không nhận diện được nội dung → từ chối gửi; không đọc toàn trang.

Chỉnh `FALLBACK_LEFT_RATIO` / `FALLBACK_RIGHT_RATIO` trong `content.js` nếu layout thực tế khác tỉ lệ mặc định.

### Giới hạn lịch sử theo "resolved"
Nếu 1 thread có nhiều chu kỳ resolved/reopen dồn vào cùng 1 trang, `content.js` chỉ giữ lại tối đa `MAX_RESOLVED_CYCLES` (mặc định = **2**) chu kỳ resolved gần nhất + đoạn đang mở, tránh tóm tắt bị loãng bởi lịch sử quá cũ. Đây là heuristic dựa trên việc tìm dòng ngắn chứa từ "resolved" — nếu Crisp hiển thị mốc resolved bằng text khác, cần chỉnh lại regex trong hàm `trimResolvedHistory()`.

### Tự động cuộn để load hết lịch sử (virtualized list) — dừng sớm đúng theo giới hạn resolved
Nhiều tool support (khả năng cao là Crisp) chỉ render tin nhắn đang HIỂN THỊ trong khung nhìn vào DOM — tin nhắn cũ hơn (đã cuộn qua) không tồn tại trong DOM cho tới khi cuộn tới đó ("virtualized list"). Bản này tự động: tìm khung có thể cuộn chứa danh sách tin nhắn trong đúng cột chat → cuộn lên đầu nhiều lần (chờ tool load thêm mỗi lần) → **dừng ngay khi đã thấy đủ `MAX_RESOLVED_CYCLES` (mặc định = 2) mốc "resolved" trong DOM**, không cuộn/tải xa hơn nữa — vừa đúng yêu cầu giới hạn, vừa nhanh hơn nhiều so với việc tải hết lịch sử rồi mới cắt bớt. Nếu hội thoại chưa có đủ 2 mốc resolved thì dừng khi chạm đầu hội thoại thật (không còn nội dung mới để load) hoặc chạm giới hạn số lần cuộn tối đa. Sau đó cuộn lại về vị trí ban đầu để không làm xáo trộn màn hình agent đang xem. Vì bước này cần chờ tải, quá trình đọc có thể mất vài giây — nút sẽ hiển thị "Đang tải lịch sử & đọc nội dung tab...". Dòng debug info phía trên kết quả sẽ ghi rõ lý do dừng cuộn (VD: "đủ 2 mốc resolved" / "hết lịch sử" / "chạm giới hạn cuộn").
### Đọc được cả nội dung nằm trong iframe
Nếu khung chat của tool support (Crisp/Intercom/Zendesk...) nằm trong 1 `<iframe>` riêng thay vì thẳng trong trang chính, bản trước sẽ bỏ lỡ toàn bộ nội dung đó (chỉ đọc được vài ký tự/emoji lẻ nằm ngoài iframe). Bản này inject `content.js` vào **tất cả frame của tab** (`allFrames: true`), rồi tự chọn ra frame có nội dung dài/đầy đủ nhất để tóm tắt.

### Xác định cột chat theo ô nhập tin nhắn (thay vì tỉ lệ % cố định)
Ở frame chính (top frame), thay vì đoán cột chat nằm ở 22%–68% chiều rộng màn hình (dễ sai khi sidebar co giãn), `content.js` giờ tìm ô nhập tin nhắn (input/textarea có placeholder chứa "message"/"chat"/"tin nhắn") để lấy toạ độ thật của cột chat — chính xác hơn nhiều và tự thích ứng theo kích thước cửa sổ.

### Hiển thị nguồn đã đọc để xác minh khi test
Sau khi bấm Tóm tắt, side panel hiển thị 1 dòng nhỏ phía trên kết quả: tiêu đề trang, có đọc từ iframe hay không, số dòng đọc được, và phương pháp trích xuất đã dùng — giúp bạn xác nhận đúng conversation đã được đọc (VD: đúng "Sabine Schmid" chứ không phải hội thoại khác) trước khi tin tưởng bản tóm tắt.

### Đa ngôn ngữ
Nội dung hội thoại gốc có thể ở nhiều ngôn ngữ. OpenAI hoặc Claude đọc nội dung và tóm tắt theo ngôn ngữ bạn chọn ở dropdown "Tóm tắt". Kết quả AI luôn phải được agent kiểm tra lại.

### Gợi ý trả lời khách — review/edit trước khi copy
Trước đây bấm "Gợi ý trả lời khách" sẽ tự copy thẳng vào clipboard. Giờ nội dung gợi ý hiện ra trong 1 khung textarea ngay trong panel để agent **xem lại và chỉnh sửa nếu cần**, sau đó mới bấm nút "📋 Copy nội dung" để copy (copy đúng bản đã chỉnh sửa, không phải bản gốc AI sinh ra).

### Đã bỏ tính năng "Tạo issue Jira từ tóm tắt"
Theo yêu cầu, nút này đã được gỡ khỏi tab Tóm tắt. Muốn gắn issue Jira cho 1 conversation, dùng tab **Issue Tracking** → "+ Thêm thủ công" hoặc "+ Link Jira" trên issue đã có. (Handler `createJiraIssue` trong `background.js` vẫn còn giữ lại — có thể tái sử dụng sau này nếu cần bật lại tính năng tạo issue tự động.)

### Thêm issue thủ công — tự động lấy tiêu đề, không cần gõ tay
Form "+ Thêm thủ công" giờ chỉ cần Link Crisp và/hoặc Link Jira, không còn ô Tiêu đề. Khi lưu, `sidepanel.js` tự xác định tiêu đề theo thứ tự ưu tiên:
1. Nếu có Link Jira → gọi Jira REST API (`GET_JIRA_TITLE` trong `background.js`, dùng chung nền tảng Jira integration đã có sẵn, không thêm backend mới) lấy `fields.summary` của issue làm tiêu đề.
2. Nếu không có Link Jira nhưng có Link Crisp → tìm tab đang mở khớp đúng URL đó (`chrome.tabs.query({url})`) và lấy `tab.title` làm tiêu đề.
3. Nếu cả 2 đều không lấy được (VD: chưa cấu hình Jira, hoặc tab Crisp không còn mở) → fallback `"(chưa có tiêu đề — sửa thủ công)"`, agent vẫn có thể sửa lại tiêu đề sau trong danh sách issue.

### Hiển thị lỗi đồng bộ Jira thay vì âm thầm bỏ qua
Bản trước khi gọi Jira API thất bại (sai cấu hình, sai định dạng link, lỗi auth...) sẽ âm thầm giữ nguyên giá trị cũ mà không báo gì — khiến agent không biết vì sao title/status không tự cập nhật dù đã có link Jira. Bản này:
- Lưu lỗi vào `issue.jiraSyncError` và hiển thị ngay trên card issue (dòng đỏ nhỏ) mỗi khi đồng bộ status thất bại.
- Thêm nút **🔄** cạnh badge status trên mỗi issue có link Jira — agent bấm để chủ động đồng bộ lại status, và nếu tiêu đề vẫn đang là placeholder thì thử lấy lại tiêu đề luôn.
- Thêm nút **✏️ Sửa tiêu đề** để agent tự đặt/sửa tiêu đề bất cứ lúc nào, không phụ thuộc việc tự động lấy có thành công hay không.

Nếu vẫn thấy dòng lỗi đỏ sau khi bấm 🔄, đọc đúng nội dung lỗi đó — thường là do chưa điền đủ Jira Base URL / Email / API Token ở trang **Cài đặt**, hoặc link Jira sai định dạng (phải đúng dạng `.../browse/PROJ-123`).

### Lưu bền vững Issue Tracking (không mất khi tắt trình duyệt)
Bản trước dùng `chrome.storage.sync` để lưu danh sách issue và credential. Bản này chuyển sang `chrome.storage.local`: dữ liệu vẫn bền vững qua các lần restart nhưng không đồng bộ qua Google account. Migration tự chuyển Jira config/issue cũ sang local và xoá credential legacy khỏi Chrome Sync. `storage.local` vẫn không phải secret vault.
### Tự phát hiện & sửa khi 2 link bị nhập ngược ô
Vì 2 ô "Link Crisp" và "Link Jira" ở form thêm thủ công trông giống nhau, rất dễ dán nhầm ngược (VD: dán link `atlassian.net/browse/...` vào ô Crisp, dán link `crisp.chat` vào ô Jira) — dẫn tới lỗi khó hiểu "Link Jira không hợp lệ" dù link đó thực ra hợp lệ, chỉ là nằm sai ô. Bản này tự nhận diện theo domain (`atlassian.net/browse/` = Jira, `crisp.chat` = Crisp) và tự hoán đổi lại trước khi lưu, kèm thông báo cho agent biết đã tự sửa. Nút 🔄 trên issue cũng tự kiểm tra và sửa lại nếu issue đã lỡ được lưu bị ngược từ trước (không cần xoá tạo lại).

### Sửa lỗi status Jira không cập nhật đúng (VD: "Passed" vẫn hiện "To Do")
Nguyên nhân: bản trước đoán trạng thái Done bằng cách so khớp TÊN status (chỉ nhận "done"/"closed"/"resolved"), nên các workflow tuỳ biến như "Passed", "QA Verified", "Released"... không được nhận diện. Bản này chuyển sang dùng `statusCategory.key` do Jira trả về (`new` / `indeterminate` / `done`) — đây là phân loại chuẩn, ổn định của Jira bất kể team đặt tên status gì, nên sẽ luôn xác định đúng issue đã Done hay chưa. Badge trạng thái cũng hiển thị đúng TÊN THẬT của status trên Jira (VD: "Passed") thay vì chỉ 3 nhãn cố định.

### Checkbox "Đã báo khách" — agent chủ động tick bất kỳ lúc nào
Trước đây nút "Đã báo" chỉ xuất hiện trong banner nhắc khi Jira đã Done. Giờ mỗi issue có sẵn 1 checkbox "Đã báo khách" hiển thị thường trực — agent tick/bỏ tick chủ động bất cứ lúc nào. Banner nhắc "đã báo khách chưa?" **chỉ xuất hiện khi status = Done** — các status khác (To Do/In Progress) chỉ cập nhật badge, không hỏi nhắc gì thêm (đúng hành vi mong muốn).

### Sửa lỗi đếm nhầm "resolved" từ badge "Unresolved"
Regex `/resolved/i` trước đó khớp luôn cả chữ **"Unresolved"** (badge trạng thái hiển thị cố định trên đầu mọi conversation, không cần cuộn tới) — khiến hệ thống tưởng đã đủ 2 mốc resolved ngay từ vòng lặp cuộn đầu tiên, dừng cuộn quá sớm trước khi kịp load lịch sử thật, dẫn tới tóm tắt sai/thiếu nội dung. Đã sửa cả 2 chỗ dùng regex (đếm nhanh khi cuộn + trim lịch sử cuối cùng) để loại trừ "Unresolved".

### Thêm chiến lược dò cột chat qua toolbar nhãn (khi placeholder không phải thuộc tính DOM thật)
Nếu ô soạn tin là rich-text editor (contenteditable) hiển thị placeholder bằng CSS thay vì thuộc tính `placeholder` thật, chiến lược dò theo input sẽ không tìm thấy (rơi về `column-by-ratio`, kém chính xác hơn). Bản này thêm chiến lược dự phòng: tìm toolbar phía trên ô soạn tin dựa theo các nhãn TEXT thật trong DOM ("Reply", "Edit", "Note", "Shortcuts", "Knowledge Base" — đúng như toolbar của Crisp), dùng vị trí toolbar đó làm mốc cột chat khi không tìm được qua placeholder.

## ⚠️ Việc CẦN làm trước khi dùng thật với team (production)
- Selector trong `content.js` là best-effort. Bản 0.14.0 không còn fallback đọc toàn bộ body; nếu không nhận diện chắc chắn vùng hội thoại, extension sẽ từ chối gửi. Crisp API/OAuth vẫn là hướng bền vững hơn.
- `background.js` gọi thẳng OpenAI hoặc Claude API bằng key lưu trong browser profile. Đây **không an toàn cho production**; chỉ chấp nhận cho thử nghiệm nội bộ có hạn mức thấp. Production bắt buộc dùng backend proxy có auth.
- Claude direct-browser request cần header cảnh báo của Anthropic và có thể bị chặn nếu organization bật ZDR hoặc chính sách không cho phép CORS. Trường hợp đó phải dùng backend proxy.
- Đừng dùng chung OpenAI/Claude/Jira key cá nhân cho cả team. `chrome.storage.local` không chia sẻ issue giữa agent và không bảo vệ credential khỏi profile/extension bị xâm phạm.
- PII redaction chỉ là best-effort, không thay thế quy trình privacy, vendor approval và data retention của công ty. Xem `PRIVACY.md` và `SECURITY.md`.
- Slack integration (đọc/ghi status) chưa code trong bản này — cần Slack app + OAuth scope `channels:history`, thêm handler tương tự `getJiraStatus` trong `background.js`.

## Cấu trúc file
```
manifest.json      - khai báo permissions, side panel, content script
sidepanel.html/js   - UI chính (tab Tóm tắt + tab Issue Tracking)
content.js          - trích xuất tin nhắn từ DOM Crisp
background.js       - điều phối AI provider + Jira API (service worker)
ai-provider.js      - OpenAI Responses API + Claude Messages API
common.js           - validation URL, AI schema và PII redaction dùng chung
options.html/js      - trang cấu hình API key
PROPOSAL.md          - đề xuất sản phẩm & roadmap đầy đủ
```
