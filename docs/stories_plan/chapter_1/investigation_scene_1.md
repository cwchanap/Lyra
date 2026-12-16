# Scene 1: 相馬事務所日常 — 年輕偵探的入口

- **Summary:** 相馬在事務所收到三宅案的委託資料，深知這套排得整齊的摘要對沒背景的人有多難打穿，仍決定親自走過現場後再下判斷。

## Intro

[場景：相馬事務所外，清晨，細雨。]
- **Background Prompt:** Exterior of a small Tokyo private detective office in early morning drizzle, narrow quiet street, second-floor window softly lit behind rain-specked glass, muted gray daylight, no readable signage.
- **BGM:** bgm_casework_day
- **BGS:** bgs_detective_office_rain

[清晨的雨打在窗上，細而均勻。相馬律拉開窗簾，光線落在一排排排好的文件上——他習慣把每樣東西擺到該在的位置。]

**相馬律**：今天先做一件事：把早坂送來的三宅案資料看完。沒人核對，明天審查會採信摘要，檢方就會起訴他。 {#L001}

[他把昨晚整理到一半的卷宗合上，邊角對齊桌沿。]

**相馬律**：先收好。別漏頁。 {#L002}

[他抬頭看了一眼牆上那座慢了三分鐘的鐘，伸手把它撥正。]

**相馬律**：七點四十。她今天早了。 {#L003}

**相馬律**：約的是八點。早到的人，通常手上有事要交代。 {#L004}

**相馬律**：資料、場勘、程序，她管後面那一段，我走前面。 {#L005}

## Sub-location: 相馬事務所 {#office}
- **Status:** unlocked
- **Background Prompt:** Small private detective office in Tokyo on a rainy morning, stacked paper files, worn desk, broken coffee machine, canned coffee, narrow practical room. Hayasaka Akane baked into the left-middle of the room: sturdy grounded build, practical navy structured jacket over a casual off-white inner layer, looser tied-back low ponytail, warm brown leather document shoulder bag, direct procedural stance standing just inside the doorway, perspective-correct scale and lighting matching the desk and paper files, no readable signage.
- **BGS:** bgs_detective_office_rain

[場景：相馬事務所，清晨，細雨，狹小、紙本堆疊、桌上一台壞掉的咖啡機。]

[早坂茜推門進來，她抖了抖傘上的水，從整理得分明的包裡抽出一疊夾好的紙本。]

**早坂茜**：咖啡機還是只出熱水？ {#L006}

**相馬律**：還在排隊等修。 {#L007}

**早坂茜**：上次文書偽造案那台，你也是這樣說。 {#L008}

[她把傘靠到門邊那個她慣用的位置，連看都沒看一眼。]

[狹小的事務所裡，紙本一疊疊堆到牆邊。相馬律在桌前站定，捲起的袖口露出一截手腕，指尖輕點桌面邊緣，環視自己這方寸之地。]

**相馬律**：地方小，東西多。但每一樣我都知道在哪。 {#L009}

### Hotspot: 桌上舊委託單 {#old_request_slips}
- **Description:** 桌上一疊舊委託單，被人按日期由近到遠排好。

[相馬律用指尖把最上面一張推正，讓整疊的邊緣連成一條線。]

**相馬律**：按時間排，誰先來、誰後到一眼就清楚；人會記錯，紙不會。 {#L010}

### Hotspot: 壞掉的咖啡機 {#broken_coffee_machine}
- **Description:** 桌角那台壞掉的咖啡機上，貼著一張早坂手寫的「待修／勿按」便條。

[便條紙就黏在開關旁邊，字跡工整。相馬律看了一眼，還是照樣把按鈕按下去，機器只擠出一小股熱水。]

**相馬律**：貼了「待修／勿按」又怎樣，我只是確認它今天是不是還只有水。 {#L011}

### Hotspot: 便利店罐咖啡 {#canned_coffee}
- **Description:** 桌角一罐還沒開的便利店罐裝咖啡。

[相馬律拿起那罐還溫的罐裝咖啡，指腹摩了一下罐面，掂了掂又放回桌角，位置跟原本的壓痕分毫不差。]

**相馬律**：機器壞著，就先靠這個。便利店的，省一點。 {#L012}

### Hotspot: 桌面卷宗夾 {#kagami_summary_hotspot}
- **Reveals:** [topic:hayasaka@commission, evidence:kagami_summary]
- **Description:** 桌上的舊皮製卷宗夾裡，夾著早坂送來的案件資料。
- **Evidence Source:** visible
- **Scene Source Prompt:** Old leather case folder on the detective office desk as the visible source object for the KAGAMI summary copy, with no readable KAGAMI pages or text visible in the background.

[相馬律低頭逐行看那份摘要，手指順著三欄紀錄滑下去。]

**相馬律**：（摘要，就是系統把門禁、鏡頭和打卡時間的紀錄，整理成乾乾淨淨的一頁。） {#L030}

**相馬律**：（三欄對得越整齊，越像一堵封死的牆。沒背景的人站到這面前，幾乎連開口的縫都撞不穿。） {#L031}

**相馬律**：時間、門、鏡頭，三條線都對上了——乾淨得像早已替他寫好結局。 {#L013}

### Character: 早坂茜 {#hayasaka}
- **Role:** 律師
- **Bio:** 程序感強的搭檔，紙本收據癖，重視來源與保全鏈。

#### Topic: 委託內容 {#commission}
- **Status:** locked
- **Reveals:** [topic:hayasaka@go_to_scene]

**早坂茜**：三宅蒼太的母親委託我們。明天上午審查會，摘要要是站得住，檢方就會起訴三宅。我把來源和收據收齊了，先看程序。 {#L014}

[她把紙本在桌面上輕叩兩下，讓邊角對齊，才推向相馬律。]

**相馬律**：這次要我做什麼？ {#L023}

**早坂茜**：審查會要一個分得清「紀錄印出來的時間」和「事情發生的時間」的人，就像你看那張重印收據。你以前就是核這種資料的人。 {#L024}

**相馬律**：核過，不代表撞得開。對上這麼齊的摘要，沒背景的人幾乎沒有贏的空間。 {#L025}

**早坂茜**：我沒要你硬撞。看完告訴我，它哪裡站得住、哪裡站不住。 {#L026}

**相馬律**：如果全都站得住呢？ {#L027}

**早坂茜**：那就由你當面跟她母親說。 {#L028}

[相馬律看著摘要上那一行名字，過了一會兒才開口。]

**相馬律**：……好。不管結果是哪一邊，我都照實說。 {#L029}

#### Topic: 你先去現場走一遍 {#go_to_scene}
- **Status:** locked

**相馬律**：審查會的文件都備齊了？ {#L015}

**早坂茜**：程序我接。你先把現場走完，走完再信摘要。 {#L016}

**相馬律**：好。那邊歸你，這邊歸我。 {#L017}

## Evidence Manifest

### evidence:kagami_summary {#kagami_summary}
- **Name:** KAGAMI 摘要副本
- **Description:** KAGAMI 系統輸出的官方摘要副本，列為三宅蒼太相關的正式紀錄。
- **Details:** 摘要將三宅蒼太列為主要嫌疑人，附時間、門禁與鏡頭三項紀錄，字面上彼此相符。
- **Source Sublocation:** office
- **Image Prompt:** Official KAGAMI case-summary document printout in a folder, clean grid-like layout implied with unreadable marks, isolated evidence icon.

#### On Collect

[相馬律把摘要副本收進卷宗夾，動作謹慎，像在歸檔一件正式證物。]

**相馬律**：正式的摘要，先收好。這是這件案子的入口。 {#L018}

## Outro
- **Unlock:** evidence:kagami_summary collected and topic:hayasaka@commission discussed

[早坂茜把那疊夾好的委託文件正式遞到相馬律手上，遞之前用拇指順了一遍側邊，確認頁序無誤。]

**早坂茜**：三宅蒼太的母親就拜託我們了。先去見她，再走審查會程序。 {#L019}

[相馬律接過文件，順手把邊角對齊。]

**相馬律**：好。我先把人和程序都擺到位，再回頭看這份摘要。 {#L020}

[相馬律把摘要副本往卷宗夾裡塞，順手要把邊角折進去。]

**早坂茜**：別折。審查會會先挑折角的頁。 {#L021}

[早坂茜接過那份摘要，用迴紋針把頁角重新夾平，動作不快，卻沒有多餘。相馬律看著她的手。]

**早坂茜**：我見過太多「差一張紙」輸掉的案子。 {#L022}

[兩人收好文件，推門走進雨裡，朝早坂的事務所去。]
