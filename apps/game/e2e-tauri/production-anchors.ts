/** Coupling point for chapter_1 production content. Update when authoring renames. */
export const STORY_CLEARED_STORAGE_KEY = "lyra.storyClearedOnce.v1";

// Measured N=157 mandatory advances (scene_p0 + investigation_scene_p1 first
// pass + analysis_scene_p1_5 result + scene_p2 + scene_0 queues +
// investigation_scene_1 intro) via compiled JSON. Re-examination and optional
// dialogue are excluded. Cap is higher because each step may spend one click
// on typewriter-complete before the real advance (helpers double-click).
export const DIALOGUE_DRAIN_CAP = 600;

/**
 * Serializable InvestigationSceneSurface/Explore HUD DOM coupling. Pass this
 * object into browser.execute callbacks: functions serialized into the page
 * cannot close over module constants.
 */
export const investigationDomSelectors = {
  sceneNav: {
    nav: ".explore-hud nav",
    chips: ".explore-hud .chips",
    chip: "button",
    chipsButton: ".explore-hud .chips button",
    navChip: ".explore-hud nav .chips button",
    lastChip: "button:last-child",
    activeChip: "button.active",
    activeChipLabel: "button.active .label",
    label: ".label",
    scrollLeft: '[aria-label="向左捲動地點"]',
    scrollRight: '[aria-label="向右捲動地點"]',
    hudSide: ".explore-hud .hud-side",
    menuTrigger: ".explore-hud [data-game-menu-trigger]",
  },
  surface: {
    stage: ".scene-stage",
    plane: ".scene-coordinate-plane",
    hud: ".scene-hud",
    menuTrigger: ".scene-hud [data-game-menu-trigger]",
    sceneLabel: ".scene-label",
    sceneLabelText: ".scene-label strong",
    progress: ".investigation-progress",
    primaryObjective: ".primary-objective-hud",
    primaryObjectiveContent:
      '.primary-objective-hud [aria-label="主要目標內容"]',
    primaryObjectiveScopeRulePattern:
      "\\.primary-objective-hud\\.(svelte-[\\w-]+)",
    hotspot: "button.hotspot-target",
    character: "button.character-target",
    planeHotspot: ".scene-coordinate-plane button.hotspot-target",
    targets: "button.hotspot-target, button.character-target",
    targetId: "[data-target-id]",
    pendingCue: ".target-pending",
    activePendingCue: "button:not([inert]) .target-pending",
    backgroundImage: "img.background-image",
    visibleBackgroundImage:
      '.surface-shell > img.background-image[data-save-crossfade-state="visible"]',
    fallbackCount: ".fallback-controls .fallback-toggle .eyebrow",
    hudOccluders:
      ".explore-hud nav, .investigation-progress, .primary-objective-hud, .scene-label",
  },
} as const;

/**
 * Selectors are plain strings (WDIO classic `$()` does not accept RegExp).
 * Prefer exact aria-label / button text partials that match production a11y.
 */
