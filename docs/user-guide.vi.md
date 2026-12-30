# Hướng dẫn sử dụng roast-coffee

Tiếng Việt · [English](user-guide.en.md)

roast-coffee ghi lại các mẻ rang. Bạn mở nó như một trang web trên máy tính bảng, điện thoại hoặc máy tính; còn việc ghi chạy trên một
máy Raspberry Pi nối với máy rang. Trang cho thấy đường nhiệt độ, và bạn bấm nút để đánh dấu từng bước của mẻ.

**Điều quan trọng nhất:** mẻ được ghi trên máy Pi, không phải trên điện thoại hay máy tính của bạn. Mất mạng, màn hình tắt hay đóng
trình duyệt **không làm dừng mẻ** (mục 11).

## 1. Mở màn hình

Thiết bị của bạn phải cùng mạng Wi-Fi (hoặc mạng dây) với máy Pi. Trong trình duyệt, mở:

```
http://raspberrypi.local:8080
```

Nếu thiết bị không tìm thấy `raspberrypi.local`, dùng địa chỉ IP của máy Pi (hỏi chủ xưởng).

Màn hình không hỏi tên khi mở. Tên người rang được chọn ở phần mẻ tiếp theo phía trên hàng nút (nút ghi tên, mục 2) hoặc ở thẻ `Cài đặt` (mục 9); tên được nhớ
trên thiết bị đó và được lưu cùng mỗi mẻ. Chưa chọn tên thì mẻ vẫn được ghi, dưới nguồn `web`. Nếu trang
ghi `Ứng dụng đã khoá` thì nhập mã PIN của ứng dụng trước (mục 9).

Trên cùng có ba thẻ: `Rang`, `Mẻ rang` và `Cài đặt`. Bên cạnh là ô chọn ngôn ngữ của điện thoại hoặc máy tính bảng này (`English`, `Tiếng Việt`) và ô chọn giao diện: `Sáng`, `Tối` hoặc `Ấm`. Trên điện thoại, ba thẻ, ô ngôn ngữ và ô giao diện nằm sau nút ☰ (`Menu`) ở góc trên. Chưa chọn thì màn hình dùng ngôn ngữ mặc định của xưởng (mục 8); đã chọn thì thiết bị đó giữ ngôn ngữ ấy.

## 2. Thẻ `Rang`

Thẻ `Rang` nằm gọn trong một màn hình. Trên điện thoại nhỏ, điện thoại xoay ngang, hoặc khi đang hiện cảnh báo, phần phía trên hàng nút đánh dấu có thể phải cuộn; hàng nút đánh dấu luôn hiện đủ ở dưới cùng. Máy tính bảng xoay ngang (và máy tính) thì số liệu và phần nhập nằm ở cột bên phải; xoay dọc hay
dùng điện thoại thì xếp từ trên xuống. Xoay máy giữa mẻ không mất gì, kể cả chữ đang gõ dở.

- **Dòng trên cùng:** chấm xanh là đang kết nối (chỉ khi có trục trặc mới hiện chữ, ví dụ `Đang kết nối lại…` hoặc `Máy rang không có tín hiệu`). Đang rang thì có chấm đỏ `Đang ghi`, rồi số mẻ, nguyên liệu, khối lượng và tên người rang (ví dụ `#05 · Cầu Đất · 15,0 kg · Lan`), và nút `Mẻ này hỏng`. Không rang thì ghi `Sẵn sàng · mẻ tiếp theo`.
  Các nút `Tải mẻ mẫu`, `Mẻ trước` (và sau khi Xả: `Gửi email`, `Đặt mẻ mẫu`) cũng ở trên cùng; trên điện thoại chúng nằm trong ☰.
- **Các con số:** `BT`, `Thời gian` và `RoR BT` cỡ lớn, dưới đó là một dòng nhỏ `ET`, các kênh phụ mà máy rang báo (ví dụ `CT`) và `DTR` (tỉ lệ thời gian phát triển). Không có số đo thì hiện `—`, không bao giờ hiện 0.
- **Thanh giai đoạn:** thời gian và tỉ lệ của từng giai đoạn. Chưa rang thì chỗ này để trống. Sau khi Xả, chỗ này thành dải `Mẻ vừa xong` (mục 5).
- **Đường nhiệt độ:** BT (nhiệt độ hạt), ET (nhiệt độ không khí), RoR (tốc độ tăng, thang bên phải) và mẻ mẫu nếu có chọn; chú thích màu nằm ở mép trên biểu đồ. Trước khi bắt
  đầu mẻ, biểu đồ hiện vài phút gần nhất của máy rang để bạn thấy máy đang chạy. Thông báo hiện đè lên phần trên biểu đồ; chạm vào để tắt.
- **Phần phía trên hàng nút** đổi theo lúc rang:
  - Chưa rang (và sau khi Xả): **mẻ tiếp theo**, gồm ba nút `Robusta`, `Arabica`, `Liberica`, ô nguyên liệu, ô khối lượng (kg) và nút ghi tên người rang. Xem mục 3.
  - Đang rang: câu hỏi chờ hoặc khung sửa mốc (mục 3). Khi không có gì để hỏi hay sửa thì phần này không hiện, biểu đồ chiếm luôn chỗ đó.
- **Nút `Ghi chú`** (chỉ khi đang rang) nằm ở góc dưới bên phải biểu đồ.
- **Hàng nút đánh dấu** ở dưới cùng (mục 4): sáu nút luôn ở cùng chỗ (điện thoại xếp hai hàng, mỗi hàng ba nút), nút tô màu là bước thường làm tiếp theo.

Trong một mẻ, đường RoR, ô `RoR BT` và đường dự báo chỉ hiện sau TP, vì trước đó nhiệt độ còn đang hạ.

### Ngày rang

Chưa rang gì thì thẻ `Rang` mở ra trang bắt đầu ngày. Mỗi ngày chỉ nhập một lần, không phải nhập lại cho từng mẻ:

- **`Hôm nay rang gì?`** Chạm một loại trong `Đã rang gần đây`, hoặc `+ Loại mới` để gõ tên. Dùng − và + để chỉnh số kg mỗi mẻ và số mẻ; × bỏ loại đó khỏi danh sách.
- **`Bắt đầu ngày`:** từ lúc này, hạt vào máy là mẻ tự bắt đầu, kể cả mẻ đầu tiên; không phải bấm `Nạp`. Danh sách trống vẫn bắt đầu được, rồi sửa tên từng mẻ sau trong thẻ `Mẻ rang`.
- **`Bấm Nạp từng mẻ`:** bỏ qua trang này và làm như mục 3.

Khi đang rang, hàng **`Mẻ sau là gì?`** nằm phía trên hàng nút. Loại đang tô màu là mẻ kế tiếp; chạm loại khác để đổi. Mẻ đang ở trong trống không bị ảnh hưởng.

- **Có đơn đột xuất:** bấm `+ Thêm mẻ`, chọn loại, chỉnh số kg nếu cần, rồi `Rang mẻ sau` hoặc `Thêm vào cuối`.
- **Mẻ hỏng:** bấm `Mẻ này hỏng` hai lần. Loại đó trở lại danh sách, và mẻ kế tiếp vẫn tự bắt đầu khi hạt vào.
- **Hết danh sách:** mẻ sau ghi như mẻ trước.

Xong việc thì bấm `Kết thúc ngày` ở trên cùng hai lần. Nút này hiện khi không có mẻ nào đang rang, hoặc khi hạt của mẻ cuối đã ra; khi đó mẻ cuối được Xả đúng lúc hạt ra. Quên bấm thì ngày tự kết thúc sau 3 giờ không rang.

Sau đó trang **`Ngày rang`** hiện mọi mẻ trong ngày để xem lại một lần:

