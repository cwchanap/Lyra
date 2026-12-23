# Scene 10: 最終審查會

- **Summary:** 最終審查會拆開本機順序與伺服器合併時間，證明門鎖沒有說謊，錯的是摘要替真實紀錄補上的意思。

## Intro

[場景：KAGAMI 證據摘要審查會，白日。長桌一側坐著相馬律與早坂茜，另一側是主理的神谷澪，黑瀨徹立在證物推車旁，旁聽席上坐著三宅母親，她膝上放著一只飯糰袋；後排還有一名記者，手裡拿著筆記本。]
- **Background Prompt:** KAGAMI evidence-summary review hearing room in daylight before formal arguments, long table, evidence cart, sparse gallery seating, restrained legal tension, no prominent foreground characters, no readable text.
- **BGM:** none
- **BGS:** bgs_review_board_room

[神谷澪把摘要報告攤在桌面正中，指尖壓在那行被標為主時間錨的紀錄上。]

[長桌最遠的一端，北見修一坐在書記官旁邊，雙手平放在那張摺痕很深的名片上。眼鏡滑下來一點，他沒有推回去。]

[相馬律的目光掃過桌面那疊材料，側向早坂。]

**相馬律**：三條都帶到了。今天要讓審查會收回三宅的主嫌方向，收不回來，案子就照摘要定了。 {#L001}

**早坂茜**：穩著問。她信摘要，別想一步到位。 {#L002}

**神谷澪**：辯方準備好了，我這邊隨時可以開始。 {#L005}

**神谷澪**：長桌那一端的北見先生，是和本案有關的關係人。我請他列席，審查結束前不要離席。 {#L103}

**神谷澪**：先說好，我不會因為你們說「有矛盾」就調出核准片段。 {#L008}

**神谷澪**：先用手上的材料動搖摘要，我才考慮開那扇門。 {#L009}

**相馬律**：可以。我們一條一條來。 {#L011}

[相馬律把卷宗夾在膝上擺正，手指順過側邊，又順了一次。]

**相馬律**：……上次坐在這裡，什麼都沒推動。 {#L012}

**早坂茜**：這次材料都在桌上了。你只管問。 {#L013}

[相馬的目光越過桌面，落在旁聽席。三宅母親坐在最裡面，兩手攥著膝上那只飯糰袋。]

**相馬律**：（……她一路抱著那個袋子。今天不能讓她空手回去。） {#L014}

## Phase: 三宅小謊不是殺人 {#p1}
- **Kind:** inquiry
- **Required:** true
- **Status:** unlocked
- **Background Prompt:** KAGAMI evidence-summary review hearing room in daylight, long table with case-summary report and collected records, restrained legal tension, no readable text.
- **BGM:** none
- **BGS:** bgs_review_board_room

[場景：KAGAMI 證據摘要審查會，白日，長桌上攤著摘要報告與幾份從現場帶回的紀錄。]

[神谷澪翻到摘要裡關於三宅證詞的那一頁，語氣平穩。]

**神谷澪**：第一條，從證詞可信度開始。 {#L015}

### Subject: 神谷澪 {#kamiya}
- **Role:** KAGAMI 證據摘要審查會主理
- **Bio:** 主理審查會的把關者，理性而精確；她信任摘要，因為她比誰都清楚人的偏見有多危險。

### Question: 證詞可信度 {#q_p1}
- **Status:** unlocked
- **Required:** true

#### Testimony

- **On Loop:** **神谷澪**：哪一句站不住，你指出來。 {#L016}
- **Loop Prompt:** **相馬律**：哪一句對不上，我再確認一次。 {#L017}
- **Default Challenge:** **相馬律**：這句先停一下。 {#L018}
- **Default Wrong:** **神谷澪**：這一句我沒說錯，換個東西再來。 {#L019}
- **Wrong Reply:** **相馬律**：不是比人品，我得先弄清楚那兩句謊話在遮什麼。 {#L020}

##### Line: 三宅說謊故摘要更可信 {#summary_miyake_most_credible}

**神谷澪**[skeptical]：三宅有兩個小謊，摘要因此把他列為主嫌。 {#L021}

**神谷澪**[skeptical]：小謊既然成立，摘要的可信度就高於他的說法。 {#L022}

**神谷澪**[skeptical]：這一條，先按程序確認。 {#L023}

- **Contradiction:** evidence:miyake_mother_call_confirmation
- **Challenge:** **相馬律**：說了謊，不等於摘要就對。要先問他為什麼說謊。 {#L024}
- **On Correct:** **相馬律**：電信方的通聯核實回覆已經對上了他和母親的通話，加上要丟的蛋糕盒，兩個謊都是為了家裡的小事，不是掩蓋殺人。 {#L025}
- **On Wrong Evidence:** **神谷澪**：他確實說了謊。謊是為了什麼，這份東西沒說。要我改口，得先看到那兩個謊的用意。 {#L026}

### Question: 二十二點五十八分 {#q_p2}
- **Status:** locked
- **Unlock:** question:q_p1 answered
- **Required:** true

#### Testimony

- **On Loop:** **神谷澪**：這條時間線哪裡站不住，你指出來。 {#L027}
- **Loop Prompt:** **相馬律**：這一段的時間排序，我再看一次。 {#L028}
- **Default Challenge:** **相馬律**：這句，我想再確認一下。 {#L029}
- **Default Wrong:** **神谷澪**：這對不上那一分鐘，換一個。 {#L030}
- **Wrong Reply:** **相馬律**：這換不到二十二點五十八分那一刻，我再找別的。 {#L031}

##### Line: 死亡在三宅進後場後 {#summary_death_after_miyake}

**神谷澪**：就算先撇開那兩個小謊，摘要還是把衝突排在三宅進後場之後，並以他的動線作主錨。 {#L032}

**神谷澪**：想動搖這個時間錨，必須拿出更硬的時間紀錄。 {#L033}

- **Contradiction:** evidence:victim_phone_notification
- **Challenge:** **相馬律**：三宅進場之前，後場就有過動靜。這條時間線排晚了。 {#L034}
- **On Correct:** **相馬律**：看這裡！死者手機通知最後點開在二十二點五十八分，還在三宅進場之前，連掛鐘都早早被撞停了。主時間線不能只靠他的動線。 {#L035}
- **On Wrong Evidence:** **神谷澪**：這釘不住那一分鐘。換一份紀錄，要一筆不靠人記憶的時間。 {#L036}

### Question: 更早進場的人 {#q_p3}
- **Status:** locked
- **Unlock:** question:q_p2 answered
- **Required:** true

#### Testimony

- **On Loop:** **神谷澪**：要把他從那個位置拉開，你再指一次。 {#L037}
- **Loop Prompt:** **相馬律**：把他放在那個位置的理由，再擺一次。 {#L038}
- **Default Challenge:** **相馬律**：這句，先讓我對一下。 {#L039}
- **Default Wrong:** **神谷澪**：這證不到是哪一個人，換一個。 {#L040}
- **Wrong Reply:** **相馬律**：這排不到二十三點零六分之前，我再找更早的痕跡。 {#L041}

##### Line: 更早也可能是三宅 {#summary_could_still_be_miyake}

**神谷澪**：更早有動靜，不等於換了人；三宅仍可能在後場。 {#L042}

**神谷澪**：要排除他，必須證明更早的進場者另有其人。 {#L043}

- **Contradiction:** evidence:floor_water_drying_map
- **Challenge:** **相馬律**：他後來在後場，不代表更早進來的那個人就是他。 {#L044}
- **On Correct:** **相馬律**：後門那灘水，早在三宅二十三點零六分那趟之前就帶進來了。而且他站的位置被 L 型轉角擋住，看不到屍體。 {#L045}
- **On Wrong Evidence:** **神谷澪**：這排不出比二十三點零六分更早的痕跡。我要的是能證明有人先進來的東西。 {#L046}

## Phase: 申請限定調出 {#gate}
- **Kind:** inquiry
- **Required:** true
- **Status:** locked
- **Represented Authority:** KAGAMI 證據摘要審查會主理
- **Unlock:** phase:p1 completed and objective:prepare_narrow_lock_request completed
- **Background Prompt:** KAGAMI review hearing room with a limited-record authorization form centered before the presiding official, formal stamp pad, no readable text.
- **BGM:** none
- **BGS:** bgs_review_board_room

[場景：KAGAMI 證據摘要審查會，白日，神谷澪面前擺著後場門鎖核准片段的調閱授權單。]

**神谷澪**：書記官，補一筆。三宅之前已有人進場，第三條矛盾成立。 {#L047}

[相馬律與早坂茜並肩站起，把三條已成立的矛盾，疊在神谷面前。]

**早坂茜**：三條都成立了：小謊不是殺人，後場更早就有動靜，有人先進了場。 {#L048}

**早坂茜**[stern]：請核准限定片段，只比對摘要與本機順序。 {#L049}

### Subject: 神谷澪 {#kamiya}
- **Role:** KAGAMI 證據摘要審查會主理
- **Bio:** 主理審查會的把關者，理性而精確；她信任摘要，因為她比誰都清楚人的偏見有多危險。

### Question: 請求核准片段 {#q_request_clip}
- **Status:** unlocked
- **Required:** true

#### Testimony

- **On Loop:** **神谷澪**：要我開那扇門，先把理由再擺一次。 {#L050}
- **Loop Prompt:** **相馬律**：要動那扇門，我把理由再理一次。 {#L051}
- **Wrong Reply:** **相馬律**：這還不夠指到那一行，我得找出它是怎麼排進去的。 {#L052}

##### Line: 核准片段暫緩調出 {#gate_hold_record}

**神谷澪**：本機順序已固定，但摘要那行秒數仍未對上。 {#L053}

**神谷澪**：先說清楚，你們要核准哪一筆、限定到哪裡。 {#L054}

- **Contradiction:** evidence:doorlock_summary_timetable
- **Challenge:** **相馬律**：那行秒數怎麼來的，摘要沒有交代。我們只查這一件，範圍不擴大。 {#L055}
- **On Correct:** **神谷澪**：這份門鎖摘要合併時間表上的來源確實未明；加上三條矛盾與本機順序，足以核准限定片段——範圍外不給。 {#L056}
  - **Reveals:** [grant_authorization:narrow_lock_export, evidence:approved_clip]
- **On Wrong Evidence:** **神谷澪**：光看這份，看不出那行秒數哪裡有問題。先把來源不明的那一行指給我看。 {#L057}

## Phase: 門鎖時間不是事件時間 {#p4}
- **Kind:** inquiry
- **Required:** true
- **Status:** locked
- **Unlock:** phase:gate completed and authorization:narrow_lock_export granted
- **Background Prompt:** Hearing table with approved doorlock excerpt beside a printed summary timetable, two parallel record stacks, precise procedural mood, no readable rows.
- **BGM:** bgm_breakthrough_pursuit
- **BGS:** bgs_review_board_room

[場景：KAGAMI 證據摘要審查會，白日，桌面中央攤著剛核准的限定片段與門鎖摘要時刻表。]

[黑瀨徹把核准調出的限定片段推到桌面中央。]

**黑瀨徹**：核准片段到手，證物鏈沒有斷點。 {#L058}

[神谷澪把限定片段與摘要時刻表並排，指著摘要上那行二十三點零七分五十秒。]

**神谷澪**：第四條。門鎖紀錄未被偽造，三宅那個時間可信。 {#L059}

### Subject: 神谷澪 {#kamiya}
- **Role:** KAGAMI 證據摘要審查會主理
- **Bio:** 主理審查會的把關者，理性而精確；她信任摘要，因為她比誰都清楚人的偏見有多危險。

### Question: 門鎖時間 {#q_p4}
- **Status:** unlocked
- **Required:** true

#### Testimony

- **On Loop:** **神谷澪**：這行時間你要翻，再指一次。 {#L060}
- **Loop Prompt:** **相馬律**：這行時間，我再讀一次。 {#L061}
- **Default Challenge:** **相馬律**：這句，先讓我比一下。 {#L062}
- **Default Wrong:** **神谷澪**：這一句沒問題，換個東西。 {#L063}
- **Wrong Reply:** **相馬律**：沒人說造假。問題是摘要怎麼讀它。 {#L064}

##### Line: 片段限定在授權範圍 {#summary_clip_scope}

**神谷澪**：這份片段照授權單調出，範圍外的一格都沒有開。 {#L117}

- **On Wrong Evidence:** **神谷澪**：片段的調閱範圍寫在授權單上，這一點不用爭。 {#L118}

##### Line: 門鎖未偽造故三宅時間可信 {#summary_doorlock_authentic}

**神谷澪**：門鎖紀錄未被改過，二十三點零七分五十秒也清楚。 {#L065}

**神谷澪**：門、鏡頭、憑證都對得上三宅；摘要抓到的是最好對上的一筆。 {#L066}

- **Contradiction:** evidence:approved_clip
- **Challenge:** **相馬律**：紀錄沒有造假，可是摘要把它讀錯了。 {#L067}
- **On Correct:** **相馬律**[determined]：神谷主審，核准的紀錄在這裡。外包憑證早於三宅憑證，摘要是在其後才合併。二十三點零七分五十秒，是合併的時間，不是誰進門的時間。 {#L068}
- **On Wrong Evidence:** **神谷澪**：這份沒告訴我，摘要上那個秒數到底是什麼時間。 {#L069}

## Phase: 空格填誰 {#p5}
- **Kind:** inquiry
- **Required:** true
- **Status:** locked
- **Unlock:** phase:p4 completed
- **Background Prompt:** Final review hearing table with work order, credential card, memo, draft, and umbrella-sleeve comparison arranged as an evidence chain—an empty wet transparent plastic umbrella sleeve (completely empty, no umbrella inside, no handle or shaft) laid beside a printed specification comparison sheet—no readable text.
- **BGM:** bgm_breakthrough_pursuit
- **BGS:** bgs_review_board_room

[場景：KAGAMI 證據摘要審查會，白日，桌面攤開工單、憑證、備忘、草稿與傘套比對，匯成一條完整的鏈。]

**相馬律**[shaken]：……撐住了。門沒有說謊，是摘要替它多補了一層意思。 {#L104}

**早坂茜**：對上了。 {#L105}

[神谷澪看著那一整排材料，筆尖停在摘要那一行上，比平常多停了一拍。]

**神谷澪**：最後一條。就算三宅的嫌疑降下來了，你也證不了是北見殺的人。 {#L070}

### Subject: 神谷澪 {#kamiya}
- **Role:** KAGAMI 證據摘要審查會主理
- **Bio:** 主理審查會的把關者，理性而精確；她信任摘要，因為她比誰都清楚人的偏見有多危險。

### Question: 是否北見 {#q_p5}
- **Status:** unlocked
- **Required:** true

#### Testimony

- **On Loop:** **神谷澪**：要把他放進那一刻，你再指一次。 {#L071}
- **Loop Prompt:** **相馬律**：把他放進那一刻，我再想一次。 {#L072}
- **Default Challenge:** **相馬律**：這句，先讓我對一下。 {#L073}
- **Default Wrong:** **神谷澪**：這放不進那一刻，換一個。 {#L074}
- **Wrong Reply:** **相馬律**：不是靠印象定他，我得找那張把他放進後場的東西。 {#L075}

##### Line: 工單由增田核准 {#summary_workorder_signer}

**神谷澪**：那張維護工單，核准的是增田本人，不是北見。 {#L119}

- **On Wrong Evidence:** **神谷澪**：核准欄寫的是增田，卷宗裡清清楚楚。這一句不用爭。 {#L120}

##### Line: 不能證明北見殺人 {#summary_cannot_prove_kitami}

**神谷澪**：拆掉三宅，不等於補上北見。 {#L076}

**神谷澪**：沒有人證、沒有兇手的時間，你憑什麼說是他？ {#L077}

**神谷澪**：你拆了摘要那條線，那一格現在是空的。空格不會自己填上北見的名字。 {#L078}

- **Contradiction:** evidence:kitami_external_access
- **Challenge:** **相馬律**：那一格填得上，而且不是靠印象。 {#L079}
- **On Correct:** **相馬律**：第 42 筆的外包憑證，那晚只有北見能用。增田備忘裡的 K，和第二杯咖啡的 K.，都是他。 {#L080}
- **On Wrong Evidence:** **神谷澪**：不管這說明了什麼，它還是沒辦法把某一個具體的人，放進當晚那個空位。 {#L081}

### Question: 為何動手 {#q_p6}
- **Status:** locked
- **Unlock:** question:q_p5 answered
- **Required:** true

#### Testimony

- **On Loop:** **神谷澪**：動機這一格，你再指一次。 {#L093}
- **Loop Prompt:** **相馬律**：他為什麼要動手，我再想一次。 {#L094}
- **Default Challenge:** **相馬律**：這句，我再核對一下。 {#L095}
- **Default Wrong:** **神谷澪**：這說不出他為什麼要動手，換一個。 {#L096}
- **Wrong Reply:** **相馬律**：光有人在場不夠，我得找他非動手不可的理由。 {#L097}

##### Line: 在場不等於殺人 {#summary_presence_not_motive}

**神谷澪**：在場不等於動手。承包商沒有理由殺一個同事。 {#L098}

**神谷澪**：沒有動機，這條鏈還是斷的。 {#L099}

- **Contradiction:** evidence:kitami_abnormal_access_record
- **Challenge:** **相馬律**：他有理由。只是摘要從來沒看過那一邊。 {#L100}
- **On Correct:** **相馬律**：這份異常存取與匯出紀錄正是增田在查的內容；他在檢舉草稿裡把這批紀錄寫成盜賣嫌疑，草稿一送出，北見就完了。 {#L101}
- **On Wrong Evidence:** **神谷澪**：光憑這份，動機還不成立。他怕被翻出來的，到底是什麼？ {#L102}

##### Line: 草稿沒有送出 {#summary_draft_unsent}

**神谷澪**：增田那份檢舉草稿沒有送出，程序上還不算指控。 {#L121}

- **On Wrong Evidence:** **神谷澪**：草稿沒送出是事實。這一句不用拿東西來對。 {#L122}

## Evidence Manifest

### evidence:approved_clip {#approved_clip}
- **Name:** 核准片段（限定調出）
- **Description:** 審查會核准的後場門鎖限定調出片段，範圍嚴格框定在六個欄位。
- **Details:** 限定範圍為後場門鎖、二十二點五十到二十三點十、本機順序、憑證，及這一筆在摘要裡怎麼排、從哪裡來。它把摘要排出的時間和本機順序擺在一起，顯示二十三點零七分五十秒只是摘要排上的時間，不是某個人的事件時間。
- **Image Prompt:** Approved limited doorlock excerpt with two separated timeline columns and evidence-chain marker shapes, all rows unreadable, isolated evidence icon.

#### On Collect

**相馬律**：核准片段已經簽發了，內容嚴格限定在申請的六個欄位。 {#L082}

**相馬律**：本機順序和摘要時間兩欄都列在裡面，可以開始對照。 {#L083}

**早坂茜**：授權範圍與來路都對得上，這份可以正式上桌。 {#L084}

## Outro

[場景：KAGAMI 證據摘要審查會，白日；正式裁定後，長桌上的材料仍按證據鏈排列。]
- **Background Prompt:** Final review hearing table with work order, credential card, memo, draft, and umbrella-sleeve comparison arranged as an evidence chain—an empty wet transparent plastic umbrella sleeve (completely empty, no umbrella inside, no handle or shaft) laid beside a printed specification comparison sheet—no readable text.
- **Background Asset ID:** background.chapter_1.interrogation_scene_10.p5
- **BGM:** bgm_review_board_victory
- **BGS:** bgs_review_board_room

[神谷澪把摘要報告闔上，在主嫌方向那一欄畫了一道撤回的記號。]

**神谷澪**[conceding]：……那晚只有北見能用那組憑證，增田要檢舉的，正是他。 {#L085}

**神谷澪**[conceding]：傘套排不出先後，也不專屬誰。後巷那個人帶的，是和資材包同款的傘套。 {#L086}

**神谷澪**[conceding]：北見修一，指認成立。三宅蒼太的主嫌方向，撤回。 {#L087}

[北見修一的手，慢慢從名片上移開。他抬起頭，看的不是任何人，是桌面上那一排材料。]

**北見修一**[cornered]：……我可以，說一句嗎。 {#L106}

**北見修一**[cornered]：八年。每年快到續約，就有人跟我說「明年再看看」。 {#L107}

**北見修一**[cornered]：我每年都在等那句話。等到的，從來不是答案。 {#L108}

**北見修一**[cornered]：規則從來不是寫給我們這種人看的。 {#L109}

**北見修一**[cornered]：他不該把那份草稿留下。……我不是—— {#L111}

**北見修一**[defensive]：「是我殺的」這句，我不會說。你們有紀錄，就照紀錄寫。 {#L112}

**相馬律**：（……他怕了八年。可是增田，連一個明年都沒有了。） {#L113}

**神谷澪**[conceding]：……這一點，我記下。 {#L114}

**黑瀨徹**：北見先生，這邊請。 {#L115}

[北見修一把名片收進胸前口袋，自己站起身，走到門前卻停了一下，沒有回頭。]

**北見修一**：那一晚的每一秒，你們都排好了。……三年前那一晚，誰來排？ {#L116}

[無人應聲。旁聽席後排的記者抬起頭，把這句話記進筆記本。北見跟著黑瀨走向出口，經過三宅母親時停步、低了低頭，什麼也沒說，便從側門離開。]

**神谷澪**[conceding]：審查會保留這條鏈，轉入重新調查。原本那條主時間線，不再採用。 {#L088}

[旁聽席上，三宅母親把膝上那只飯糰袋輕輕抱緊了一下，沒有出聲。]

**早坂茜**：程序上，三宅這邊洗清了。重新調查的入口，我們守住了。 {#L089}

**相馬律**：三宅的母親，可以把那袋飯糰帶回家了。 {#L090}

[相馬律把那一整排材料一份份疊齊，望向窗外仍在落的雨。]

**相馬律**：剩下的，交給重新調查。 {#L091}

[早坂茜把疊齊的材料推過來。]

**早坂茜**：走。重新調查那邊，明天先遞狀。 {#L092}

[三宅母親先一步走出了門，抱著那只飯糰袋，在門外的走廊上等她兒子。相馬律站起來，跟著早坂走向門口。]