export const anchors = {
  startButton: "開始新遊戲",
  mainMenu: "主選單",
  mainMenuRootSelector: ".lyra-menu",
  mainMenuEnabledCardSelector: ".lyra-menu .card:not(:disabled)",
  continueGame: "繼續遊戲",
  loadGame: "載入遊戲",
  newGame: "開始新遊戲",
  confirmNewGame: "確認開始",
  saveGame: "儲存遊戲",
  returnToTitle: "返回標題畫面",
  exitGame: "結束偵查",
  nameSave: "命名存檔",
  continueName: "繼續",
  confirmOverwrite: "確認覆寫",
  confirmDelete: "確認刪除",
  cancel: "取消",
  deleteSaveAction: "刪除",
  previewUnavailable: "無法顯示預覽",
  dialogHeadingSelector: '[role="dialog"] h2',
  deleteManualSlotDialogHeading: (slot: number) => `刪除手動存檔 ${slot}`,
  manualSlotDeleteButtonSelector: (slot: number) =>
    `article[data-slot-type="manual"][data-slot-number="${slot}"] button[aria-label="刪除手動存檔 ${slot}"]`,
  manualSlotThumbnailImageSelector: (slot: number) =>
    `article[data-slot-type="manual"][data-slot-number="${slot}"] .thumbnail-frame img`,
  anyManualDeleteButtonSelector:
    'article[data-slot-type="manual"] button.delete, article[data-slot-type="manual"] [aria-label^="刪除手動存檔"]',
  advanceDialogue: "推進對話",
  advanceTestimony: "推進證詞",
  deductionOptions: "推理選項",
  gameMenu: "遊戲選單",
  continueInvestigation: "繼續調查",
  caseFileMenuEntry: "案件檔案",
  sceneSelect: "場景跳轉",
  evidenceAcquired: "物證取得",
  caseFile: "案件檔案",
  caseFileEvidenceTab: "證物",
  caseFileReexamine: "重新檢視",
  // GameShell submenu back control (返回選單/BACK) — the only navigation
  // while a submenu like 案件檔案 is open; 繼續調查 exists solely on the
  // main-menu branch, so closing a submenu requires this step first.
  submenuBackButton: "返回選單",
  // InterrogationEvidenceTray (HPA-705): the SHOW/PRESENT tray's search
  // aria label plus every DOM selector the journey's 800x600 gate, search
  // probes and tile clicks use against the tray.
  evidenceTray: {
    searchLabel: "搜尋紀錄",
    root: "[data-interrogation-present-tray]",
    scrim: ".interrogation-tray-scrim",
    header: "header",
    footer: "footer",
    escape: "[data-interrogation-tray-escape]",
    lineRecord: "[data-interrogation-line-record]",
    grid: "[data-interrogation-evidence-grid]",
    detail: "[data-interrogation-evidence-detail]",
    tile: "button.record-tile",
    tileTitle: ".record-copy strong",
    visual: ".record-visual",
    countText: ".record-count",
    eyebrow: ".eyebrow",
    withdraw: "button.withdraw",
  },

  // Analysis workbench/board DOM coupling. Browser page functions receive
  // `anchors.analysis` as an argument because serialized callbacks cannot
  // close over this module.
  analysis: {
    workspace: "[data-analysis-workspace]",
    boardRoot: ".classify-board, .order-board, .threshold-board",
    classifyBoard: ".classify-board",
    orderBoard: ".order-board",
    thresholdBoard: ".threshold-board",
    boardScrollports: ".card-pool, .group-list, .timeline-scroll",
    activeDropTargetClass: "drop-target",
    cardIdAttribute: "data-analysis-card-id",
    dropTargetAttribute: "data-analysis-drop-target",
    dockTargetAttribute: "data-analysis-classify-dock-target",
    boardIdAttribute: "data-analysis-board-id",
    focusKeyAttribute: "data-analysis-focus-key",
    footer: ".workbench-footer",
    feedback: ".workbench-footer .feedback.rejected",
    hint: ".workbench-footer .board-hint",
    classifyDock: ".classify-board .dock",
    classifyPool: ".classify-board .card-pool",
    classifyGroups: ".classify-board .groups",
    classifyGroupList: ".classify-board .group-list",
    orderTimeline: ".order-board .timeline-panel",
    orderPool: ".order-board .card-pool",
    pendingPool: ".classify-board .card-pool, .order-board .card-pool",
  },
  analysisBoardButtonSelector: (boardId: string) =>
    `[data-analysis-board-id="${boardId}"]`,

  // investigation_scene_p1: hotspots have authored layouts and render as
  // placed InvestigationSceneSurface targets (調查：<label>).
  p1Practice: {
    hotspotLabels: [
      "調查：櫃台上的收據",
      "調查：老舊收銀機的出紙口",
      "調查：櫃台後的監視器",
      "調查：店主的手寫帳本",
    ],
    analysisBoard: "分析板",
    acceptedCards: [
      "標示 REPRINT 的收據",
      "收銀機出紙口的卡紙痕跡",
      "手寫帳本的影印費",
    ],
    submit: "比對推論",
  },

  // investigation_scene_1 (first investigation after prologue)
  investigationSceneId: "investigation_scene_1",
  sublocationLabel: "相馬事務所",
  hotspotEvidence: {
    id: "kagami_summary_hotspot",
    // InvestigationSceneSurface: aria-label={`調查：${hotspot.label}`}
    label: "調查：桌面卷宗夾",
  },
  evidenceName: "KAGAMI 摘要副本",
  character: {
    id: "hayasaka",
    // InvestigationSceneSurface: aria-label={`詢問：${character.name}`}
    label: "詢問：早坂茜",
  },
  // investigation_scene_1 plain hotspots besides kagami_summary_hotspot,
  // exercised before the outro; the outro itself only needs the KAGAMI
  // evidence collected and the commission topic discussed.
  firstInvestigationHotspots: [
    "調查：桌上舊委託單",
    "調查：壞掉的咖啡機",
    "調查：便利店罐咖啡",
  ],
  // The commission topic whose discussion (after the KAGAMI evidence) fires
  // investigation_scene_1's auto outro.
  firstTopic: "委託內容",

  // HPA-601 city-map surface (InvestigationMapView a11y/DOM contract).
  cityMap: "城市地圖",
  cityMapSelector: '[aria-label="城市地圖"]',
  gameMenuTriggerSelector: "[data-game-menu-trigger]",
  mapBackgroundSelector: "img.map-background",
  mapDestinationSelector: "[data-map-destination]",
  // Regional v2 planes (presentation-only plane switching; neither control
  // invokes a gameplay command — data-map-destination stays leaf-only):
  // data-map-region opens a legal district from the overview, per region id
  // (e.g. `[data-map-region="kichijoji"]`); data-map-overview returns to the
  // overview plane from a district (a11y name 返回全景地圖).
  mapRegionSelector: "[data-map-region]",
  mapOverviewSelector: "[data-map-overview]",
  mapOverviewControl: "返回全景地圖",
  // HPA-852 compact scene navigation: the chip row and its last control,
  // shared by the readiness probe and the trusted pointer input.
  sceneNav: investigationDomSelectors.sceneNav,
  firstMapWrapper: "investigation_scene_map_01",
  firstMapDestination: "rain_bell_cafe",
  firstGateSuccessor: "investigation_scene_3",
  // Chapter 1 travel wrappers in authored order: each exposes exactly one
  // destination and advances into `next` in the same enter_sublocation
  // transaction (HPA-601 §9). Coupling point when authoring renames.
  mapGates: [
    {
      wrapper: "investigation_scene_map_01",
      destination: "rain_bell_cafe",
      next: "investigation_scene_3",
    },
    {
      wrapper: "investigation_scene_map_02",
      destination: "police_meeting_room",
      next: "interrogation_scene_4",
    },
    {
      wrapper: "investigation_scene_map_03",
      destination: "kagami_review_room",
      next: "scene_5",
    },
    {
      wrapper: "investigation_scene_map_04",
      destination: "kichijoji_shopping_street",
      next: "scene_6",
    },
    {
      wrapper: "investigation_scene_map_05",
      destination: "rain_bell_cafe",
      next: "investigation_scene_7",
    },
    {
      wrapper: "investigation_scene_map_06",
      destination: "outsourced_review_office",
      next: "investigation_scene_9",
    },
    {
      wrapper: "investigation_scene_map_07",
      destination: "kagami_review_room",
      next: "interrogation_scene_10",
    },
    {
      wrapper: "investigation_scene_map_08",
      destination: "rain_bell_cafe",
      next: "scene_11",
    },
    {
      wrapper: "investigation_scene_map_09",
      destination: "soma_detective_office",
      next: "scene_11_2",
    },
  ],
  // The Chapter 1 route plays in two tests: the first from the menu until
  // this gate's city map is pending, the second from there into Chapter 2.
  // In one test it passed 20 minutes on a slow container (click p50 about
  // 1s); this gate falls about halfway.
  chapter1SecondHalfWrapper: "investigation_scene_map_05",
  // Chapter 2's first authored scene: the opening test starts here so the
  // four linear Beats 0-3 scenes stay on the production route.
  chapter2Opening: { chapter: "chapter_2", scene: "scene_0" },
  // Chapter 2 travel wrappers in authored order. Wrapper file names restart
  // per chapter, so these reuse Chapter 1's ids; the journey matches the
  // chapter id too before crossing.
  chapter2MapGates: [
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_01",
      destination: "shibuya_glass_box_plaza",
      next: "investigation_scene_4",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_02",
      destination: "saegusa_stream_studio",
      next: "investigation_scene_5",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_03",
      destination: "kagami_review_room",
      next: "interrogation_scene_6",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_04",
      destination: "shibuya_plaza_overpass",
      next: "investigation_scene_8",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_05",
      destination: "shibuya_overpass_side_alley",
      next: "investigation_scene_10",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_06",
      destination: "shibuya_glass_box_plaza",
      next: "investigation_scene_12",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_07",
      destination: "shibuya_glass_box_plaza",
      next: "investigation_scene_14",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_08",
      destination: "mashiro_studio",
      next: "investigation_scene_16",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_09",
      destination: "hasumi_agency_office",
      next: "investigation_scene_17",
    },
    {
      chapter: "chapter_2",
      wrapper: "investigation_scene_map_10",
      destination: "kagami_review_room",
      next: "interrogation_scene_19",
    },
  ],
  // Every authored 推理 prompt on the production route, matched by its
  // question. The drain checks the chapter, scene and visible options against
  // the entry and clicks only `answer`; a prompt with no entry fails the run.
  // Coupling point when authoring adds, rewords or re-answers a prompt.
  deductionAnswers: [
    {
      chapter: "chapter_2",
      scene: "investigation_scene_12",
      question: "柚木那一晚看見的「不像人在動」，最可能是什麼？",
      options: [
        "那塊照她坐姿裁的板子",
        "累到睡著的真白",
        "活動方找來的替身",
        "玻璃上映出來的直播牆",
      ],
      answer: "那塊照她坐姿裁的板子",
    },
    {
      chapter: "chapter_2",
      scene: "investigation_scene_14",
      question:
        "申請寫的是投影設備校準，設備商卻沒有派人。這十五分鐘的通行碼，那一晚最可能被拿來做什麼？",
      options: [
        "讓設備商校準投影機",
        "讓設備商的人進大樓取器材",
        "讓人從後場通道走進大樓的服務核心",
      ],
      answer: "讓人從後場通道走進大樓的服務核心",
    },
    {
      chapter: "chapter_2",
      scene: "investigation_scene_16",
      question:
        "網路上說，這是火災當晚唯一的逃生影像。完整頁最下面那三行小字，說的其實是什麼？",
      options: [
        "火災當晚，研究所監視器拍下的原始畫面",
        "火災後，依證詞與平面圖製作的官方重演",
        "網友把幾段新聞畫面剪在一起的合成影片",
      ],
      answer: "火災後，依證詞與平面圖製作的官方重演",
    },
    {
      chapter: "chapter_2",
      scene: "investigation_scene_16",
      question:
        "蓮見確實想取消青葉企劃。對照雲端和行程表，這件事最可能說明什麼？",
      options: [
        "有人要他讓青葉的事不被提起",
        "他取消的不只青葉；凡是不經過他的題目、行程和發言，他都想取消",
        "真白查到了青葉的祕密，他非阻止不可",
      ],
      answer: "他取消的不只青葉；凡是不經過他的題目、行程和發言，他都想取消",
    },
    {
      chapter: "chapter_2",
      scene: "investigation_scene_17",
      question:
        "系統只把通行碼發到送出申請的帳號。那一晚打開 M-03 的那組碼，最可能是從誰手上出去的？",
      options: ["設備商的技術員", "活動製作的人", "送出申請的經紀窗口——蓮見"],
      answer: "送出申請的經紀窗口——蓮見",
    },
  ],
  // The Chapter 2 gates route plays in one test per leg so each stays under
  // the per-test WDIO timeout (wdio.conf.ts). Each wrapper here starts a leg:
  // the leg before it stops when that gate's city map is pending, and its own
  // test starts there. On a slow container (click p50 about 1.2s) the old
  // map_01-map_04 and map_04-map_06 legs took 17-18 of the 20 minutes, so
  // they split at map_02 and map_05; the Beat 9A and 9B legs took 12-15
  // minutes each, so each keeps its own leg. The final hearing (map_10) is
  // one long Interrogation scene, so it keeps its own leg too.
  chapter2LegStartWrappers: [
    "investigation_scene_map_02",
    "investigation_scene_map_04",
    "investigation_scene_map_05",
    "investigation_scene_map_06",
    "investigation_scene_map_07",
    "investigation_scene_map_08",
    "investigation_scene_map_10",
  ],
  // HPA-831 evidence-image compositor + topic-focus proofs: the DOM
  // selectors shared by the acquisition-popup and Case File reopen paths
  // (success and failure), the keyboard focus control, and the two
  // authored records reported as empty black frames.
  advanceButtonSelector: ".advance-button",
  acquisitionVisualSelector: ".acquisition-card .visual",
  acquisitionEvidenceImageSelector: ".acquisition-card img.evidence-image",
  caseFileRecordImageSelector: "img.case-file-record-image",
  hpa831CaseFileRecords: [
    {
      id: "cctv_screenshot",
      assetId: "evidence.cctv_screenshot",
      name: "閉店監視器截圖",
    },
    {
      id: "timecard_record",
      assetId: "evidence.timecard_record",
      name: "三宅打卡紀錄",
    },
  ],
  // The doorlock record the compositor gate crops as the flat-art
  // comparison case alongside the two black-frame records.
  doorlockComparisonRecord: {
    id: "doorlock_summary_timetable",
    assetId: "evidence.doorlock_summary_timetable",
  },
  // HPA-831 commission -> scene_2 -> map focus segment: every production
  // selector the focus probes, the topic trajectory recorder, the rendered
  // surface wait, and the popup key-acknowledge touch. The src/lib/e2e
  // functions take these as parameters — production code imports them, so
  // they cannot import this file back.
  logButtonSelector: ".log-button",
  characterTargetSelector: ".character-target",
  // InvestigationSceneSurface: a sprite character's button renders its name
  // alone until the portrait asset resolves; the loaded portrait lives inside
  // the CrossfadeImage preview.
  investigationCharacter: {
    preview: ".character-preview-crop",
    portrait: ".character-preview-crop img.visible",
    loading: ".portrait-loading",
  },
  topicPopoverButtonSelector: ".topic-popover button",
  topicActionButtonSelector: ".topic-actions button",
  portraitImageSelector: "img.portrait",
  gameplayRootAttribute: "data-gameplay-root",
  acquisitionCardSelector: ".acquisition-card",
  acquisitionContinueLabel: "CONTINUE",
  // The surface DialogueBox paints each DialogueItem kind into; consumed
  // by renderedItemSurface in src/lib/e2e/journey-enter-drain.ts.
  dialogueItemSurfaceSelectors: {
    line: "p.text-line",
    action: "p.text-action",
    prompt: "p.text-prompt",
    sceneTag: "p.text-scene",
  },
  unicodeSave: {
    unicodeName: "雨の証拠 🕵🏽‍♀️ é",
    compositeSceneId: "investigation_scene_7",
    compositeSublocation: "後場門口",
    compositeHotspot: "調查：止滑墊與半乾水痕",
    acquisitionTitles: ["雨宮匿名訊息縮圖", "地板雨水乾燥圖"],
    interrogationSceneId: "interrogation_scene_4",
    interrogationEntryDialogue: "他從進來就一直捏著那罐東西",
    interrogationQuestion: "二十二點五十六分左右在哪裡",
    challenge: "反駁",
    withdraw: "收回",
  },
  // InvestigationSceneSurface: aria-label={`${activeCharacter.name}詢問項目`}
  topicPopoverName: "早坂茜詢問項目",
  captureProof: {
    root: "[data-save-thumbnail-root]",
    probe: "[data-capture-proof]",
    refresh: "[data-capture-proof-refresh]",
    forceUnavailable: "[data-capture-proof-force-unavailable]",
    thumbnail: "[data-capture-proof-thumbnail]",
    sceneId: "scene_2",
    sceneEntryDialogue: "三宅蒼太的母親",
    preSwapDialogue: "我胃不好",
    leavingPortrait: "portraits/miyake_mother/standard.png",
    newestPortrait: "portraits/soma_ritsu/standard.png",
    recoveryPortraitDialogue: "他在店裡",
  },
} as const;

/** Dialogs use aria-labelledby (not aria-label). Match via heading text. */
export function dialogByHeading(heading: string): string {
  return `//div[@role="dialog"][.//h2[contains(normalize-space(.), "${heading}")]]`;
}

/** Descendant-matched focus owners the HPA-831 segment's probes admit as
 * narrow interactive controls (body and [data-gameplay-root] are matched by
 * exact identity only, never through this selector). Built from the same
 * anchors the journey uses so there is one coupling point; the src/lib/e2e
 * focus functions receive it as a parameter. */
export const EXPECTED_FOCUS_CONTROL_SELECTOR = [
  anchors.advanceButtonSelector,
  anchors.logButtonSelector,
  anchors.characterTargetSelector,
  anchors.topicPopoverButtonSelector,
  anchors.mapDestinationSelector,
  anchors.mapRegionSelector,
  anchors.mapOverviewSelector,
  anchors.gameMenuTriggerSelector,
].join(",");