- Dòng trên cùng ghi số mẻ tốt, số kg và những gì còn thiếu (`Cần xem:`).
- Chạm vào `FC` hoặc `Hạt ra` của một mẻ để dời thời điểm trên biểu đồ của mẻ đó, rồi bấm `Lưu`. Không nghe được tiếng nổ thì để `Không rõ`: mẻ đó không tính vào nhiệt độ nổ trung bình. Mẻ đầu ngày cũng không tính, vì trống rang còn đang nóng dần.
- Gõ `Kg ra` cho từng mẻ. Chưa cân thì để trống và điền sau.
- `Lưu, chưa gửi` đóng trang; mọi chỗ đã sửa đều được lưu ngay lúc sửa. `Lưu và gửi báo cáo ngày` gửi một email cho cả ngày tới địa chỉ trong ô bên cạnh (cần cài email trước, và hỏi mã PIN).
- `Quay lại rang` mở lại ngày rang.

Muốn xem lại một ngày cũ thì vào thẻ `Mẻ rang` và bấm `Xem cả ngày` ở dòng của ngày đó.

## 3. Một mẻ từ đầu đến cuối

**1. Chuẩn bị mẻ tiếp theo.** Trước khi Nạp (và ngay sau mỗi lần Xả), phần phía trên hàng nút là mẻ tiếp theo. Các giá trị lấy từ mẻ trước, nên một mẻ lặp lại thì không phải gõ gì:

- Loại cà phê: bấm `Robusta`, `Arabica` hoặc `Liberica` (nút đang chọn có viền đậm và dấu ✓); bấm lại để bỏ chọn.
- Ô nguyên liệu: chữ tự do (nguồn gốc, loại, nhà cung cấp). Để trống thì mẻ ghi nguyên liệu đã nhớ (hiện mờ trong ô), hoặc `Batch-N` nếu chưa từng nhớ gì (khi đó ô cũng hiện mờ đúng tên ấy).
- Ô khối lượng (kg): gõ `12,5` hay `12.5` đều được.
- Người rang: nút ghi tên đang dùng trên thiết bị này. Bấm vào để đổi; chưa chọn tên thì nút ghi `Ai đang rang?`.

Nếu đồng hồ máy Pi chưa đồng bộ, phần này cảnh báo: ngày trong mã mẻ có thể sai.

**2. Nạp.** Bấm `Nạp` đúng lúc cho hạt vào máy. Một lần bấm là đủ: không có ô nào mở ra, và mẻ dùng các giá trị đang hiện trong phần mẻ tiếp theo. Để trống nguyên liệu không bao giờ chặn việc Nạp. Chỉ khối lượng không phải là số, hoặc nằm ngoài 0,1 đến 100 kg, mới chặn, và màn hình nói lý do (`Nhập một số (ví dụ 12,5)`). Mọi lần bấm `Nạp` trong vòng 2 giây sau khi màn hình vừa chuyển sang chờ hoặc sang sau Xả đều bị bỏ qua, kể cả lần bấm đầu tiên, để một cú chạm thừa không bắt đầu mẻ mới; màn hình nhắc `Chờ 2 giây rồi bấm Nạp lại`.

**3. Trong khi rang.** **TP** (điểm nhiệt hạt quay đầu) được đánh dấu tự động khi nhiệt đã hạ rồi bắt đầu lên, và **Khô** (Dry End) được
đánh dấu khi nhiệt đạt mức đã cài trong thẻ `Cài đặt`. Bạn vẫn tự bấm `TP` hoặc `Khô` được khi chưa có; mỗi nút chỉ đánh dấu một lần, rồi nút ghi giờ đã đánh dấu. Bấm nhầm thì xem cách sửa ở cuối bước 6.

**4. Ghi chú.** Bấm `Ghi chú` ở góc dưới bên phải biểu đồ: ô ghi mở ra phía trên nút, đè lên biểu đồ. Gõ rồi bấm `Thêm`, hoặc nhấn Enter. Ghi xong ô tự đóng. Bấm ra ngoài hoặc bấm lại nút thì ô đóng mà chữ vẫn còn; nút có chấm đỏ để nhắc.
Ghi chú chưa gửi được, hoặc chưa kịp gửi khi Xả, vẫn còn trong ô: đến mẻ sau bấm `Ghi chú` sẽ thấy.
Gas và gió hiện chưa ghi được trên màn hình này.

**5. Câu hỏi chờ.** Phía trên hàng nút có thể hiện một câu hỏi nhỏ, mỗi lúc một câu: trước là `Nguyên liệu?`, trả lời xong mới đến `Khối lượng nạp?`; mỗi câu có `Đúng` và `Đổi`.
Chúng chỉ hiện khi đang rang, sau TP (hoặc Khô), trước First Crack, và chỉ khi nhiệt độ hạt còn dưới 185 °C; gần First Crack chúng tự biến mất.
Chúng không giành con trỏ, không phát tiếng, và không ghi gì cho đến khi bạn chạm. `Đúng` xác nhận giá trị đang ghi; câu đó không hỏi lại cho mẻ này. `Đổi` mở ô sửa phía trên, đè lên biểu đồ (`Lưu` hoặc `Hủy`).
Bỏ qua cũng không sao: số liệu sửa lại được sau (mục 5 và 6).

**6. First Crack và Second Crack.** Nghe tiếng nổ đầu thì bấm `FC`; thời gian phát triển bắt đầu tính. Nghe tiếng nổ thứ hai thì bấm `SC`.

**Bấm nhầm một mốc?** Ngay sau khi bạn bấm `TP`, `Khô`, `FC` hoặc `SC`, phần phía trên hàng nút đổi thành khung sửa mốc trong 30 giây, rồi tự tắt. Trong khung có tên mốc, giờ và nhiệt độ:

- `Hoàn tác`: bấm một lần là bỏ mốc vừa bấm.
- `−10`, `−1`, `+1`, `+10`: dời mốc theo giây; biểu đồ, thanh giai đoạn và DTR đổi theo để bạn xem trước. Bấm `Lưu` để ghi. Mỗi lần chạm vào các nút này, 30 giây được tính lại từ đầu; hết giờ mà chưa lưu thì mốc giữ nguyên và màn hình báo `Chưa lưu`.
- ✕ đóng khung sớm.

Khung đã tắt mà vẫn cần sửa trong lúc rang thì chạm vào nút mốc có hình cây bút ✎ để mở lại 30 giây; khi đó nút bỏ mốc ghi `Bỏ mốc` và cần bấm lần nữa (`Chạm lần nữa`). Hàng nút đánh dấu luôn bấm được.

Nhiệt độ của mốc luôn lấy từ đường cong đã ghi, không gõ tay. Một mốc phải nằm giữa hai mốc bên cạnh. Bỏ `FC` thì `SC` cũng bị bỏ, và mẻ trở lại lúc trước First Crack; nếu hạt đã qua nhiệt độ Dry End thì `Khô` được điền vào đúng lúc đó.
Mốc do phần mềm tự đánh dấu thì dời được, nhưng không bỏ được trong lúc rang. `Nạp` không sửa giờ được, trừ khi hai mẻ rang liên tục (bước 7). Giờ `Xả` sửa được sau khi rang, ở cột `Hạt ra` của trang `Ngày rang` (mục 2). Sau khi Xả thì sửa trong khung `Các mốc` ở trang `Chi tiết` (mục 5) hoặc thẻ `Mẻ rang` (mục 6).

**7. Xả.** Bấm `Xả`. Nút hiện `Chạm lần nữa để xác nhận`: bấm lại trong vòng 5 giây. Lần bấm thứ hai quá nhanh (dưới 0,4 giây) bị bỏ
qua. `Mẻ này hỏng` (trên cùng) cũng làm như vậy; nút này đánh dấu mẻ là đã hủy.

**Rang liên tục, không kịp bấm.** Phần mềm nhận ra lúc hạt ra và lúc hạt mẻ sau vào nhờ đường cong nhiệt độ:

- Khi BT ngừng tăng rồi giảm (sau mốc `Khô`), màn hình báo `Hạt đã ra lúc` kèm thời điểm, và nút `Xả` cũng hiện thời điểm đó: bấm `Xả` trễ thì vẫn ghi đúng. Nếu hạt còn trong trống, bấm `Chưa ra`.
- Khi hạt mẻ sau vào, mẻ trước tự kết thúc và mẻ sau tự bắt đầu, lấy tên và số kg của mẻ sau trong danh sách (mục 2), hoặc của mẻ trước nếu không có danh sách. Cả hai thời điểm lấy từ đường cong.
- Khi rảnh tay, bấm `Đúng`, hoặc `Sửa` để chỉnh từng thời điểm theo giây. `Chưa xả, vẫn là mẻ 1` (bấm hai lần) ghép hai mẻ lại thành một. Không bấm gì thì các thời điểm được giữ nguyên.
- Trong 2 phút đầu của mẻ tự bắt đầu, nút `Xả` và `Mẻ này hỏng` không có tác dụng, vì lần bấm đó thường là dành cho mẻ trước.

Nếu chưa bấm `Bắt đầu ngày` thì mẻ đầu tiên, và mẻ sau khi nghỉ hơn 10 phút, vẫn phải bấm `Nạp`. Ghi `autoChangeover: false` trong `config.yaml` để tắt.

**8. Cân.** Sau khi Xả, gõ khối lượng sau rang vào ô trong dải `Mẻ vừa xong` (mục 5), hoặc nhập sau ở thẻ `Mẻ rang` (mục 6). Không có ô nào tự mở ra khi Xả.

### Giọng đọc

Nút loa ở thanh trên cùng (trên điện thoại nằm cạnh ☰) đọc to các sự kiện chính của mẻ rang, bằng ngôn ngữ của màn hình. Nút chỉ có tác dụng trên thiết bị vừa bấm và mặc định là tắt; thiết bị nhớ lựa chọn của mình.

- **Lần đầu bật**, nếu máy Pi chưa có giọng của ngôn ngữ đang dùng thì màn hình hỏi có tải không, kèm dung lượng. Chỉ tải một lần cho cả xưởng; máy Pi cần Internet lúc tải, còn khi rang thì không.
- **Khi nào đọc:** Nạp, qua điểm quay đầu (TP), hạt đã khô, sắp nổ lần 1, FC và Xả (kèm tổng số phút). Mỗi câu có tiếng chuông báo trước, và mỗi câu chỉ đọc một lần trong mẻ. TP được đọc trễ, vì phần mềm phải chờ nhiệt tăng lại mới xác nhận.
- **Sắp nổ lần 1** là ước tính theo nhiệt độ và tốc độ tăng, báo trước khoảng 1 phút. Câu này chỉ có khi đã điền `Nhiệt độ nổ lần 1 thường gặp (°C)` trong thẻ `Cài đặt`. Vẫn phải nghe tiếng nổ và tự bấm `FC`.
- **Nút viền nét đứt** nghĩa là đang bật nhưng chưa phát được tiếng, thường là sau khi mở lại trang. Chạm vào màn hình một lần.
- **Đang nghe podcast hoặc nhạc** trên cùng iPhone hay iPad: giọng đọc phát chồng lên, ứng dụng kia vẫn chạy tiếp và không tự nhỏ tiếng lại. Trang rang phải đang hiện trên màn hình (podcast chạy nền hoặc ở khung video nhỏ đều được). Chế độ im lặng của máy tắt luôn giọng đọc.

Màn hình khoá hoặc chuyển sang ứng dụng khác thì có thể mất tiếng: nên dùng một máy tính bảng cắm sạc, tắt tự khoá và luôn mở trang rang. Sự kiện đã lỡ thì không đọc bù. Chỉ nên bật loa trên một thiết bị để khỏi vọng tiếng.

## 4. Các nút và phím

Dưới cùng màn hình là **một hàng sáu nút đánh dấu, luôn đúng thứ tự này và đúng chỗ này** (trên điện thoại là hai hàng: `Nạp` `TP` `Khô` / `FC` `SC` `Xả`). Chúng không bao giờ dời chỗ hay bị thay bằng nút khác; chỉ có trạng thái đổi:

- nút chưa dùng được lúc này thì **chữ xám**;
- dấu đã đánh rồi thì **nền xanh nhạt và hiện giờ** ngay trên nút; đang rang thì chạm vào để sửa mốc (mục 3);
- nút bước tiếp theo thì **tô màu** (cả màn hình chỉ có một nút tô màu này).

| Vị trí | Nút | Phím |
|---|---|---|
| 1 | `Nạp` | 1 |
| 2 | `TP` | 2 hoặc `t` |
| 3 | `Khô` | 3 hoặc `d` |
| 4 | `FC` | 4 hoặc `f` |
| 5 | `SC` | 5 hoặc `s` |
| 6 | `Xả` | 6 (cần bấm lần nữa để xác nhận) |

Nút nào bấm được lúc nào:

| Lúc nào | Bấm được | Tô màu |
|---|---|---|
| Chưa có mẻ, hoặc sau khi Xả | `Nạp` | `Nạp` |
| Đang rang, chưa có TP | `TP`, `Khô`, `Xả` | `TP` |
| Đã có TP hoặc Khô, chưa First Crack | `FC`, `Xả`, và `TP` hoặc `Khô` nếu chưa đánh dấu | `FC` |
| Sau First Crack | `SC` (nếu chưa), `Xả` | `Xả` |

Các nút còn lại nằm **trên cùng** (trên điện thoại nằm trong ☰, trừ `Mẻ này hỏng`), đổi theo lúc rang:

| Lúc nào | Các nút trên cùng |
|---|---|
| Chưa có mẻ | `Tải mẻ mẫu`, `Mẻ trước`, và `Kết thúc ngày` khi ngày rang đang chạy |
| Đang rang | `Mẻ này hỏng` |
| Sau khi Xả | `Gửi email` (chỉ khi đã cài email, và khi đó đứng đầu), `Đặt mẻ mẫu`, `Mẻ trước` |

`Mẻ này hỏng` không có phím số, và cũng cần bấm lần nữa trong 5 giây. Ghi chú không phải nút đánh dấu: nó nằm ở nút `Ghi chú` trên biểu đồ (mục 3).
Enter chỉ bấm nút đánh dấu đang tô màu, không bao giờ bấm `Gửi email`.

Trên máy tính, các phím dùng được ở thẻ `Rang` (không phải khi đang gõ trong ô):

| Phím | Làm gì |
|---|---|
| Enter | Bấm nút đang tô màu (bước tiếp theo). Xác nhận `Xả` hoặc `Mẻ này hỏng` đang chờ. Bị bỏ qua trong 0,4 giây sau khi nút tô màu vừa đổi |
| 1 đến 6 | Bấm nút ở vị trí đó (1 = `Nạp` … 6 = `Xả`); nút đang mờ thì không làm gì |
| `t` `d` `f` `s` | `TP`, `Khô`, `FC`, `SC` |
| `x` hoặc Esc | Bỏ `Xả` hoặc `Mẻ này hỏng` đang chờ. Khi khung sửa mốc đang hiện, Esc đóng khung. Sau khi Xả thì đóng dải `Mẻ vừa xong` |

Các phím `g`, `n`, `w` của bản cũ không còn. Lỡ bấm một nút hai lần liền nhau thì nó chỉ chạy một lần.

## 5. Sau khi Xả

Bấm `Xả` (hai lần) thì thẻ `Rang` **ở nguyên chỗ**: không có ô nào tự mở ra. Biểu đồ quay về đường nhiệt độ trực tiếp của máy, và:

- Dải `Mẻ vừa xong` thay chỗ thanh giai đoạn: mã mẻ, `Tổng`, `FC`, `Drop`, và `Hao hụt` khi đã biết khối lượng sau rang; ô `Khối lượng sau rang (kg)` với nút `Lưu khối lượng`; nút `Sửa` và nút `Chi tiết`.
  Chưa cân thì để trống và nhập sau.
- Nút `Nạp` vẫn ở chỗ cũ; phía trên nó lại là mẻ tiếp theo (mục 3). Bấm `Nạp` trong vòng 2 giây sau khi Xả thì chưa chạy: màn hình nhắc `Chờ 2 giây rồi bấm Nạp lại`.
- Trên cùng có các nút `Gửi email` (khi đã cài), `Đặt mẻ mẫu` và `Mẻ trước` (trên điện thoại nằm trong ☰, mục 4).
- Màn hình hẹp thì dải bỏ bớt số (mở `Chi tiết` để xem đủ) và nút `Lưu khối lượng` ghi gọn là `Lưu`.
- `Sửa` mở một bảng ngay dưới dải để sửa `Loại cà phê`, `Nguyên liệu` và `Khối lượng nhân xanh (kg)` (khối lượng hạt cho vào máy; khối lượng sau rang có ô riêng), rồi bấm `Lưu` hoặc `Hủy`.
  Khi sửa, `Nguyên liệu` không được để trống (`Nhập nguyên liệu`). Mọi thay đổi đều được lưu lại cùng người sửa, lúc sửa và giá trị cũ (chưa có màn hình nào xem lịch sử này).
- Nếu còn chữ chưa lưu trong ô khối lượng sau rang hoặc trong ô sửa khi nó bị đóng (ví dụ bạn bấm `Nạp`), màn hình nhắc `Chưa lưu thay đổi của mẻ #NN. Sửa lại ở tab Mẻ rang.` (#NN là số cuối của mã mẻ).
- `Chi tiết` mở trang tổng kết, đầu trang ghi `Tổng kết mẻ rang`; nút `Về màn hình rang` đưa bạn về thẻ `Rang`.

Trang tổng kết cho thấy khung `Các mốc` để sửa mốc (như ở mục 6), các số của mẻ (thời gian, các giai đoạn, DTR, và `Khối lượng ra` cùng `Hao hụt` khi đã biết khối lượng sau rang), danh sách `Gas/Gió và ghi chú` (hoặc dòng `Không có thay đổi gas/gió hay ghi chú`) và biểu đồ đã chốt, kèm đường mẻ mẫu nếu có chọn.
Trang không có hàng nút đánh dấu. Dưới biểu đồ là các nút nhỏ:

| Nút | Làm gì |
|---|---|
| `Gửi email` | Chỉ có khi đã cài email, và khi đó đứng đầu hàng. Hỏi địa chỉ nhận, rồi hỏi mã PIN (mục 9) |
| `Đặt mẻ mẫu` | Chọn mẻ này làm đường mẫu hiện trên biểu đồ Rang (xem "Mẻ mẫu" bên dưới) |
| `Mẻ trước` | Mở thẻ `Mẻ rang` |

Nếu chưa cài email thì không có nút `Gửi email`, và trang ghi `Email chưa được cài đặt. Hãy cài trong thẻ Cài đặt.` Bạn cài email ngay trong thẻ `Cài đặt` (mục 8).
Dưới mục `Tải về` có ba liên kết `CSV`, `JSON` và `Biểu đồ (PNG)`; chúng lưu các tệp của mẻ này về thiết bị bạn đang dùng.

Trên bàn phím, `x` hoặc Esc đóng dải `Mẻ vừa xong` (và trang tổng kết nếu đang mở) mà không bắt đầu mẻ mới. Mẻ đã được lưu dù bạn đóng hay không.

## 6. Thẻ `Mẻ rang`

Thẻ này liệt kê các mẻ đã lưu (200 mẻ gần nhất), mẻ mới nhất ở trên, chia theo ngày. Mỗi dòng cho thấy mã mẻ, ngày, trạng thái `đã rang xong`, `đã hủy` hoặc `đang rang`,
nguyên liệu, kg vào và ra, tổng thời gian, DTR và mức hao hụt. Mẻ đang dùng làm mẻ mẫu có nhãn `Mẻ mẫu`. Trên điện thoại danh sách và phần chi tiết hiện lần lượt:
chạm một dòng để mở mẻ, nút `Quay lại` đưa bạn về danh sách.

**Thanh tổng của ngày.** Phía trên mỗi ngày có một thanh tổng: `Số mẻ`, `Kg vào`, `Kg ra`, `Hao hụt TB`, `DTR TB` và `Thời gian TB`. Chỉ tính các mẻ đã rang xong: mẻ đã hủy
hoặc đang rang không được tính. `Kg vào` cộng tất cả mẻ đã rang xong trong ngày, còn `Kg ra` chỉ cộng những mẻ đã có khối lượng sau rang. Khi còn mẻ chưa cân, thanh ghi số mẻ đã cân,
ví dụ `đã cân 2/3` (2 trong 3 mẻ đã rang xong có khối lượng), và khi đó `Kg ra` và `Hao hụt TB` chỉ tính trên 2 mẻ ấy. Dấu gạch ngang nghĩa là chưa có gì để lấy trung bình.

**Mở một mẻ** sẽ hiện biểu đồ, các số, `Gas/Gió và ghi chú` và các thao tác sau:

- **Sửa mốc.** Khung `Các mốc` có cho mẻ đã rang xong: `TP`, `Khô`, `FC`, `SC`, mỗi mốc có nút `Sửa`, hoặc `Thêm` nếu chưa có. Kéo thanh trượt hoặc bấm `−10`, `−1`, `+1`, `+10` (giây); biểu đồ đổi theo, thời gian phát triển và DTR hiện số mới cạnh số `đang lưu`. Bấm `Lưu`, `Hủy`, hoặc `Bỏ mốc` (hai lần).
  Khi dời `FC` ra sau mà mẻ chưa có `Khô`, mốc này ghi `tự điền khi lưu`. Lưu xong, khung cho biết ai sửa, giá trị cũ và giá trị mới; các thay đổi này cũng được lưu trong lịch sử của mẻ. Tệp tải về và báo cáo gửi sau đó dùng số mới; email đã gửi thì không đổi.
- **Sửa mẻ.** Khung `Sửa mẻ` có cho mọi mẻ, kể cả mẻ đang rang: chọn `Loại cà phê` (bấm lại nút đang chọn, hoặc `Chưa chọn`, để bỏ chọn), sửa `Nguyên liệu` (không được để trống) và `Khối lượng nhân xanh (kg)`
  (khối lượng hạt cho vào máy, không phải khối lượng sau rang), rồi bấm `Lưu`. Mọi thay đổi được lưu lại cùng người sửa, lúc sửa và giá trị cũ; chưa có màn hình nào xem lịch sử này.
- **Khối lượng sau rang.** Nhập khối lượng vào ô `Khối lượng sau rang (kg)` rồi bấm `Lưu khối lượng`. Hao hụt và thanh tổng của ngày cập nhật ngay. Sau này bạn vẫn sửa lại được theo cách đó.
- **Email.** Ô `Gửi tới` có sẵn địa chỉ đã dùng lần trước, ô `Ngôn ngữ` có sẵn ngôn ngữ của màn hình; sửa nếu cần rồi bấm `Gửi báo cáo`. Màn hình hỏi mã PIN một lần cho mỗi lần kết nối (mục 9). Địa chỉ sai báo
  `Địa chỉ email không hợp lệ`. Chỉ gửi được mẻ đã rang xong, và chỉ khi đã cài email (nếu chưa, màn hình nhắc cách cài).
- **Mẻ mẫu.** `Dùng làm mẻ mẫu` chọn mẻ này làm đường để rang theo; khi đó nút đổi thành `Bỏ mẻ mẫu`.
  **Mẻ mẫu dùng chung cho mọi màn hình:** biểu đồ Rang của mọi trình duyệt đều hiện nó, và nó ở đó cho tới khi có người bấm `Bỏ mẻ mẫu`
  (hoặc chọn mẻ khác). Đừng đổi nó khi đồng nghiệp đang rang theo nó.
- **Tải về.** `CSV`, `JSON` và `Biểu đồ (PNG)`, giống ở trang tổng kết.

Mẻ đang rang chỉ hiện dòng `Mẻ đang rang: xem diễn biến ở tab Rang.` Khối lượng, mẻ mẫu và tải về chỉ có khi mẻ đã kết thúc (đã Xả hoặc đã hủy); email chỉ có cho mẻ đã Xả.

## 7. Cảnh báo và việc cần làm

| Bạn thấy | Nghĩa là | Việc cần làm |
|---|---|---|
| `Máy rang không có tín hiệu` | Máy Pi đang chạy nhưng không nhận được nhiệt độ hạt. | Kiểm tra máy rang đã bật chưa và dây USB đã cắm chắc chưa. Mẻ vẫn chạy và bạn vẫn bấm nút được, nhưng đường cong bị đứt đoạn |
| `Máy rang đã ngắt kết nối` | Máy Pi mất liên lạc với máy rang. Nó tự thử nối lại. | Cắm lại dây hoặc bật máy rang |
| `Đang kết nối lại…` hoặc `Không kết nối được roastd`, kèm `Không có số liệu trực tiếp` | Trang này mất liên lạc với máy Pi. Các nút bị mờ. | Chờ vài giây, trang tự nối lại. Mẻ vẫn đang được ghi. Nếu kéo dài, báo chủ xưởng |
| `Email chờ gửi: …` | Còn từng đó email báo cáo chưa gửi. Email được giữ lại khi đang rang, và gửi lại khi có mạng. | Không cần làm gì. Nếu rang xong lâu rồi mà vẫn còn, báo chủ xưởng |
| `Đồng hồ chưa đồng bộ` | Đồng hồ máy Pi chưa đúng, thường vì Pi chưa có Internet. Ngày trong mã mẻ có thể sai. | Báo chủ xưởng kiểm tra mạng của máy Pi |
| `Mẻ đã chạy 31 phút: quên Xả?` | Mẻ đã chạy từ 30 phút trở lên mà chưa Xả. | Nếu hạt đã ra khỏi máy thì bấm `Xả`. Muốn bỏ mẻ thì bấm `Mẻ này hỏng` |
| `Cảnh báo cấu hình` | Cài đặt trên máy Pi có chỗ sai, ví dụ hồ sơ máy rang không đọc được. | Báo chủ xưởng; dòng chữ cho biết sai ở đâu |

Khi máy Pi không nhận một lần bấm (ví dụ `SC` trước First Crack), có thông báo nói lý do và không có gì thay đổi.

## 8. Cài đặt lần đầu và thẻ `Cài đặt`

**Lần đầu.** Trên máy mới, hoặc sau khi đặt lại, mọi thẻ hiện dòng `Chưa hoàn tất cài đặt, nên máy rang có thể chưa được ghi lại.` Bấm `Mở cài đặt`, điền ít nhất tên cơ sở rang và tiền tố mã mẻ, rồi chọn máy rang và cổng, rồi bấm `Lưu cài đặt`.

Thẻ này cho bạn xem và đổi cài đặt ngay trên trình duyệt. Thẻ **cần mã PIN** (mục 9):
lần đầu mở thẻ trong một kết nối, màn hình hỏi mã PIN. Nếu bạn hủy, thẻ chỉ ghi `Cài đặt được bảo vệ bằng mã PIN. Nhập mã PIN để xem và thay đổi.` kèm nút `Mở khoá`; khung `Thiết bị này` và `Giọng đọc` vẫn dùng được.

Biểu mẫu gồm các khung dưới đây và **một** nút `Lưu cài đặt` ở cuối. Ô nhập sai thì có chữ đỏ ngay dưới ô (ví dụ `Khối lượng từ 0,1 đến 100 kg`) và nút chưa bấm được
cho đến khi bạn sửa xong. Khi còn thay đổi chưa lưu, cạnh nút hiện `Có thay đổi chưa lưu`; chuyển sang thẻ khác rồi quay lại không làm mất chữ bạn đã gõ. Chỉ những ô bạn đã sửa mới được gửi đi.

- **`Ngôn ngữ mặc định của xưởng`**: các nút `English` và `Tiếng Việt`. Màn hình dùng ngôn ngữ này cho đến khi ai đó chọn ngôn ngữ khác trên thiết bị ấy (mục 4), và đây là ngôn ngữ của báo cáo tự gửi cho quản lý.
- **`Cơ sở rang`**: `Tên cơ sở rang` (bắt buộc), `Tiền tố mã mẻ (A-Z, 0-9, tối đa 8)`, `Địa chỉ`, `Liên hệ (điện thoại hoặc email)` và `Tệp logo (png/jpg, trong thư mục ~/.config/roastd)`.
  Tiền tố tự gợi ý từ chữ cái đầu của tên và đổi theo tên cho đến khi bạn tự gõ tiền tố. Ba ô sau cùng có thể bỏ trống. Logo là đường dẫn tệp trên máy Pi, không phải tải tệp lên.
  Khi chưa có thông tin cơ sở rang (máy mới, hoặc ngay sau khi đặt lại), chưa lưu được gì cho đến khi tên và tiền tố hợp lệ: `Nhập tên cơ sở rang`, `Tiền tố gồm 1 đến 8 ký tự A-Z hoặc 0-9`.
- **`Máy rang`**: ô `Máy rang` chọn loại máy trong danh sách. Không thấy máy của bạn thì chọn `Không thấy máy của tôi` rồi gõ mã loại máy (xem dòng gợi ý dưới ô, dành cho kỹ thuật viên).
  Với máy thật có thêm ô `Cổng kết nối`: chọn cổng USB trong danh sách, hoặc `Nhập đường dẫn…` để gõ tay; không có cổng nào thì hiện `Không thấy cổng nối tiếp nào`. Máy mô phỏng không có cổng nên ô này ẩn.
- **`Mặc định mỗi mẻ`**: sáu số là `Khối lượng mỗi mẻ mặc định (kg)`, `Nhiệt độ Dry End (°C)`, `Nhiệt độ nổ lần 1 thường gặp (°C)` (cho giọng đọc, để trống được), `Cửa sổ tính RoR (giây)`, `Mức tăng nhận điểm TP (°C)` và `Số lần đọc liên tiếp nhận điểm TP`. Hai ô cuối có dòng giải thích ngay dưới ô.
- **`Email`**: xem ngay dưới.
- **`Giọng đọc`**: tải về hoặc xoá giọng của từng ngôn ngữ trên máy Pi. Có tác dụng ngay, không cần bấm `Lưu cài đặt`, và không cần mã PIN của thẻ này.
- **`Thiết bị này`** và **`Đặt lại`**: xem mục 9.

**Khung `Email`.** Đánh dấu ô `Gửi email từ cơ sở rang này` thì các ô email mới hiện ra: `Máy chủ SMTP`, `Cổng SMTP`, `Kết nối bảo mật (SSL/TLS)`, `Tài khoản SMTP`, `Địa chỉ gửi (From)`, `Mật khẩu ứng dụng`, `Người nhận mặc định` và `Email quản lý` (mục 10). Không gửi email thì cứ để ô này không đánh dấu.
Với Gmail, bấm `Điền sẵn cho Gmail`: ô điền `smtp.gmail.com`, cổng 465 và bật kết nối bảo mật; bạn điền tiếp tài khoản (cũng là địa chỉ Gmail của xưởng), địa chỉ gửi, mật khẩu ứng dụng và người nhận mặc định.
Ô `Tài khoản SMTP` để trống nghĩa là không đăng nhập vào máy chủ thư, nên với Gmail hãy luôn điền địa chỉ Gmail vào đó. Địa chỉ gửi chỉ nhận một địa chỉ thuần (`Chỉ nhập địa chỉ email, ví dụ ten@gmail.com`).

**Mật khẩu ứng dụng không phải mật khẩu Gmail thường.** Đó là một dãy 16 ký tự do Google tạo trong phần bảo mật của tài khoản Google; phải bật xác minh 2 bước trước. Google hiện chúng thành từng nhóm bốn ký tự, dán cả dấu cách cũng được: chương trình tự bỏ đi.

Thêm nữa:

- Ô mật khẩu luôn trống và không bao giờ hiện chữ; nhãn của nó ghi tình trạng, ví dụ `Mật khẩu ứng dụng (giữ nguyên)` (hoặc `đã đặt`, `chưa đặt`). Đã lưu mật khẩu rồi thì cứ để trống: `Để trống để giữ mật khẩu đã lưu. Mật khẩu không bao giờ được hiển thị.`
  Phải gõ lại mật khẩu khi chưa lưu mật khẩu nào, hoặc khi bạn đổi máy chủ, cổng, tài khoản, hoặc tắt kết nối bảo mật; nếu không bạn thấy `Nhập mật khẩu ứng dụng`.
- Bỏ đánh dấu ô `Gửi email từ cơ sở rang này` rồi lưu là tắt email và **xoá luôn mật khẩu đã lưu**.
- `Người nhận mặc định` và tệp logo, một khi đã lưu, **không xoá được ở đây**: `Không xoá được ở đây. Dùng mục Đặt lại để xoá.` Xoá trống ô thì giá trị cũ vẫn giữ nguyên.
- **Gửi thử.** Gõ địa chỉ vào ô `Gửi email thử tới` (để trống thì dùng người nhận mặc định đã lưu, hiện mờ trong ô; không có cả hai thì báo `Nhập địa chỉ nhận email thử`) rồi bấm `Gửi email thử`.
  Trong lúc gửi nút ghi `Đang gửi, tối đa 45 giây…`; gửi được thì có thông báo `Đã gửi email thử tới ...`, không được thì lý do hiện ngay dưới ô (bằng tiếng Anh, như máy chủ thư trả về).
  Email thử viết bằng ngôn ngữ của màn hình bạn đang dùng. Email thử luôn dùng cài đặt **đã lưu**, nên khi bạn vừa sửa các ô email, dưới ô hiện `Email thử dùng cài đặt email đã lưu. Hãy lưu các thay đổi trước.`

**Lưu và khởi động lại.** Bấm `Lưu cài đặt`. Trong lúc lưu mọi ô bị khoá và nút ghi `Đang lưu…`; xong thì biểu mẫu hiện đúng những giá trị `roastd` đã lưu. Có hai trường hợp:

- Chỉ đổi ngôn ngữ, thông tin cơ sở rang, khối lượng mặc định hoặc email: áp dụng ngay, và bạn thấy `Đã lưu cài đặt`.
- Đổi `Máy rang`, `Cổng kết nối`, `Nhiệt độ Dry End (°C)`, `Cửa sổ tính RoR (giây)` hoặc hai số nhận điểm TP: những giá trị này chỉ áp dụng khi `roastd` khởi động lại. Màn hình ghi `roastd đang khởi động lại…`, `roastd` tự khởi động lại, và trang báo mất kết nối rồi tự nối lại.
  **Nếu đang rang**, `roastd` không khởi động lại giữa mẻ mà chờ đến khi mẻ kết thúc (Xả hoặc Mẻ này hỏng), và màn hình ghi `Đã lưu. roastd sẽ khởi động lại sau khi mẻ này kết thúc.` Mẻ đang rang không bị ảnh hưởng.
  Trong lúc chờ, dưới nút lưu có dòng: `Đã lưu. Biểu mẫu hiện các giá trị đã lưu, nhưng bộ máy đang chạy vẫn dùng giá trị cũ. Nó chuyển sang giá trị mới khi roastd khởi động lại; nếu đang rang thì việc này đợi đến khi mẻ rang kết thúc.`
  Sau khi `roastd` khởi động lại, kết nối bị khoá lại: lần lưu hoặc lần mở thẻ kế tiếp (khi biểu mẫu chưa có thay đổi chưa lưu) sẽ hỏi lại mã PIN.

Nếu thông tin cơ sở rang chưa đầy đủ, mọi thẻ của màn hình web hiện một dải báo: `Chưa hoàn tất cài đặt, nên máy rang có thể chưa được ghi lại.` kèm nút `Mở cài đặt` (trong thẻ `Cài đặt` thì không có nút). Dải này mất khi bạn đã lưu thông tin cơ sở rang.

## 9. Mã PIN, `Thiết bị này` và đặt lại

### Mã PIN

`Mã PIN bảo vệ việc xem hoặc đổi cài đặt và việc gửi email từ địa chỉ của xưởng, và chỉ hỏi một lần cho mỗi lần kết nối.` Cụ thể, mã PIN được hỏi khi bạn mở thẻ `Cài đặt`, bấm `Lưu cài đặt`, `Gửi email thử`, `Đặt lại cài đặt`,
và khi bạn gửi báo cáo bằng email (`Gửi email`, `Gửi báo cáo`). Các nút của mẻ rang, ghi chú, khối lượng, mẻ mẫu và tải về thì không hỏi mã PIN này (tải về vẫn cần đăng nhập khi cả ứng dụng có mã PIN, xem "Mã PIN của cả ứng dụng").

- **Lần đầu.** Màn hình yêu cầu `Đặt mã PIN (4 đến 8 chữ số)` và `Nhập lại mã PIN`. Ai hỏi trước (mở thẻ `Cài đặt`, gửi email, hoặc bấm `Đặt mã PIN`) thì người đó đặt, nên hãy đặt ngay sau khi cài máy, cùng chủ xưởng.
- **Các lần sau.** Màn hình hỏi `Nhập mã PIN` một lần cho mỗi lần kết nối: hỏi lại khi bạn tải lại trang, đóng thẻ trình duyệt, khi kết nối bị mất rồi tự nối lại, khi `roastd` khởi động lại sau khi lưu, và sau khi bạn đổi tên người rang.
- **Sai và hủy.** Nhập sai năm lần liên tiếp thì mã bị khoá 30 giây trên mọi thiết bị (`Nhập sai quá nhiều lần, thử lại sau 30 giây`). Nếu bạn hủy, màn hình báo `Chưa nhập mã PIN` (cho cài đặt) hoặc `Chưa nhập mã PIN nên email chưa được gửi` (cho email).
- **Sau khi bị khoá tự động.** Khi kết nối tự bị khoá lại (thẻ khác đổi mã PIN, bạn đổi người rang, `roastd` hoặc dịch vụ web khởi động lại), cài đặt đang hiện trên màn hình vẫn còn đó cho đến khi bạn tải lại trang. Mã PIN được hỏi lại ở lần `Lưu cài đặt`, `Gửi email thử` hoặc `Đặt lại cài đặt` kế tiếp, hoặc khi bạn mở lại thẻ (khi biểu mẫu chưa có thay đổi chưa lưu). Muốn ẩn đi thì bấm `Khoá ngay` (xem bên dưới).
- **Đổi mã PIN và khoá.** Dùng khung `Thiết bị này` (bên dưới).
- **Quên mã.** Người phụ trách máy Pi đặt lại mã (xem `docs/deploy.md`); khi đó ai hỏi trước thì người đó đặt mã mới. Việc này khác với nút `Đặt lại cài đặt`: nút đó giữ nguyên mã PIN.

Tải về (`CSV`, `JSON`, `Biểu đồ (PNG)`) không hỏi mã PIN này. (Khi cả ứng dụng có mã PIN thì cần đăng nhập đó; nếu không có thì ai cùng mạng cũng tải được.)

### Khung `Thiết bị này`

Khung nằm ngay trước phần `Đặt lại` của thẻ `Cài đặt` (vẫn dùng được khi chưa mở khoá). Các nút ở đây có tác dụng ngay, không cần `Lưu cài đặt`.

- **Người đứng máy.** Dòng `Người rang` ghi tên đang dùng trên thiết bị này; bấm `Đổi` để mở hộp `Ai đang rang?`. Hộp liệt kê `Tên đã dùng gần đây`: chạm một tên là chọn luôn; hoặc gõ vào ô `Tên của bạn` rồi bấm `Lưu` (bấm `Hủy` hoặc Esc để không đổi).
  Hộp nhắc: `Kết nối sẽ được khởi động lại. Khi đang rang, tên mới được áp dụng từ các sự kiện tiếp theo.` Nghĩa là trang nối lại với tên mới (nên sau đó màn hình hỏi lại mã PIN), và nếu mẻ đang rang thì các sự kiện đã ghi vẫn mang tên cũ.
  Tên chỉ được nhớ trên thiết bị này; nó là nhãn ghi cùng mẻ, không phải tài khoản.
- **Mã PIN.** Chưa có thì ghi `Chưa đặt mã PIN.` và có nút `Đặt mã PIN`. Có rồi thì có hai nút:
  - `Đổi mã PIN`: hộp `Đổi mã PIN` hỏi `Mã PIN hiện tại`, `Mã PIN mới (4 đến 8 chữ số)` và `Nhập lại mã PIN`. Đổi xong có thông báo `Đã đổi mã PIN. Các thẻ khác đang mở đã bị khoá.`: mọi thẻ và thiết bị khác đang mở phải nhập mã mới; thẻ vừa đổi vẫn mở khoá.
    Nhập sai mã hiện tại báo `Sai mã PIN` (và tính vào lần sai chung), hai lần nhập mã mới khác nhau báo `Hai lần nhập không giống nhau`.
  - `Khoá ngay`: khoá kết nối của riêng thiết bị này và xoá cài đặt đang hiện trên màn hình; thông báo `Đã khoá. Thao tác được bảo vệ tiếp theo sẽ hỏi lại mã PIN.` Nút này mờ khi kết nối chưa được mở khoá.
- **`Đăng xuất`**: chỉ có khi cả ứng dụng có mã PIN riêng (xem "Mã PIN của cả ứng dụng").

### Đặt lại cài đặt

Khung `Đặt lại` ở cuối thẻ `Cài đặt` cho bạn xoá thông tin cài đặt để cài lại từ đầu. **Thao tác này nguy hiểm trên máy Pi thật**, vì sau đó máy quay về máy mô phỏng và máy rang thật không còn được ghi lại cho đến khi bạn cài đặt lại.
Từng bước:

1. Mở thẻ `Cài đặt` (cần mã PIN) và chắc rằng không có mẻ nào đang rang. Đang rang thì nút `Đặt lại cài đặt` bị khoá, kèm dòng đỏ `Không thể đặt lại cài đặt khi đang rang. Hãy đợi mẻ rang kết thúc.` Đang ở trạng thái chờ hoặc sau khi Xả thì được.
2. Đọc khung `Đặt lại` rồi bấm `Đặt lại cài đặt`. Hộp xác nhận hiện ra, cùng ba điều:
   - `Sẽ xoá ngôn ngữ, thông tin cơ sở rang, máy rang (về lại máy mô phỏng), các ngưỡng của mẻ rang, cùng cài đặt email và mật khẩu đã lưu.`
   - `Giữ nguyên mọi mẻ rang, các tệp xuất và mã PIN.`
   - `Sau khi đặt lại, máy rang thật sẽ không được ghi lại cho đến khi bạn cài đặt lại: ứng dụng quay về máy mô phỏng.`
3. Gõ `RESET` vào ô `Gõ RESET để xác nhận` (không phân biệt chữ hoa thường). Nút `Đặt lại` chỉ bấm được khi từ gõ đúng. Muốn thôi thì bấm `Hủy` hoặc Esc.
4. Bấm `Đặt lại`. Màn hình báo `Đã đặt lại cài đặt. Hãy cài đặt lại, bắt đầu từ tên cơ sở rang.` (kèm `roastd đang khởi động lại…` nếu máy rang hoặc một ngưỡng của mẻ phải đổi lại). Màn hình chuyển sang tiếng Việt, các mặc định mỗi mẻ hiện giá trị mặc định, còn phần cơ sở rang và email thì trống; dải `Chưa hoàn tất cài đặt, nên máy rang có thể chưa được ghi lại.` hiện trên mọi thẻ, và bạn điền lại cơ sở rang, bắt đầu từ tên.

Cụ thể, đặt lại đưa về mặc định: ngôn ngữ mặc định của xưởng (tiếng Việt), thông tin cơ sở rang (tên, tiền tố, địa chỉ, liên hệ, logo; tệp logo vẫn nằm trên máy Pi), máy rang và cổng (máy mô phỏng), các giá trị mặc định mỗi mẻ (15 kg, Dry End 150 °C, RoR 30 giây, nhận điểm TP khi tăng 1,0 °C trong 5 lần đọc liên tiếp, không có nhiệt độ nổ lần 1) và cài đặt email kèm mật khẩu.
Mọi mẻ rang, mẫu đo, tệp xuất, nhật ký, mẻ mẫu, tên người rang, mã PIN, kiểu hiển thị và ngôn ngữ của từng thiết bị đều giữ nguyên. Không có cách hoàn tác: các giá trị cũ không được sao lưu trước.
Email đang chờ gửi sẽ báo thất bại (vì email không còn được cài).

### Mã PIN của cả ứng dụng (tuỳ chọn)

Người phụ trách máy Pi có thể bật thêm một lớp đăng nhập cho cả ứng dụng (cách bật: `docs/deploy.md`, phần `ROAST_WEB_PIN`). Khi đó mở trang là thấy màn hình `Ứng dụng đã khoá` với dòng `Nhập mã PIN để mở ứng dụng` và nút `Mở`; chưa đăng nhập thì không xem được mẻ nào, không tải được tệp nào.
Nhập sai báo `Sai mã PIN`; nhập sai năm lần liên tiếp thì đăng nhập bị khoá 30 giây trên mọi thiết bị: `Thử quá nhiều lần, hãy chờ một lát rồi thử lại`.
Đăng nhập có hiệu lực 12 giờ trên trình duyệt đó; nếu dịch vụ web trên máy Pi khởi động lại thì mọi người phải đăng nhập lại. Nút `Đăng xuất` nằm trong khung `Thiết bị này`. Một trang đã mở vẫn chạy cho đến khi kết nối của nó bị ngắt: không có gì cắt nó ở giờ thứ 12, và đăng xuất không đóng các thẻ khác của cùng trình duyệt, chúng vẫn chạy và vẫn giữ cài đặt đã mở khoá; đóng thẻ hoặc khởi động lại dịch vụ web mới kết thúc chúng.
Mã này **khác** mã PIN của cài đặt: khi bật cả hai, bạn nhập hai lần (một để mở ứng dụng, một cho cài đặt và email).

## 10. Báo cáo, tệp xuất và email

### Tệp được lưu sau mỗi mẻ

Sau mỗi lần `Xả`, máy Pi tự lưu ba tệp của mẻ vào thư mục `roast-logs` (cùng tên mã mẻ):

- `<mã mẻ>.csv`: số liệu của mẻ. Mở được trong Artisan: **File › Import › CSV**.
- `<mã mẻ>.json`: dữ liệu đầy đủ của mẻ.
- `<mã mẻ>.png`: biểu đồ mẻ rang.

Các tệp nằm trên máy Pi, không nằm trong điện thoại hay máy tính của bạn. Chủ xưởng sao chép chúng về máy tính (xem
[`deploy.md`](deploy.md)); bạn cũng tải được từ thẻ `Mẻ rang`. Máy Pi cũng tự sao lưu cơ sở dữ liệu mỗi đêm. Nếu ghi tệp bị lỗi, mẻ vẫn được lưu bình thường và email vẫn đính kèm đủ biểu đồ và CSV.

### Gửi báo cáo bằng email

Việc này chỉ dùng được khi đã cài email (mục 8). Email viết bằng ngôn ngữ bạn chọn lúc gửi; thư tự gửi cho quản lý dùng ngôn ngữ mặc định của xưởng. Thư là một báo cáo ngắn: kết quả, cân vào, cân ra và hao hụt, biểu đồ nhiệt độ hạt ngay trong thư,
và `Diễn biến mẻ rang` theo từng giai đoạn (viết từ những gì đã ghi: các mốc, lúc chỉnh gas và gió, ghi chú). Thư kèm biểu đồ đầy đủ (PNG) và dữ liệu (CSV) của mẻ.

**Tự gửi cho quản lý.** Điền `Email quản lý` trong khung `Email` của thẻ `Cài đặt` thì mỗi mẻ rang xong sẽ tự gửi tới địa chỉ đó, một lần:

- khi bạn nhập cân ra; nếu không nhập thì khi bắt đầu mẻ kế tiếp (thư đi sau khi mẻ đó rang xong). Mẻ cuối ngày chưa cân sẽ chờ đến lần bắt đầu sau.
- chỉ tính những mẻ rang xong **sau khi** đã điền địa chỉ; mẻ cũ không bị gửi dồn.
- chỉ thư gửi tới địa chỉ này mới ghi `Người rang` và so sánh với mẻ trước cùng lô. Thư gửi tay cho địa chỉ khác (ví dụ khách) không có hai phần đó.
- `Người rang` là tên người rang đã chọn trên thiết bị, không phải đăng nhập; chưa chọn tên thì hiện `—`.

Để trống ô rồi lưu là tắt tự gửi.

**Ngay sau khi Xả.** Bấm `Gửi email`, nút trên cùng (trên điện thoại nằm trong ☰; có cả ở trang tổng kết; chỉ hiện khi đã cài email). Ô `Gửi tới` mở ra đã điền sẵn địa chỉ dùng
lần trước, ô `Ngôn ngữ` có sẵn ngôn ngữ của màn hình; sửa nếu cần rồi bấm `Đồng ý`. Màn hình hỏi mã PIN một lần cho mỗi lần kết nối (mục 9).

**Từ một mẻ cũ.** Ở thẻ `Mẻ rang`, mở mẻ, chọn `Ngôn ngữ` rồi bấm `Gửi báo cáo`. Chỉ gửi được mẻ đã rang xong.

**Sau khi gửi,** có thông báo cho biết thư đang ở đâu:

| Thông báo | Nghĩa là | Việc cần làm |
|---|---|---|
| `Đang gửi tới ten@gmail.com…` | Thư đã được xếp hàng gửi. | Không cần làm gì |
| `Đã gửi PS-20261207-01 tới ten@gmail.com` | Thư đã gửi xong. | Không cần làm gì |
| `Chưa gửi được (mất mạng?), sẽ thử lại lúc 14:35` | Máy Pi đang mất mạng. Thư được giữ lại và tự gửi lại, trong tối đa 24 giờ, kể cả khi máy Pi khởi động lại. | Chờ mạng có lại. Không cần gửi lần nữa |
| `Gửi thất bại: ...` | Thường là sai mật khẩu hoặc sai địa chỉ, và thư không được thử lại. Cũng hiện khi thử suốt 24 giờ không được. | Đọc phần sau dấu hai chấm, kiểm tra khung `Email` trong thẻ `Cài đặt` và mạng của máy Pi, rồi gửi lại |

Thư xếp hàng trong lúc đang rang chỉ được gửi sau khi mẻ kết thúc. Muốn thử việc gửi, dùng `Gửi email thử` trong thẻ `Cài đặt` (mục 8).

## 11. Mẻ vẫn được ghi

Chương trình ghi chạy trên máy Pi và lưu mẻ rang ngay ở đó. Trang web chỉ là cửa sổ nhìn vào.

- Mất mạng, điện thoại khoá màn hình, đóng trình duyệt: mẻ vẫn chạy và vẫn được ghi.
- Mở lại trang: thấy **toàn bộ đường cong** từ lúc bắt đầu, và thời gian vẫn đúng.
- Chỉ có `Xả` hoặc `Mẻ này hỏng` mới kết thúc mẻ, trừ trường hợp mất điện ghi ở dưới.
- **Mất điện khi đang rang.** Khi Pi bật lại, `roastd` chờ tối đa 1 phút để lấy đúng giờ từ mạng. Lấy được giờ và gián đoạn
  dưới 30 phút thì mẻ được ghi tiếp; lâu hơn thì mẻ tự Hủy. Không lấy được giờ (mất mạng) thì mẻ cũng tự Hủy. Số liệu
  đã ghi vẫn còn trong thẻ `Mẻ rang`. Trong lúc chờ, màn hình hiện
  `Không kết nối được roastd`: hãy đợi đủ 1 phút đó.

Nhiều thiết bị mở cùng lúc đều thấy cùng mẻ rang và cùng mẻ mẫu.

## 12. Màn hình không làm được gì, và an toàn tới đâu

**Màn hình không điều khiển được máy rang:** không có lệnh gas, gió hay trống nào được gửi tới máy. Nhưng các nút của nó có ghi vào nhật ký mẻ: chúng bắt đầu,
đánh dấu, xả và hủy mẻ, lưu ghi chú và sửa nguyên liệu, loại cà phê hay khối lượng của mẻ. Màn hình này không ghi gas và gió. Mẻ vẫn
được ghi trên máy Pi dù trình duyệt đóng hay mất mạng; khi mở lại, màn hình tự nối lại. Thẻ `Cài đặt` chỉ sửa tệp cấu hình của `roastd`, không ghi gì xuống máy rang.

**Các mã PIN chỉ giúp tránh nhầm lẫn, không phải khoá chắc chắn.** Trang chạy bằng HTTP thường, nên ai cùng mạng Wi-Fi và cố ý thì đọc được mã PIN lẫn phiên đăng nhập khi chúng đi qua mạng.
Mã 4 chữ số chỉ có 10.000 khả năng, và với giới hạn 5 lần sai mỗi 30 giây thì người trong mạng cũng đoán ra trong khoảng 8 đến 17 giờ; mã 8 chữ số thì phải mất nhiều năm. Hãy dùng mã dài (từ 8 ký tự) cho mã của cả ứng dụng, và 6 đến 8 chữ số cho cả mã PIN của cài đặt, vì giờ nó còn bảo vệ việc `Đặt lại cài đặt`. Giữ mạng Wi-Fi riêng.
Giới hạn nhập sai dùng chung cho mọi người: ai trong mạng cũng có thể giữ mã bị khoá với mọi người bằng cách nhập sai 5 lần mỗi 30 giây (các phiên đã mở vẫn chạy bình thường); khởi động lại dịch vụ web xoá lần đếm, nhưng nếu có mã của cả ứng dụng thì mọi người cũng bị đăng xuất.
Khi chưa bật mã của cả ứng dụng, mọi người cùng mạng đều mở được trang và dùng mọi nút, kể cả bắt đầu, xả hoặc hủy mẻ, nhập khối lượng, chọn mẻ mẫu và **tải bất kỳ mẻ nào về**; mã PIN của cài đặt chỉ chặn phần cài đặt và email.
Sau khi mã PIN bị đặt lại, hoặc trên máy chưa từng có mã, ai hỏi trước thì người đó đặt mã PIN của cài đặt.
Hãy để máy Pi trong mạng Wi-Fi riêng của xưởng, và không bao giờ chuyển cổng 8080 của nó ra internet.
Tên người đứng máy chỉ là nhãn ghi cùng mẻ, không phải tài khoản đăng nhập.
