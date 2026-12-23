import assert from "node:assert/strict";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { compile, formatErrors } from "./compile-scenes/orchestrator";
import { enrichScenesWithAssets } from "./compile-scenes/assets/enrich";
import type { AssetConfig } from "./compile-scenes/assets/config";
import { parseChapter } from "./compile-scenes/parser-chapter";
import { parseAnalysisScene } from "./compile-scenes/parser-analysis";
import { parseInterrogationScene } from "./compile-scenes/parser-interrogation";
import { parseInvestigationScene } from "./compile-scenes/parser-investigation";
import { parseLinearScene } from "./compile-scenes/parser-linear";
import { buildSaveContentManifest } from "./compile-scenes/save-content-manifest";
import type { SceneRecord } from "./compile-scenes/validator";

const VALID_STORY_CATALOG = readFileSync(
  resolve("packages/scripts/__fixtures__/story_catalog/valid/story_catalog.md"),
  "utf-8",
).replace(/\n## Source Groups[\s\S]*$/, "");

const SINGLETON_SOURCE_GROUP_CATALOG = `# Story Catalog

## Source Groups

### Source Group: Program export {#program_export}
- **Summary:** Records derived from the same program export.
`;

const DUPLICATE_SOURCE_GROUP_CATALOG = `# Story Catalog

## Source Groups

### Source Group: First program export {#program_export}
- **Summary:** First definition of the source group.

### Source Group: Second program export {#program_export}
- **Summary:** Duplicate definition of the source group.
`;

const NEUTRAL_CASE_RECORD_PROVENANCE = {
  sourceKind: "unspecified",
  representationLayer: "none",
  proceduralStatus: "unspecified",
  completeness: "unspecified",
  confidence: "unspecified",
  sourceGroupId: null,
  sourceLabel: null,
  proofCapabilities: [],
  supersedesRecordId: null,
};

const HPA_257_DIAGNOSTIC_CODES = new Set([
  "positiveSelfReference",
  "positiveDependencyCycle",
  "requiredContentUnreachable",
  "mandatoryAuthorizationUnreachable",
  "storyRevealBatchAlwaysInvalid",
  "storyRevealBatchOrderDependent",
  "primaryObjectiveTransitionAlwaysInvalid",
  "primaryObjectiveOrderingNotExhaustive",
  "optionalContentUnreachable",
]);

function hpa257DiagnosticCodes(
  diagnostics: ReadonlyArray<{ code: string }>,
): string[] {
  return diagnostics
    .filter((diagnostic) => HPA_257_DIAGNOSTIC_CODES.has(diagnostic.code))
    .map((diagnostic) => diagnostic.code);
}

function annotateCoffeeWithSourceGroup(sourceRoot: string): void {
  const scenePath = resolve(sourceRoot, "chapter_1/investigation_scene_1.md");
  const original = readFileSync(scenePath, "utf-8");
  writeFileSync(
    scenePath,
    original.replace(
      "- **Source Sublocation:** main_hall",
      `- **Source Sublocation:** main_hall
- **Source Kind:** digital
- **Representation Layer:** summary
- **Procedural Status:** reacquired
- **Completeness:** complete
- **Confidence:** corroborated
- **Source Group:** program_export
- **Source Label:** Main hall program export
- **Proof Capabilities:** [procedure, time]`,
    ),
  );
}

describe("production Chapter 1 authoring", () => {
  it("gives every manifested scene an authored player recap", () => {
    const chapterDir = "docs/stories_plan/chapter_1";
    const chapterFile = `${chapterDir}/chapter.md`;
    const chapter = parseChapter(
      readFileSync(chapterFile, "utf-8"),
      "chapter_1/chapter.md",
      "chapter_1",
    );
    if (!chapter.ok) throw new Error(formatErrors([chapter.error]));

    const missingSummaryFiles = chapter.value.sceneFiles.filter((sceneFile) => {
      const sourceFile = `chapter_1/${sceneFile}`;
      const source = readFileSync(resolve(chapterDir, sceneFile), "utf-8");
      const id = sceneFile.replace(/\.md$/, "");
      const parsed = sceneFile.startsWith("analysis_scene_")
        ? parseAnalysisScene(source, sourceFile, id)
        : sceneFile.startsWith("investigation_scene_")
          ? parseInvestigationScene(source, sourceFile, id)
          : sceneFile.startsWith("interrogation_scene_")
            ? parseInterrogationScene(source, sourceFile, id)
            : parseLinearScene(source, sourceFile, id);
      if (!parsed.ok) throw new Error(formatErrors([parsed.error]));
      return (
        parsed.value.kind !== "analysisScene" && !parsed.value.summaryAuthored
      );
    });

    expect(
      missingSummaryFiles,
      `Chapter 1 scenes missing authored player recap copy: ${missingSummaryFiles.join(", ")}`,
    ).toEqual([]);
  });
});

describe("compile (end-to-end against valid fixture)", () => {
  it("rejects a practice card without an immediate predecessor binding", () => {
    // Break caught: a practice source must not become a free-floating analysis
    // card; without a matching `practice:` marker on the immediately preceding
    // investigation scene it could bypass the tutorial boundary and appear in
    // unrelated analysis scenes.
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "scene-practice-source-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "scene-practice-output-"));
    try {
      const chapterDir = resolve(sourceRoot, "chapter_1");
      mkdirSync(chapterDir, { recursive: true });
      writeFileSync(
        resolve(chapterDir, "chapter.md"),
        [
          "# Chapter 1: 練習欄驗收",
          "",
          "**Summary:** 練習欄必須有緊鄰的前置教學場景標記。",
          "",
          "## Scenes",
          "",
          "1. analysis_scene_p1_5.md",
        ].join("\n"),
      );
      writeFileSync(
        resolve(chapterDir, "analysis_scene_p1_5.md"),
        [
          "# Scene 1.5: 練習欄",
          "",
          "- **Summary:** 這張卡必須由緊鄰的前置教學場景標記綁定。",
          "",
          "## Intro",
          "",
          "**相馬律**：先把手上的練習資料放好。",
          "",
          "## Board: 重印時間 {#p1_reprint_time_board}",
          "",
          "- **Kind:** classify",
          "- **Prompt:** 將練習卡放進正確結論。",
          "- **Reveals:** []",
          "- **Incomplete Feedback:** 還沒有完成。",
          "- **Incorrect Feedback:** 這樣還不對。",
          "",
          "### Card: 重印收據 {#receipt}",
          "",
          "- **Source:** practice:p1_receipt_reprint",
          "- **Summary:** 這張收據帶有重印標記。",
          "",
          "### Group: 重印時間 {#reprint_time}",
          "",
          "- **Description:** 收據記的是重印時間。",
          "- **Accepted Cards:** [receipt]",
          "",
          "### Result Dialogue",
          "",
          "**相馬律**：這張卡不該憑空出現。",
          "",
          "## Outro",
          "",
          "**相馬律**：先回去調查。",
        ].join("\n"),
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result).toMatchObject({ ok: false });
      if (result.ok) return;
      expect(result.errors.map((error) => error.code)).toContain(
        "practiceCardSourceUnbound",
      );
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("compiles the valid fixture without errors and emits expected files", () => {
    const outRoot = mkdtempSync(resolve(tmpdir(), "scene-compile-"));
    try {
      const result = compile({
        sourceRoot: "packages/scripts/__fixtures__/valid",
        outputRoot: outRoot,
      });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }
      expect(result.chaptersCompiled).toBe(1);
      expect(result.scenesCompiled).toBe(2);

      const idx = JSON.parse(
        readFileSync(resolve(outRoot, "chapters.json"), "utf-8"),
      );
      expect(idx.chapters).toHaveLength(1);
      expect(idx.chapters[0].id).toBe("chapter_1");
      expect(idx.chapters[0].scenes).toEqual([
        { type: "linear", file: "chapter_1/scene_0.json" },
        { type: "investigation", file: "chapter_1/investigation_scene_1.json" },
      ]);

      const linear = JSON.parse(
        readFileSync(resolve(outRoot, "chapter_1/scene_0.json"), "utf-8"),
      );
      expect(linear.type).toBe("linear");
      expect(linear.queue.length).toBeGreaterThan(0);

      const investigation = JSON.parse(
        readFileSync(
          resolve(outRoot, "chapter_1/investigation_scene_1.json"),
          "utf-8",
        ),
      );
      expect(investigation.type).toBe("investigation");
      expect(investigation.sublocations).toHaveLength(2);
      expect(investigation.outro.unlock).not.toBe("auto");
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("fails with noChaptersFound when source root has no chapter directories", () => {
    const emptyDir = mkdtempSync(resolve(tmpdir(), "scene-compile-empty-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "scene-compile-empty-out-"));
    try {
      const result = compile({ sourceRoot: emptyDir, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]!.code).toBe("noChaptersFound");
    } finally {
      rmSync(emptyDir, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("compiles interrogation scenes into the chapter output", () => {
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-interrogation-"),
    );
    const readJson = (path: string) =>
      JSON.parse(readFileSync(resolve(outRoot, path), "utf-8"));
    try {
      const result = compile({
        sourceRoot: "packages/scripts/__fixtures__/valid_interrogation",
        outputRoot: outRoot,
      });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }

      expect(readJson("chapters.json").chapters[0].scenes[1]).toEqual({
        type: "interrogation",
        file: "chapter_1/interrogation_scene_1.json",
      });
      const interrogation = readJson("chapter_1/interrogation_scene_1.json");
      expect(interrogation.type).toBe("interrogation");
      expect(
        interrogation.phases.map((phase: { kind: string }) => phase.kind),
      ).toEqual(["inquiry"]);
      expect(
        interrogation.phases[0].questions.map(
          (question: { id: string }) => question.id,
        ),
      ).toEqual(["entered_storage", "beans_follow_up"]);
      const enteredStorage = interrogation.phases[0].questions[0];
      expect(
        enteredStorage.testimony.lines.map((line: { id: string }) => line.id),
      ).toEqual(["l_beans", "l_cleaning"]);
      const cleaningLine = enteredStorage.testimony.lines[1];
      expect(cleaningLine.contradiction).toEqual({
        kind: "evidence",
        id: "coffee_machine_cleaning_log",
      });
      expect(cleaningLine.challenge.length).toBeGreaterThan(0);
      expect(cleaningLine.onCorrect.length).toBeGreaterThan(0);
      expect(cleaningLine.onWrongEvidence.length).toBeGreaterThan(0);
      expect(cleaningLine.reveals).toContainEqual({
        kind: "statement",
        id: "kagami_timeline_inconsistent",
      });
      expect(enteredStorage.testimony.loopPrompt.length).toBeGreaterThan(0);
      expect(enteredStorage.testimony.wrongReply.length).toBeGreaterThan(0);
      const beansFollowUp = interrogation.phases[0].questions[1];
      expect(beansFollowUp.testimony.loopPrompt).toEqual([]);
      expect(beansFollowUp.testimony.wrongReply).toEqual([]);
      expect(
        interrogation.evidenceManifest.map((e: { id: string }) => e.id),
      ).toEqual(["coffee_machine_cleaning_log"]);
      expect(
        interrogation.statementManifest.map((s: { id: string }) => s.id),
      ).toEqual([
        "wakatsuki_entered_for_beans",
        "kagami_timeline_inconsistent",
      ]);
      expect(interrogation.outro).toMatchObject({ unlock: "auto" });
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("emits HPA-257 expressions and ordered story targets without reshaping them", () => {
    const outRoot = mkdtempSync(resolve(tmpdir(), "scene-compile-hpa-257-"));
    const readJson = (path: string) =>
      JSON.parse(readFileSync(resolve(outRoot, path), "utf-8"));
    try {
      const result = compile({
        sourceRoot: "packages/scripts/__fixtures__/hpa_257_valid",
        outputRoot: outRoot,
      });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }

      const investigation = readJson("chapter_1/investigation_scene_1.json");
      expect(investigation.sublocations[0].hotspots[0].unlock).toEqual({
        op: "at_least",
        count: 2,
        conditions: [
          { predicate: "fact_asserted", id: "door_conflict" },
          { predicate: "objective_completed", id: "prepare_request" },
        ],
      });
      expect(investigation.sublocations[0].hotspots[0].reveals).toEqual([
        { kind: "revealQuestion", questionId: "who_entered" },
        {
          kind: "resolveQuestion",
          questionId: "who_entered",
          factId: "door_conflict",
        },
        { kind: "revealObjective", objectiveId: "verify_alibi" },
        { kind: "completeObjective", objectiveId: "verify_alibi" },
        {
          kind: "setPrimaryObjective",
          completeCurrent: true,
          nextObjectiveId: null,
        },
      ]);
      expect(investigation.sublocations[0].hotspots[0].reveals).toContainEqual({
        kind: "setPrimaryObjective",
        completeCurrent: true,
        nextObjectiveId: null,
      });
      expect(investigation.sublocations[0].hotspots[1].unlock).toEqual({
        op: "at_least",
        count: 2,
        conditions: [
          { predicate: "question_resolved", id: "who_entered" },
          {
            op: "at_least",
            count: 1,
            conditions: [
              { predicate: "fact_asserted", id: "door_conflict" },
              {
                predicate: "objective_completed",
                id: "prepare_request",
              },
            ],
          },
        ],
      });

      const interrogation = readJson("chapter_1/interrogation_scene_1.json");
      expect(interrogation.phases[0].unlock).toEqual({
        op: "at_least",
        count: 2,
        conditions: [
          { predicate: "question_resolved", id: "who_entered" },
          {
            op: "at_least",
            count: 1,
            conditions: [
              {
                predicate: "objective_completed",
                id: "prepare_request",
              },
              {
                predicate: "authorization_granted",
                id: "narrow_export",
              },
            ],
          },
        ],
      });
      expect(interrogation.phases[0].reveals).toEqual([
        { kind: "revealQuestion", questionId: "who_entered" },
        { kind: "revealObjective", objectiveId: "verify_alibi" },
        { kind: "completeObjective", objectiveId: "verify_alibi" },
        {
          kind: "setPrimaryObjective",
          completeCurrent: true,
          nextObjectiveId: "present_request",
        },
      ]);
      expect(interrogation.phases[0].questions[0].unlock).toEqual({
        predicate: "fact_asserted",
        id: "door_conflict",
      });
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("compiles manifest-owned analysis scenes into normalized output, catalog refs, and the content revision", () => {
    // Break caught: analysis definitions could validate in isolation while
    // production manifests still reject the files or omit their JSON from
    // the chapter bundle and save-content hash.
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-analysis-source-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-analysis-out-"),
    );
    const readJson = (path: string) =>
      JSON.parse(readFileSync(resolve(outRoot, path), "utf-8"));
    const firstAnalysis = [
      "# Scene 1: 證據分析",
      "- **Summary:** 將已取得的材料整理成可驗證的結論。",
      "",
      "## Intro",
      "",
      "**相馬律**：先把手上的材料排好。",
      "",
      "## Board: 材料分類 {#classify_board}",
      "",
      "- **Kind:** classify",
      "- **Prompt:** 將卡片放入正確分類。",
      "- **Reveals:** []",
      "- **Incomplete Feedback:** 還有卡片沒有分類。",
      "- **Incorrect Feedback:** 這個分類不對。",
      "",
      "### Card: 熱咖啡 {#coffee_card}",
      "",
      "- **Source:** evidence:coffee",
      "- **Summary:** 杯中的咖啡仍然溫熱。",
      "",
      "### Group: 時間線 {#timeline_group}",
      "",
      "- **Description:** 可用來判斷事件順序的材料。",
      "- **Accepted Cards:** [coffee_card]",
      "",
      "### Result Dialogue",
      "",
      "**相馬律**：分類完成。",
      "",
      "## Board: 發現順序 {#order_board}",
      "",
      "- **Kind:** order",
      "- **Prompt:** 將卡片排成正確順序。",
      "- **Reveals:** []",
      "- **Incomplete Feedback:** 順序還沒有完成。",
      "- **Incorrect Feedback:** 這個順序不對。",
      "- **Accepted Order:** [coffee_card]",
      "- **Fixed Anchors:** [coffee_card@1]",
      "",
      "### Card: 熱咖啡 {#coffee_card}",
      "",
      "- **Source:** evidence:coffee",
      "- **Summary:** 杯中的咖啡仍然溫熱。",
      "",
      "### Result Dialogue",
      "",
      "**相馬律**：順序完成。",
      "",
      "## Board: 關鍵材料 {#threshold_board}",
      "",
      "- **Kind:** threshold",
      "- **Prompt:** 選出足以支持結論的材料。",
      "- **Reveals:** []",
      "- **Incomplete Feedback:** 還需要更多材料。",
      "- **Incorrect Feedback:** 這些材料不足以支持結論。",
      "- **Eligible Cards:** [coffee_card]",
      "- **Minimum Selected:** 1",
      "- **Minimum Distinct Source Groups:** 0",
      "- **Required Proof Capabilities:** []",
      "- **Allowed Procedural Statuses:** [unspecified]",
      "- **Require Source Group:** false",
      "",
      "### Card: 熱咖啡 {#coffee_card}",
      "",
      "- **Source:** evidence:coffee",
      "- **Summary:** 杯中的咖啡仍然溫熱。",
      "",
      "### Result Dialogue",
      "",
      "**相馬律**：材料足夠。",
      "",
      "## Outro",
      "",
      "**相馬律**：下一步可以驗證時間線。",
    ].join("\n");
    const laterAnalysis = [
      "# Scene 1: 後續分析",
      "- **Summary:** 以前一塊分析板的結果確認下一項推論。",
      "",
      "## Intro",
      "",
      "**相馬律**：前一項結論已經成立。",
      "",
      "## Board: 後續分類 {#later_board}",
      "",
      "- **Kind:** classify",
      "- **Prompt:** 再確認一次材料分類。",
      "- **Unlock:** analysis_board:chapter_1@analysis_scene_1@classify_board completed",
      "- **Reveals:** []",
      "- **Incomplete Feedback:** 還沒有完成分類。",
      "- **Incorrect Feedback:** 分類不正確。",
      "",
      "### Card: 熱咖啡 {#coffee_card}",
      "",
      "- **Source:** evidence:coffee",
      "- **Summary:** 杯中的咖啡仍然溫熱。",
      "",
      "### Group: 時間線 {#timeline_group}",
      "",
      "- **Description:** 可用來判斷事件順序的材料。",
      "- **Accepted Cards:** [coffee_card]",
      "",
      "### Result Dialogue",
      "",
      "**相馬律**：後續分類完成。",
      "",
      "## Outro",
      "",
      "**相馬律**：推論可以繼續。",
    ].join("\n");

    try {
      cpSync("packages/scripts/__fixtures__/valid", sourceRoot, {
        recursive: true,
      });
      const chapterRoot = resolve(sourceRoot, "chapter_1");
      writeFileSync(
        resolve(chapterRoot, "chapter.md"),
        [
          "# Chapter 1: 測試章節",
          "",
          "**Summary:** 一個用來驗證分析場景整合的最小章節。",
          "",
          "## Scenes",
          "",
          "1. scene_0.md",
          "2. investigation_scene_1.md",
          "3. analysis_scene_1.md",
          "4. analysis_scene_2.md",
          "",
        ].join("\n"),
      );
      writeFileSync(resolve(chapterRoot, "analysis_scene_1.md"), firstAnalysis);
      writeFileSync(resolve(chapterRoot, "analysis_scene_2.md"), laterAnalysis);

      const first = compile({ sourceRoot, outputRoot: outRoot });
      if (!first.ok) throw new Error(formatErrors(first.errors));

      expect(first.scenesCompiled).toBe(4);
      expect(readJson("chapters.json").chapters[0].scenes).toEqual([
        { type: "linear", file: "chapter_1/scene_0.json" },
        {
          type: "investigation",
          file: "chapter_1/investigation_scene_1.json",
        },
        { type: "analysis", file: "chapter_1/analysis_scene_1.json" },
        { type: "analysis", file: "chapter_1/analysis_scene_2.json" },
      ]);

      const analysis = readJson("chapter_1/analysis_scene_1.json");
      expect(analysis).toMatchObject({
        type: "analysis",
        id: "analysis_scene_1",
        title: "證據分析",
        summary: "將已取得的材料整理成可驗證的結論。",
        assetRefs: [],
        boards: [
          {
            kind: "classify",
            common: {
              id: "classify_board",
            },
            groups: [
              {
                id: "timeline_group",
                label: "時間線",
                description: "可用來判斷事件順序的材料。",
              },
            ],
            acceptedGroupByCard: { coffee_card: "timeline_group" },
          },
          {
            kind: "order",
            common: {
              id: "order_board",
            },
            acceptedOrder: ["coffee_card"],
            fixedAnchors: [{ cardId: "coffee_card", position: 1 }],
          },
          {
            kind: "threshold",
            common: {
              id: "threshold_board",
            },
            minimumSelected: 1,
            acceptedSelections: [["coffee_card"]],
          },
        ],
      });
      expect(
        analysis.boards.map(
          (board: { common: { id: string } }) => board.common.id,
        ),
      ).toEqual(["classify_board", "order_board", "threshold_board"]);
      expect(analysis.boards[0].groups[0]).not.toHaveProperty("acceptedCards");
      expect(analysis.boards[2]).not.toHaveProperty(
        "minimumDistinctSourceGroups",
      );
      expect(analysis.boards[2]).not.toHaveProperty(
        "requiredProofCapabilities",
      );

      const catalog = readJson("story_catalog.json");
      expect(catalog.analysisScenes).toEqual([
        { chapterId: "chapter_1", sceneId: "analysis_scene_1" },
        { chapterId: "chapter_1", sceneId: "analysis_scene_2" },
      ]);
      expect(catalog.analysisBoards).toEqual([
        {
          chapterId: "chapter_1",
          sceneId: "analysis_scene_1",
          boardId: "classify_board",
        },
        {
          chapterId: "chapter_1",
          sceneId: "analysis_scene_1",
          boardId: "order_board",
        },
        {
          chapterId: "chapter_1",
          sceneId: "analysis_scene_1",
          boardId: "threshold_board",
        },
        {
          chapterId: "chapter_1",
          sceneId: "analysis_scene_2",
          boardId: "later_board",
        },
      ]);

      const firstRevision = readJson(
        "save_content_manifest.json",
      ).contentRevision;
      writeFileSync(
        resolve(chapterRoot, "analysis_scene_1.md"),
        firstAnalysis.replace("分類完成。", "分類完成（修訂）。"),
      );
      const changed = compile({ sourceRoot, outputRoot: outRoot });
      if (!changed.ok) throw new Error(formatErrors(changed.errors));
      expect(readJson("save_content_manifest.json").contentRevision).not.toBe(
        firstRevision,
      );
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("compiles the complete analysis Chapter 1 corpus through qualified progression", () => {
    // Break caught: without analysis reachability nodes, the later mandatory
    // hotspot cannot satisfy its qualified analysis-scene prerequisite even
    // though every board card has a real prior acquisition path.
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-analysis-chapter-1-"),
    );
    const readJson = (path: string) =>
      JSON.parse(readFileSync(resolve(outRoot, path), "utf-8"));
    try {
      const result = compile({
        sourceRoot: "packages/scripts/__fixtures__/analysis-chapter-1",
        outputRoot: outRoot,
      });
      if (!result.ok) throw new Error(formatErrors(result.errors));

      expect(result.scenesCompiled).toBe(3);
      expect(readJson("chapters.json").chapters[0].scenes).toEqual([
        {
          type: "investigation",
          file: "chapter_1/investigation_scene_1.json",
        },
        { type: "analysis", file: "chapter_1/analysis_scene_8_5.json" },
        {
          type: "investigation",
          file: "chapter_1/investigation_scene_2.json",
        },
      ]);

      const analysis = readJson("chapter_1/analysis_scene_8_5.json");
      expect(
        analysis.boards.map(
          (board: { common: { id: string } }) => board.common.id,
        ),
      ).toEqual([
        "evidence_packages",
        "local_event_sequence",
        "narrow_request_basis",
      ]);
      expect(analysis.boards[0].acceptedGroupByCard).toEqual({
        miyake_call: "miyake_small_lies",
        l_corridor_replay: "earlier_third_party",
        external_credential_event: "earlier_third_party",
      });
      expect(analysis.boards[1]).toMatchObject({
        acceptedOrder: ["event_1841", "event_1842", "event_1843", "event_1844"],
        fixedAnchors: [{ cardId: "event_1841", position: 1 }],
      });
      expect(analysis.boards[2]).toMatchObject({
        minimumSelected: 2,
        acceptedSelections: [
          ["lock_sequence", "manager_timing"],
          ["lock_sequence", "manager_timing", "phone_notification"],
          ["lock_sequence", "phone_notification"],
        ],
      });

      expect(readJson("story_catalog.json").analysisScenes).toEqual([
        { chapterId: "chapter_1", sceneId: "analysis_scene_8_5" },
      ]);
      expect(readJson("story_catalog.json").analysisBoards).toEqual([
        {
          chapterId: "chapter_1",
          sceneId: "analysis_scene_8_5",
          boardId: "evidence_packages",
        },
        {
          chapterId: "chapter_1",
          sceneId: "analysis_scene_8_5",
          boardId: "local_event_sequence",
        },
        {
          chapterId: "chapter_1",
          sceneId: "analysis_scene_8_5",
          boardId: "narrow_request_basis",
        },
      ]);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it.each([
    {
      name: "first_manifest_analysis_unobtainable_card_source",
      mutate(sourceRoot: string) {
        replaceFixtureText(
          sourceRoot,
          "chapter_1/chapter.md",
          [
            "1. investigation_scene_1.md",
            "2. analysis_scene_8_5.md",
            "3. investigation_scene_2.md",
          ].join("\n"),
          [
            "1. analysis_scene_8_5.md",
            "2. investigation_scene_1.md",
            "3. investigation_scene_2.md",
          ].join("\n"),
        );
        // Keep the displayed evidence definitions valid, but make their only
        // reveal producer follow the first manifest analysis scene.
        replaceFixtureTail(
          sourceRoot,
          "chapter_1/analysis_scene_8_5.md",
          "## Board: 本機事件順序 {#local_event_sequence}",
          [
            "## Outro",
            "",
            "**相馬律**：我們只證明了第三者存在。下一步才是把那個空位填上。",
            "",
          ].join("\n"),
        );
        replaceFixtureText(
          sourceRoot,
          "chapter_1/investigation_scene_1.md",
          "- **Reveals:** [evidence:miyake_call_record, evidence:l_corridor_replay, evidence:external_credential_event, evidence:event_1841, evidence:event_1842, evidence:event_1843, evidence:event_1844, evidence:lock_sequence, evidence:phone_notification, statement:manager_timing]",
          "- **Reveals:** []",
        );
      },
      expected: [
        {
          code: "requiredContentUnreachable",
          sourceFile: "chapter_1/analysis_scene_8_5.md",
          line: 11,
        },
      ],
    },
    {
      name: "analysis_output_unreachable",
      mutate(sourceRoot: string) {
        replaceFixtureText(
          sourceRoot,
          "chapter_1/analysis_scene_8_5.md",
          "- **Unlock:** analysis_board:chapter_1@analysis_scene_8_5@local_event_sequence completed",
          "- **Unlock:** fact:blocked_analysis_output asserted",
        );
        replaceFixtureText(
          sourceRoot,
          "story_catalog.md",
          "## Objectives",
          [
            "### Fact: 被阻斷的分析輸出 {#blocked_analysis_output}",
            "",
            "- **Summary:** 此命題沒有任何可達的產生者。",
            "- **Details:** 用來驗證分析輸出沒有被固定點虛構出來。",
            "- **Category:** fixture",
            "",
            "## Objectives",
          ].join("\n"),
        );
        replaceFixtureText(
          sourceRoot,
          "chapter_1/investigation_scene_2.md",
          "analysis_scene:chapter_1@analysis_scene_8_5 completed",
          "fact:two_independent_lock_contradictions_identified asserted",
        );
      },
      expected: [
        {
          code: "requiredContentUnreachable",
          sourceFile: "chapter_1/investigation_scene_2.md",
          line: 17,
        },
      ],
    },
    {
      name: "analysis_card_source_unobtainable",
      mutate(sourceRoot: string) {
        replaceFixtureText(
          sourceRoot,
          "chapter_1/investigation_scene_1.md",
          "evidence:lock_sequence, evidence:phone_notification, statement:manager_timing",
          "evidence:lock_sequence, statement:manager_timing",
        );
      },
      expected: [
        {
          code: "requiredContentUnreachable",
          sourceFile: "chapter_1/analysis_scene_8_5.md",
          line: 86,
        },
        {
          code: "requiredContentUnreachable",
          sourceFile: "chapter_1/investigation_scene_2.md",
          line: 17,
        },
      ],
    },
    {
      name: "analysis_statement_source_unobtainable",
      mutate(sourceRoot: string) {
        replaceFixtureText(
          sourceRoot,
          "chapter_1/investigation_scene_1.md",
          "evidence:phone_notification, statement:manager_timing",
          "evidence:phone_notification",
        );
      },
      expected: [
        {
          code: "requiredContentUnreachable",
          sourceFile: "chapter_1/analysis_scene_8_5.md",
          line: 86,
        },
        {
          code: "requiredContentUnreachable",
          sourceFile: "chapter_1/investigation_scene_2.md",
          line: 17,
        },
      ],
    },
    {
      name: "analysis_board_self_reference",
      mutate(sourceRoot: string) {
        replaceFixtureText(
          sourceRoot,
          "chapter_1/analysis_scene_8_5.md",
          "- **Prompt:** 把每張卡放進它真正支持的命題。\n- **Reveals:**",
          "- **Prompt:** 把每張卡放進它真正支持的命題。\n- **Unlock:** analysis_board:chapter_1@analysis_scene_8_5@evidence_packages completed\n- **Reveals:**",
        );
      },
      expected: [
        {
          code: "positiveSelfReference",
          sourceFile: "chapter_1/analysis_scene_8_5.md",
          line: 11,
        },
      ],
    },
    {
      name: "analysis_board_positive_cycle",
      mutate(sourceRoot: string) {
        replaceFixtureText(
          sourceRoot,
          "chapter_1/analysis_scene_8_5.md",
          "- **Prompt:** 把每張卡放進它真正支持的命題。\n- **Reveals:**",
          "- **Prompt:** 把每張卡放進它真正支持的命題。\n- **Unlock:** analysis_board:chapter_1@analysis_scene_8_5@local_event_sequence completed\n- **Reveals:**",
        );
      },
      expected: [
        {
          code: "positiveDependencyCycle",
          sourceFile: "chapter_1/analysis_scene_8_5.md",
          line: 11,
        },
      ],
    },
  ])("reports $name through the real compiler", ({ mutate, expected }) => {
    // Break caught: analysis sources, outputs, and board prerequisites could
    // otherwise be validated structurally while bypassing HPA-257's fixed
    // point and source-located diagnostics.
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-analysis-reachability-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-analysis-reachability-out-"),
    );
    try {
      cpSync("packages/scripts/__fixtures__/analysis-chapter-1", sourceRoot, {
        recursive: true,
      });
      mutate(sourceRoot);
      const result = compile({ sourceRoot, outputRoot: outRoot });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      for (const diagnostic of expected) {
        expect(result.errors).toContainEqual(
          expect.objectContaining(diagnostic),
        );
      }
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("keeps absent qualified analysis registration rejected", () => {
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-absent-analysis-registration-"),
    );
    try {
      const result = compile({
        sourceRoot:
          "packages/scripts/__fixtures__/invalid/hpa_257_absent_analysis_registration",
        outputRoot: outRoot,
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors).toContainEqual(
        expect.objectContaining({ code: "unresolvedAnalysisPredicate" }),
      );
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("emits story asset manifest for an asset-enabled fixture", () => {
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-assets-scenes-"),
    );
    const assetOutRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-assets-manifest-"),
    );
    try {
      const result = compile({
        sourceRoot: "packages/scripts/__fixtures__/asset_enabled/stories_plan",
        outputRoot: outRoot,
        assetConfigRoot:
          "packages/scripts/__fixtures__/asset_enabled/assets/config",
        assetOutputRoot: assetOutRoot,
      });
      if (!result.ok)
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      expect(result.assetReport.enabled).toBe(true);
      expect(result.assetReport.requested.background).toBeGreaterThan(0);

      const manifest = JSON.parse(
        readFileSync(resolve(assetOutRoot, "manifest.json"), "utf-8"),
      );
      const report = JSON.parse(
        readFileSync(resolve(assetOutRoot, "report.json"), "utf-8"),
      );
      expect(manifest.enabled).toBe(true);
      expect(
        manifest.entries.some((entry: { assetId: string }) =>
          entry.assetId.startsWith("background."),
        ),
      ).toBe(true);
      expect(
        manifest.entries.some((entry: { assetId: string }) =>
          entry.assetId.startsWith("portrait."),
        ),
      ).toBe(true);
      expect(report).toEqual(result.assetReport);
      // No chapter in the fixture has a ja/ script folder, so the Japanese
      // manifest is written but lists no chapters, with nothing to warn about.
      expect(
        JSON.parse(
          readFileSync(
            resolve(assetOutRoot, "dialogue_locale.ja.json"),
            "utf-8",
          ),
        ),
      ).toEqual({ schemaVersion: 1, locale: "ja", chapters: [] });
      expect(result.localeWarnings).toEqual([]);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
      rmSync(assetOutRoot, { recursive: true, force: true });
    }
  });
});

function replaceFixtureText(
  sourceRoot: string,
  relativePath: string,
  before: string,
  after: string,
): void {
  const path = resolve(sourceRoot, relativePath);
  const source = normalizeFixtureLineEndings(readFileSync(path, "utf-8"));
  const normalizedBefore = normalizeFixtureLineEndings(before);
  if (!source.includes(normalizedBefore)) {
    throw new Error(`Fixture mutation target missing from ${relativePath}.`);
  }
  writeFileSync(
    path,
    source.replace(normalizedBefore, normalizeFixtureLineEndings(after)),
  );
}

function replaceFixtureTail(
  sourceRoot: string,
  relativePath: string,
  marker: string,
  replacement: string,
): void {
  const path = resolve(sourceRoot, relativePath);
  const source = normalizeFixtureLineEndings(readFileSync(path, "utf-8"));
  const markerIndex = source.indexOf(normalizeFixtureLineEndings(marker));
  if (markerIndex === -1) {
    throw new Error(`Fixture tail marker missing from ${relativePath}.`);
  }
  writeFileSync(
    path,
    source.slice(0, markerIndex) + normalizeFixtureLineEndings(replacement),
  );
}

function normalizeFixtureLineEndings(value: string): string {
  return value.replace(/\r\n/g, "\n");
}

describe("snapshot: valid fixture JSON output", () => {
  let outRoot: string;
  let chaptersJson: unknown;
  let linearJson: unknown;
  let investigationJson: unknown;

  beforeAll(() => {
    outRoot = mkdtempSync(resolve(tmpdir(), "scene-compile-snap-"));
    const result = compile({
      sourceRoot: "packages/scripts/__fixtures__/valid",
      outputRoot: outRoot,
    });
    if (!result.ok) throw new Error(formatErrors(result.errors));
    chaptersJson = JSON.parse(
      readFileSync(resolve(outRoot, "chapters.json"), "utf-8"),
    );
    linearJson = JSON.parse(
      readFileSync(resolve(outRoot, "chapter_1/scene_0.json"), "utf-8"),
    );
    investigationJson = JSON.parse(
      readFileSync(
        resolve(outRoot, "chapter_1/investigation_scene_1.json"),
        "utf-8",
      ),
    );
  });

  afterAll(() => {
    rmSync(outRoot, { recursive: true, force: true });
  });

  it("matches the chapters.json snapshot", () => {
    expect(chaptersJson).toMatchSnapshot();
  });
  it("matches the linear scene snapshot", () => {
    expect(linearJson).toMatchSnapshot();
  });
  it("matches the investigation scene snapshot", () => {
    expect(investigationJson).toMatchSnapshot();
  });
});

describe("invalid fixtures: each one fails with a specific error code", () => {
  const INVALID_ROOT = "packages/scripts/__fixtures__/invalid";
  const fixtures = readdirSync(INVALID_ROOT).filter((d) =>
    statSync(resolve(INVALID_ROOT, d)).isDirectory(),
  );

  for (const name of fixtures) {
    it(`fixture "${name}" produces the expected error`, () => {
      const sourceRoot = resolve(INVALID_ROOT, name);
      const expectedFile = resolve(sourceRoot, "expected-error.txt");
      if (!existsSync(expectedFile)) {
        throw new Error(`Fixture ${name} is missing expected-error.txt`);
      }
      const expectedSubstring = readFileSync(expectedFile, "utf-8").trim();
      const outRoot = mkdtempSync(
        resolve(tmpdir(), `scene-compile-bad-${name}-`),
      );
      try {
        const result = compile({ sourceRoot, outputRoot: outRoot });
        expect(result.ok).toBe(false);
        if (result.ok) return;
        const matched = result.errors.some(
          (e) =>
            e.code === expectedSubstring ||
            e.message.includes(expectedSubstring),
        );
        if (!matched) {
          throw new Error(
            `Fixture "${name}" did not produce expected error "${expectedSubstring}". Got:\n` +
              formatErrors(result.errors),
          );
        }
      } finally {
        rmSync(outRoot, { recursive: true, force: true });
      }
    });
  }

  it("reports the authored line number for each literal backtick", () => {
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-backtick-line-"),
    );
    try {
      const result = compile({
        sourceRoot: resolve(
          "packages/scripts/__fixtures__/invalid/investigation_scene_source_backtick",
        ),
        outputRoot: outRoot,
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      // The fixture's only backtick pair is on line 5 of the scene file; one
      // error per occurrence, each carrying its 1-based line.
      expect(
        result.errors
          .filter((e) => e.code === "sceneSourceBacktick")
          .map((e) => ({ line: e.line, sourceFile: e.sourceFile })),
      ).toEqual([
        {
          line: 5,
          sourceFile: expect.stringContaining(
            "chapter_1/investigation_scene_1.md",
          ),
        },
        {
          line: 5,
          sourceFile: expect.stringContaining(
            "chapter_1/investigation_scene_1.md",
          ),
        },
      ]);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
  it("gates backticks in chapter and story-catalog text but exempts agent-facing prompts", () => {
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-backtick-surface-"),
    );
    const writeFixture = (
      root: string,
      chapterTitle: string,
      catalogText: string | null,
      scenePromptLine: string | null,
    ) => {
      const chapterDir = resolve(root, "chapter_1");
      mkdirSync(chapterDir, { recursive: true });
      writeFileSync(
        resolve(chapterDir, "chapter.md"),
        `# Chapter 1: ${chapterTitle}\n\n**Summary:** Fixture summary.\n\n## Scenes\n\n1. scene_0.md\n`,
      );
      const prompt =
        scenePromptLine === null
          ? ""
          : `\n- **Background Prompt:** ${scenePromptLine}\n`;
      writeFileSync(
        resolve(chapterDir, "scene_0.md"),
        `# Scene 0: 測試\n\n## Body\n\n**相馬律**：測試對白。\n${prompt}`,
      );
      if (catalogText !== null) {
        writeFileSync(resolve(root, "story_catalog.md"), catalogText);
      }
    };
    const fixtureRoots: string[] = [];
    try {
      // Backtick in the chapter title reaches save slots / the case file.
      const chapterRoot = mkdtempSync(
        resolve(tmpdir(), "scene-compile-backtick-chapter-"),
      );
      fixtureRoots.push(chapterRoot);
      writeFixture(chapterRoot, "標題 `REPRINT` 測試", null, null);
      let result = compile({
        sourceRoot: chapterRoot,
        outputRoot: outRoot,
      });
      expect(result.ok).toBe(false);
      expect(result.ok ? [] : result.errors.map((e) => e.code)).toContain(
        "chapterSourceBacktick",
      );

      // Backtick in story-catalog facts surfaces in the case file.
      const catalogRoot = mkdtempSync(
        resolve(tmpdir(), "scene-compile-backtick-catalog-"),
      );
      fixtureRoots.push(catalogRoot);
      writeFixture(
        catalogRoot,
        "正常標題",
        "# Story Catalog\n\n## Facts\n\n### Fact: 測試 {#fact_test}\n\n- **Summary:** 含 `REPRINT` 的摘要。\n- **Details:** 說明。\n- **Category:** chapter_1\n",
        null,
      );
      result = compile({
        sourceRoot: catalogRoot,
        outputRoot: outRoot,
      });
      expect(result.ok).toBe(false);
      expect(result.ok ? [] : result.errors.map((e) => e.code)).toContain(
        "catalogSourceBacktick",
      );

      // A backtick in an agent-facing generation prompt never renders.
      const promptRoot = mkdtempSync(
        resolve(tmpdir(), "scene-compile-backtick-prompt-"),
      );
      fixtureRoots.push(promptRoot);
      writeFixture(
        promptRoot,
        "正常標題",
        null,
        "English prompt with `code` span",
      );
      result = compile({
        sourceRoot: promptRoot,
        outputRoot: outRoot,
      });
      expect(
        result.ok ? [] : result.errors.map((e) => e.code),
        "agent-facing prompt backticks must not fail the compile",
      ).not.toContain("sceneSourceBacktick");
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
      for (const root of fixtureRoots) {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  it("gates backticks in player-visible board and loop prompts", () => {
    // `- **Prompt:**` (analysis board instructions) and `- **Loop Prompt:**`
    // (testimony dialogue) are emitted as player-visible text, so the
    // agent-prompt exemption must not cover them. The gate scans raw source
    // lines before parsing, so a minimal skeleton is enough — other parse
    // errors may coexist with the expected sceneSourceBacktick entries.
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-backtick-visible-prompt-"),
    );
    const chapterDir = resolve(outRoot, "chapter_1");
    mkdirSync(chapterDir, { recursive: true });
    try {
      writeFileSync(
        resolve(chapterDir, "chapter.md"),
        "# Chapter 1: 提示門\n\n**Summary:** Fixture summary.\n\n## Scenes\n\n1. analysis_scene_1.md\n2. interrogation_scene_2.md\n",
      );
      writeFileSync(
        resolve(chapterDir, "analysis_scene_1.md"),
        [
          "# Scene 1: 分類",
          "- **Summary:** 整理證據。",
          "## Board: 分類 {#board}",
          "- **Kind:** classify",
          "- **Prompt:** 把 `REPRINT` 卡放進正確的群組。",
        ].join("\n"),
      );
      writeFileSync(
        resolve(chapterDir, "interrogation_scene_2.md"),
        [
          "# Scene 2: 詢問",
          "## Phase: 初步詢問 {#inquiry}",
          "#### Testimony",
          "- **Loop Prompt:** **相馬律**：重聽 `TAKE`。",
        ].join("\n"),
      );

      const result = compile({
        sourceRoot: outRoot,
        outputRoot: mkdtempSync(
          resolve(tmpdir(), "scene-compile-backtick-visible-prompt-out-"),
        ),
      });
      expect(result.ok).toBe(false);
      const backtickErrors = (result.ok ? [] : result.errors).filter(
        (e) => e.code === "sceneSourceBacktick",
      );
      // One error per backtick character: `REPRINT`/`TAKE` each hold two.
      for (const { line, file } of [
        { line: 5, file: "chapter_1/analysis_scene_1.md" },
        { line: 4, file: "chapter_1/interrogation_scene_2.md" },
      ]) {
        expect(
          backtickErrors.filter(
            (e) => e.line === line && e.sourceFile.endsWith(file),
          ),
        ).toHaveLength(2);
      }
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
});

describe("HPA-257 compiler diagnostics", () => {
  const WARNING_ROOT = "packages/scripts/__fixtures__/hpa_257_warnings";
  const warningFixtures = readdirSync(WARNING_ROOT)
    .filter((name) => statSync(resolve(WARNING_ROOT, name)).isDirectory())
    .sort((left, right) => left.localeCompare(right));

  for (const name of warningFixtures) {
    it(`returns the expected reachability warning snapshot for "${name}"`, () => {
      const sourceRoot = resolve(WARNING_ROOT, name);
      const expectedWarningCodes = readFileSync(
        resolve(sourceRoot, "expected-warning.txt"),
        "utf-8",
      )
        .trim()
        .split(/\r?\n/)
        .filter(Boolean);
      const outRoot = mkdtempSync(
        resolve(tmpdir(), `scene-compile-hpa-257-warning-${name}-`),
      );
      try {
        const result = compile({ sourceRoot, outputRoot: outRoot });
        if (!result.ok) {
          throw new Error("Compile failed:\n" + formatErrors(result.errors));
        }
        expect(hpa257DiagnosticCodes(result.warnings)).toEqual(
          expectedWarningCodes,
        );
      } finally {
        rmSync(outRoot, { recursive: true, force: true });
      }
    });
  }

  it("sorts new reachability errors by source location before the normalized node key", () => {
    const sourceRoot = resolve(
      "packages/scripts/__fixtures__/invalid/hpa_257_positive_self_reference",
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-hpa-257-diagnostic-order-"),
    );
    try {
      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(
        result.errors
          .filter((error) => error.code === "positiveSelfReference")
          .map(({ sourceFile, line, code }) => ({ sourceFile, line, code })),
      ).toEqual([
        {
          sourceFile: "chapter_1/investigation_scene_1.md",
          line: 9,
          code: "positiveSelfReference",
        },
        {
          sourceFile: "chapter_1/investigation_scene_1.md",
          line: 18,
          code: "positiveSelfReference",
        },
      ]);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("reports case-record corpus failures before HPA-257 reachability diagnostics", () => {
    const sourceRoot = resolve(
      "packages/scripts/__fixtures__/invalid/hpa_259_case_record_before_reachability",
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-hpa-259-case-record-order-"),
    );
    try {
      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;

      const codes = result.errors.map((error) => error.code);
      const caseRecordIndex = codes.indexOf("caseRecordSourceGroupUnused");
      const reachabilityIndex = codes.findIndex((code) =>
        HPA_257_DIAGNOSTIC_CODES.has(code),
      );

      expect(caseRecordIndex).toBeGreaterThanOrEqual(0);
      expect(reachabilityIndex).toBeGreaterThanOrEqual(0);
      expect(caseRecordIndex).toBeLessThan(reachabilityIndex);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it.each([
    {
      label: "structural validation",
      fixture: "unresolved_reveal_target",
      expectedEarlierCode: "unresolvedRevealTarget",
      storyCatalog: SINGLETON_SOURCE_GROUP_CATALOG,
    },
    {
      label: "story-catalog validation",
      fixture: "../valid",
      expectedEarlierCode: "duplicateGlobalDefinitionId",
      storyCatalog: DUPLICATE_SOURCE_GROUP_CATALOG,
    },
    {
      label: "story predicate-reference validation",
      fixture: "hpa_257_unknown_story_predicates",
      expectedEarlierCode: "unresolvedStoryPredicate",
      storyCatalog: SINGLETON_SOURCE_GROUP_CATALOG,
    },
  ])(
    "keeps $label diagnostics ahead of case-record corpus failures",
    ({ fixture, expectedEarlierCode, storyCatalog }) => {
      const sourceRoot = mkdtempSync(
        resolve(tmpdir(), "scene-compile-hpa-259-earlier-validation-"),
      );
      const outRoot = mkdtempSync(
        resolve(tmpdir(), "scene-compile-hpa-259-earlier-validation-out-"),
      );
      try {
        cpSync(
          resolve("packages/scripts/__fixtures__/invalid", fixture),
          sourceRoot,
          { recursive: true },
        );
        writeFileSync(resolve(sourceRoot, "story_catalog.md"), storyCatalog);

        const result = compile({ sourceRoot, outputRoot: outRoot });
        expect(result.ok).toBe(false);
        if (result.ok) return;

        const codes = result.errors.map((error) => error.code);
        const earlierIndex = codes.indexOf(expectedEarlierCode);
        const caseRecordIndex = codes.indexOf("caseRecordSourceGroupUnused");

        expect(earlierIndex).toBeGreaterThanOrEqual(0);
        expect(caseRecordIndex).toBeGreaterThanOrEqual(0);
        expect(earlierIndex).toBeLessThan(caseRecordIndex);
      } finally {
        rmSync(sourceRoot, { recursive: true, force: true });
        rmSync(outRoot, { recursive: true, force: true });
      }
    },
  );

  it("skips abstract effect simulation after semantic reference validation fails", () => {
    const fixtureRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-hpa-257-invalid-reference-"),
    );
    const sourceRoot = resolve(fixtureRoot, "fixture");
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-hpa-257-invalid-reference-output-"),
    );
    try {
      cpSync(
        resolve(
          "packages/scripts/__fixtures__/invalid/hpa_257_positive_self_reference",
        ),
        sourceRoot,
        { recursive: true },
      );
      const scenePath = resolve(
        sourceRoot,
        "chapter_1/investigation_scene_1.md",
      );
      writeFileSync(
        scenePath,
        readFileSync(scenePath, "utf-8").replace(
          "[assert_fact:zeta_loop]",
          "[assert_fact:zeta_loop, assert_fact:unknown_fact]",
        ),
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(
        result.errors.some((error) => error.message.includes("unknown_fact")),
      ).toBe(true);
      expect(hpa257DiagnosticCodes(result.errors)).toEqual([]);
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("rejects every unknown typed story predicate before reachability", () => {
    const sourceRoot = resolve(
      "packages/scripts/__fixtures__/invalid/hpa_257_unknown_story_predicates",
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-hpa-257-unknown-predicates-"),
    );
    try {
      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;

      const referenceErrors = result.errors.filter(
        (error) => error.code === "unresolvedStoryPredicate",
      );
      expect(referenceErrors).toHaveLength(4);
      expect(referenceErrors.map((error) => error.message)).toEqual([
        expect.stringContaining('unknown fact "missing_fact"'),
        expect.stringContaining('unknown question "missing_question"'),
        expect.stringContaining('unknown objective "missing_objective"'),
        expect.stringContaining(
          'unknown authorization "missing_authorization"',
        ),
      ]);
      expect(hpa257DiagnosticCodes(result.errors)).toEqual([]);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("rejects unregistered qualified analysis predicates before reachability", () => {
    const sourceRoot = resolve(
      "packages/scripts/__fixtures__/invalid/hpa_257_absent_analysis_registration",
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-hpa-257-missing-analysis-"),
    );
    try {
      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;

      expect(
        result.errors
          .filter((error) => error.code === "unresolvedAnalysisPredicate")
          .map((error) => error.message),
      ).toEqual([
        expect.stringContaining("chapter_9@analysis_scene_1"),
        expect.stringContaining("chapter_9@analysis_scene_1@board_1"),
      ]);
      expect(hpa257DiagnosticCodes(result.errors)).toEqual([]);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
});

describe("compile parse failure handling", () => {
  it("keeps analysis parse failures source-located without adding a manifest-missing error", () => {
    // Break caught: dispatch could report a generic unknown or missing file
    // instead of the parser's authored location, obscuring the repair.
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-analysis-parse-fail-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-analysis-parse-fail-out-"),
    );
    try {
      const chapterRoot = resolve(sourceRoot, "chapter_1");
      mkdirSync(chapterRoot, { recursive: true });
      writeFileSync(
        resolve(chapterRoot, "chapter.md"),
        "# Chapter 1: Analysis parse failure\n\n**Summary:** Tests parser locations.\n\n## Scenes\n\n1. analysis_scene_1.md\n",
      );
      writeFileSync(
        resolve(chapterRoot, "analysis_scene_1.md"),
        "# Scene 1: Missing summary\n\n## Intro\n\n**相馬律**：開始。\n",
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors).toContainEqual(
        expect.objectContaining({
          code: "analysisSceneMissingSummary",
          sourceFile: "chapter_1/analysis_scene_1.md",
          line: 1,
        }),
      );
      expect(
        result.errors.some(
          (error) => error.code === "chapterManifestMissingFile",
        ),
      ).toBe(false);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("does not report a manifest missing-file error for a scene that failed to parse", () => {
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-parse-fail-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-parse-fail-out-"),
    );
    try {
      const chapterRoot = resolve(sourceRoot, "chapter_1");
      mkdirSync(chapterRoot, { recursive: true });
      writeFileSync(
        resolve(chapterRoot, "chapter.md"),
        "# Chapter 1: Parse Fail\n\n**Summary:** s\n\n## Scenes\n1. scene_0.md\n",
      );
      writeFileSync(
        resolve(chapterRoot, "scene_0.md"),
        "this is not a valid linear scene\n",
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;

      expect(
        result.errors.some((e) => e.code === "linearSceneMissingTitle"),
      ).toBe(true);
      expect(
        result.errors.some((e) => e.code === "chapterManifestMissingFile"),
      ).toBe(false);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("reports invalid investigation layout sidecars and prevents output", () => {
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-bad-layout-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-bad-layout-out-"),
    );
    try {
      const chapterRoot = resolve(sourceRoot, "chapter_1");
      mkdirSync(chapterRoot, { recursive: true });
      writeFileSync(
        resolve(chapterRoot, "chapter.md"),
        "# Chapter 1: Bad Layout\n\n**Summary:** s\n\n## Scenes\n1. investigation_scene_1.md\n",
      );
      writeFileSync(
        resolve(chapterRoot, "investigation_scene_1.md"),
        readFileSync(
          "packages/scripts/__fixtures__/valid/chapter_1/investigation_scene_1.md",
          "utf-8",
        ),
      );
      writeFileSync(
        resolve(chapterRoot, "investigation_scene_1.layout.json"),
        JSON.stringify(
          {
            version: 1,
            sceneId: "investigation_scene_1",
            sublocations: {
              main_hall: {
                hotspots: {
                  missing_table: {
                    kind: "rect",
                    x: 0.1,
                    y: 0.2,
                    w: 0.3,
                    h: 0.4,
                  },
                },
                characters: {},
              },
            },
          },
          null,
          2,
        ),
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });

      expect(result.ok).toBe(false);
      expect(existsSync(resolve(outRoot, "chapters.json"))).toBe(false);
      if (result.ok) return;
      expect(result.errors).toContainEqual(
        expect.objectContaining({
          code: "layoutUnknownHotspot",
          sourceFile: "chapter_1/investigation_scene_1.layout.json",
        }),
      );
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
});

describe("asset enrichment: first visual cue audio validation", () => {
  const enabledConfig: AssetConfig = {
    enabled: true,
    globalStylePrompt: "anime style",
    types: {
      background: {
        dimensions: [1920, 1080],
        format: "png",
        transparency: false,
        prompt: "",
      },
      portrait: {
        dimensions: [768, 1024],
        format: "png",
        transparency: true,
        prompt: "",
      },
      evidence: {
        dimensions: [512, 512],
        format: "png",
        transparency: true,
        prompt: "",
      },
      standee: {
        dimensions: [1024, 1024],
        format: "png",
        transparency: true,
        prompt: "",
      },
      audio: { format: "ogg", loop: true, prompt: "" },
    },
    characters: { byId: new Map(), byDisplayName: new Map() },
    audio: {
      bgm: new Map([["rain", { id: "rain", prompt: "rain", loop: true }]]),
      bgs: new Map([["wind", { id: "wind", prompt: "wind", loop: true }]]),
      sfx: new Map(),
    },
  };

  it("errors when first scene tag omits BGM", () => {
    const scene: SceneRecord = {
      chapterId: "chapter_1",
      file: "chapter_1/scene_0.md",
      ast: {
        kind: "linearScene",
        id: "scene_0",
        title: "Test",
        summary: "Test",
        summaryAuthored: false,
        sourceFile: "scene_0.md",
        line: 1,
        queue: [
          {
            kind: "sceneTag",
            text: "Test Scene",
            assetCue: {
              backgroundPrompt: "a dark room",
              backgroundAssetId: null,
              bgm: null, // omitted — should error on first cue
              bgs: { channel: "bgs", assetId: "wind" },
            },
          },
        ],
        assetRefs: [],
      },
    };
    const result = enrichScenesWithAssets({
      scenes: [scene],
      config: enabledConfig,
    });
    expect(
      result.errors.some((e) => e.code === "assetFirstCueMissingBgm"),
    ).toBe(true);
    expect(
      result.errors.some((e) => e.code === "assetFirstCueMissingBgs"),
    ).toBe(false);
  });

  it("errors when first scene tag omits BGS", () => {
    const scene: SceneRecord = {
      chapterId: "chapter_1",
      file: "chapter_1/scene_0.md",
      ast: {
        kind: "linearScene",
        id: "scene_0",
        title: "Test",
        summary: "Test",
        summaryAuthored: false,
        sourceFile: "scene_0.md",
        line: 1,
        queue: [
          {
            kind: "sceneTag",
            text: "Test Scene",
            assetCue: {
              backgroundPrompt: "a dark room",
              backgroundAssetId: null,
              bgm: { channel: "bgm", assetId: "rain" },
              bgs: null, // omitted — should error on first cue
            },
          },
        ],
        assetRefs: [],
      },
    };
    const result = enrichScenesWithAssets({
      scenes: [scene],
      config: enabledConfig,
    });
    expect(
      result.errors.some((e) => e.code === "assetFirstCueMissingBgs"),
    ).toBe(true);
    expect(
      result.errors.some((e) => e.code === "assetFirstCueMissingBgm"),
    ).toBe(false);
  });

  it("does not error when first scene tag sets BGM and BGS to none", () => {
    const scene: SceneRecord = {
      chapterId: "chapter_1",
      file: "chapter_1/scene_0.md",
      ast: {
        kind: "linearScene",
        id: "scene_0",
        title: "Test",
        summary: "Test",
        summaryAuthored: false,
        sourceFile: "scene_0.md",
        line: 1,
        queue: [
          {
            kind: "sceneTag",
            text: "Test Scene",
            assetCue: {
              backgroundPrompt: "a dark room",
              backgroundAssetId: null,
              bgm: { channel: "bgm", assetId: null }, // explicit none — valid
              bgs: { channel: "bgs", assetId: null }, // explicit none — valid
            },
          },
        ],
        assetRefs: [],
      },
    };
    const result = enrichScenesWithAssets({
      scenes: [scene],
      config: enabledConfig,
    });
    expect(
      result.errors.some((e) => e.code === "assetFirstCueMissingBgm"),
    ).toBe(false);
    expect(
      result.errors.some((e) => e.code === "assetFirstCueMissingBgs"),
    ).toBe(false);
  });

  it("does not error when non-first scene tag omits BGM", () => {
    const scene: SceneRecord = {
      chapterId: "chapter_1",
      file: "chapter_1/scene_0.md",
      ast: {
        kind: "linearScene",
        id: "scene_0",
        title: "Test",
        summary: "Test",
        summaryAuthored: false,
        sourceFile: "scene_0.md",
        line: 1,
        queue: [
          {
            kind: "sceneTag",
            text: "First Scene",
            assetCue: {
              backgroundPrompt: "a dark room",
              backgroundAssetId: null,
              bgm: { channel: "bgm", assetId: "rain" },
              bgs: { channel: "bgs", assetId: "wind" },
            },
          },
          {
            kind: "sceneTag",
            text: "Second Scene",
            assetCue: {
              backgroundPrompt: "a light room",
              backgroundAssetId: null,
              bgm: null, // omitted on non-first — valid
              bgs: null,
            },
          },
        ],
        assetRefs: [],
      },
    };
    const result = enrichScenesWithAssets({
      scenes: [scene],
      config: enabledConfig,
    });
    expect(
      result.errors.some((e) => e.code === "assetFirstCueMissingBgm"),
    ).toBe(false);
    expect(
      result.errors.some((e) => e.code === "assetFirstCueMissingBgs"),
    ).toBe(false);
  });
});

describe("compile (multiple source roots)", () => {
  it("merges chapters across roots and skips a non-existent root", () => {
    const outRoot = mkdtempSync(resolve(tmpdir(), "scene-compile-multi-"));
    const missingRoot = resolve(tmpdir(), "scene-compile-definitely-missing");
    rmSync(missingRoot, { recursive: true, force: true });
    try {
      const result = compile({
        sourceRoot: ["packages/scripts/__fixtures__/valid", missingRoot],
        outputRoot: outRoot,
      });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }
      expect(result.chaptersCompiled).toBe(1);
      expect(result.scenesCompiled).toBe(2);
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("errors with duplicateChapter when the same chapter appears in two roots", () => {
    const outRoot = mkdtempSync(resolve(tmpdir(), "scene-compile-dup-"));
    try {
      const result = compile({
        sourceRoot: [
          "packages/scripts/__fixtures__/valid",
          "packages/scripts/__fixtures__/valid",
        ],
        outputRoot: outRoot,
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors.some((e) => e.code === "duplicateChapter")).toBe(
        true,
      );
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
});

describe("compile (global story catalog)", () => {
  it("rejects colliding derived dialogue origins with both carrier locations", () => {
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-origin-collision-source-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-origin-collision-out-"),
    );
    try {
      cpSync("packages/scripts/__fixtures__/valid", sourceRoot, {
        recursive: true,
      });
      const scenePath = resolve(
        sourceRoot,
        "chapter_1/investigation_scene_1.md",
      );
      const original = readFileSync(scenePath, "utf8");
      const duplicateCarrier = [
        "### Character: 第二證人 {#witness}",
        "",
        "- **Role:** 證人",
        "- **Bio:** 在另一個地點重複同一個話題。",
        "",
        "#### Topic: 重複的案發時間 {#timeline}",
        "",
        "- **Status:** unlocked",
        "",
        "**證人**：這是第二個衝突的話題。",
        "",
      ].join("\n");
      writeFileSync(
        scenePath,
        original.replace(
          "## Evidence Manifest",
          `${duplicateCarrier}\n## Evidence Manifest`,
        ),
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      const collision = result.errors.find(
        (error) => error.code === "derivedDialogueOriginCollision",
      );
      expect(collision).toMatchObject({
        sourceFile: "chapter_1/investigation_scene_1.md",
        line: 87,
      });
      expect(collision?.message).toContain(
        "chapter_1/investigation_scene_1.md:45",
      );
      expect(collision?.message).toContain(
        "chapter_1/investigation_scene_1.md:87",
      );
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("emits a stable manifest for emitted chapter and scene order", () => {
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-save-content-source-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-save-content-out-"),
    );
    const linearScene = readFileSync(
      "packages/scripts/__fixtures__/valid/chapter_1/scene_0.md",
      "utf-8",
    );
    const readJson = (path: string) =>
      JSON.parse(readFileSync(resolve(outRoot, path), "utf-8"));
    const readManifest = () => readJson("save_content_manifest.json");
    try {
      const firstChapter = resolve(sourceRoot, "chapter_1");
      const secondChapter = resolve(sourceRoot, "chapter_2");
      mkdirSync(firstChapter);
      mkdirSync(secondChapter);
      writeFileSync(
        resolve(firstChapter, "chapter.md"),
        "# Chapter 1: First authored chapter\n\n**Summary:** First summary.\n\n## Scenes\n1. scene_first.md\n2. scene_second.md\n",
      );
      writeFileSync(resolve(firstChapter, "scene_first.md"), linearScene);
      writeFileSync(resolve(firstChapter, "scene_second.md"), linearScene);
      writeFileSync(
        resolve(secondChapter, "chapter.md"),
        "# Chapter 2: Second authored chapter\n\n**Summary:** Second summary.\n\n## Scenes\n1. scene_third.md\n",
      );
      writeFileSync(resolve(secondChapter, "scene_third.md"), linearScene);

      const first = compile({ sourceRoot, outputRoot: outRoot });
      if (!first.ok) throw new Error(formatErrors(first.errors));

      const chapterOne = {
        id: "chapter_1",
        title: "First authored chapter",
        summary: "First summary.",
        scenes: [
          readJson("chapter_1/scene_first.json"),
          readJson("chapter_1/scene_second.json"),
        ],
      };
      const chapterTwo = {
        id: "chapter_2",
        title: "Second authored chapter",
        summary: "Second summary.",
        scenes: [readJson("chapter_2/scene_third.json")],
      };
      const storyCatalog = readJson("story_catalog.json");
      const emitted = readManifest();

      // Regression: hashing chapters or scene filenames in a different order
      // would silently invalidate existing saves for unchanged authored content.
      expect(emitted).toEqual(
        buildSaveContentManifest({
          bundle: {
            chapters: [chapterOne, chapterTwo],
            storyCatalog,
          },
        }),
      );
      expect(emitted).not.toEqual(
        buildSaveContentManifest({
          bundle: {
            chapters: [chapterTwo, chapterOne],
            storyCatalog,
          },
        }),
      );
      expect(emitted).not.toEqual(
        buildSaveContentManifest({
          bundle: {
            chapters: [
              { ...chapterOne, scenes: [...chapterOne.scenes].reverse() },
              chapterTwo,
            ],
            storyCatalog,
          },
        }),
      );
      expect(Object.keys(emitted).sort()).toEqual([
        "contentRevision",
        "manifestVersion",
      ]);

      const firstManifestText = readFileSync(
        resolve(outRoot, "save_content_manifest.json"),
        "utf-8",
      );
      const second = compile({ sourceRoot, outputRoot: outRoot });
      if (!second.ok) throw new Error(formatErrors(second.errors));
      expect(
        readFileSync(resolve(outRoot, "save_content_manifest.json"), "utf-8"),
      ).toBe(firstManifestText);

      writeFileSync(
        resolve(firstChapter, "chapter.md"),
        "# Chapter 1: First authored chapter\n\n**Summary:** First summary.\n\n## Scenes\n1. scene_second.md\n2. scene_first.md\n",
      );
      const reordered = compile({ sourceRoot, outputRoot: outRoot });
      if (!reordered.ok) throw new Error(formatErrors(reordered.errors));
      expect(readManifest().contentRevision).not.toBe(emitted.contentRevision);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("emits the exact empty version-2 artifact when no catalog is authored", () => {
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-empty-catalog-source-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-empty-catalog-out-"),
    );
    try {
      const chapterRoot = resolve(sourceRoot, "chapter_1");
      mkdirSync(chapterRoot);
      writeFileSync(
        resolve(chapterRoot, "chapter.md"),
        "# Chapter 1: Empty Catalog\n\n**Summary:** No records.\n\n## Scenes\n1. scene_0.md\n",
      );
      writeFileSync(
        resolve(chapterRoot, "scene_0.md"),
        readFileSync(
          "packages/scripts/__fixtures__/valid/chapter_1/scene_0.md",
          "utf-8",
        ),
      );

      const result = compile({
        sourceRoot,
        outputRoot: outRoot,
      });
      if (!result.ok) throw new Error(formatErrors(result.errors));

      expect(
        JSON.parse(
          readFileSync(resolve(outRoot, "story_catalog.json"), "utf-8"),
        ),
      ).toEqual({
        schemaVersion: 2,
        facts: [],
        questions: [],
        objectives: [],
        authorizations: [],
        sourceGroups: [],
        evidenceIndex: [],
        statementsIndex: [],
        analysisScenes: [],
        analysisBoards: [],
      });
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it.each(["first", "second"] as const)(
    "compiles one catalog discovered in the %s configured root",
    (position) => {
      const catalogRoot = mkdtempSync(
        resolve(tmpdir(), `scene-compile-catalog-${position}-`),
      );
      const outRoot = mkdtempSync(
        resolve(tmpdir(), `scene-compile-catalog-${position}-out-`),
      );
      try {
        writeFileSync(
          resolve(catalogRoot, "story_catalog.md"),
          VALID_STORY_CATALOG,
        );
        const fixtureRoot = "packages/scripts/__fixtures__/valid";
        const sourceRoot =
          position === "first"
            ? [catalogRoot, fixtureRoot]
            : [fixtureRoot, catalogRoot];

        const result = compile({ sourceRoot, outputRoot: outRoot });
        if (!result.ok) throw new Error(formatErrors(result.errors));

        const emitted = JSON.parse(
          readFileSync(resolve(outRoot, "story_catalog.json"), "utf-8"),
        );
        expect(emitted.facts).toContainEqual(
          expect.objectContaining({ id: "visitor_signed_in" }),
        );
        expect(emitted.questions[0]?.resolvedByFactIds).toEqual([
          "visitor_signed_in",
        ]);
        expect(emitted.sourceGroups).toEqual([]);
      } finally {
        rmSync(catalogRoot, { recursive: true, force: true });
        rmSync(outRoot, { recursive: true, force: true });
      }
    },
  );

  it("rejects two catalogs at the second path and writes no catalog artifact", () => {
    const firstRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-catalog-duplicate-first-"),
    );
    const secondRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-catalog-duplicate-second-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-catalog-duplicate-out-"),
    );
    try {
      writeFileSync(
        resolve(firstRoot, "story_catalog.md"),
        VALID_STORY_CATALOG,
      );
      writeFileSync(
        resolve(secondRoot, "story_catalog.md"),
        VALID_STORY_CATALOG,
      );

      const result = compile({
        sourceRoot: [
          firstRoot,
          secondRoot,
          "packages/scripts/__fixtures__/valid",
        ],
        outputRoot: outRoot,
      });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors).toContainEqual(
        expect.objectContaining({
          code: "duplicateStoryCatalog",
          sourceFile: resolve(secondRoot, "story_catalog.md"),
        }),
      );
      expect(existsSync(resolve(outRoot, "story_catalog.json"))).toBe(false);
    } finally {
      rmSync(firstRoot, { recursive: true, force: true });
      rmSync(secondRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("reports an unreadable discovered catalog", () => {
    const catalogRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-catalog-unreadable-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-catalog-unreadable-out-"),
    );
    const catalogPath = resolve(catalogRoot, "story_catalog.md");
    try {
      mkdirSync(catalogPath);

      const result = compile({
        sourceRoot: ["packages/scripts/__fixtures__/valid", catalogRoot],
        outputRoot: outRoot,
      });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors).toContainEqual(
        expect.objectContaining({
          code: "storyCatalogUnreadable",
          sourceFile: catalogPath,
        }),
      );
    } finally {
      rmSync(catalogRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("leaves pre-existing catalog and save manifest artifacts unchanged on validation failure", () => {
    const catalogRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-catalog-invalid-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-catalog-invalid-out-"),
    );
    const sentinel = '{"sentinel":"keep exactly"}\n';
    const manifestSentinel = '{"save":"keep exactly"}\n';
    try {
      writeFileSync(
        resolve(catalogRoot, "story_catalog.md"),
        readFileSync(
          "packages/scripts/__fixtures__/story_catalog/invalid_duplicate_fact/story_catalog.md",
          "utf-8",
        ),
      );
      writeFileSync(resolve(outRoot, "story_catalog.json"), sentinel);
      writeFileSync(
        resolve(outRoot, "save_content_manifest.json"),
        manifestSentinel,
      );

      const result = compile({
        sourceRoot: ["packages/scripts/__fixtures__/valid", catalogRoot],
        outputRoot: outRoot,
      });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors).toContainEqual(
        expect.objectContaining({ code: "duplicateGlobalDefinitionId" }),
      );
      expect(
        readFileSync(resolve(outRoot, "story_catalog.json"), "utf-8"),
      ).toBe(sentinel);
      expect(
        readFileSync(resolve(outRoot, "save_content_manifest.json"), "utf-8"),
      ).toBe(manifestSentinel);
    } finally {
      rmSync(catalogRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("replaces only compiler-owned scene outputs on successful compilation", () => {
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-catalog-surgical-out-"),
    );
    try {
      writeFileSync(resolve(outRoot, "chapters.json"), "old chapters\n");
      writeFileSync(resolve(outRoot, "story_catalog.json"), "old catalog\n");
      writeFileSync(
        resolve(outRoot, "save_content_manifest.json"),
        "old save content manifest\n",
      );
      mkdirSync(resolve(outRoot, "chapter_99"));
      writeFileSync(
        resolve(outRoot, "chapter_99/stale.json"),
        "stale chapter\n",
      );
      writeFileSync(resolve(outRoot, "keep.txt"), "keep file\n");
      mkdirSync(resolve(outRoot, "future_data"));
      writeFileSync(
        resolve(outRoot, "future_data/keep.json"),
        "keep directory\n",
      );

      const result = compile({
        sourceRoot: "packages/scripts/__fixtures__/valid",
        outputRoot: outRoot,
      });
      if (!result.ok) throw new Error(formatErrors(result.errors));

      expect(readdirSync(outRoot).sort()).toEqual([
        "chapter_1",
        "chapters.json",
        "future_data",
        "keep.txt",
        "save_content_manifest.json",
        "story_catalog.json",
      ]);
      expect(readFileSync(resolve(outRoot, "keep.txt"), "utf-8")).toBe(
        "keep file\n",
      );
      expect(
        readFileSync(resolve(outRoot, "future_data/keep.json"), "utf-8"),
      ).toBe("keep directory\n");
      expect(existsSync(resolve(outRoot, "chapter_99"))).toBe(false);
      expect(
        JSON.parse(
          readFileSync(resolve(outRoot, "story_catalog.json"), "utf-8"),
        ).schemaVersion,
      ).toBe(2);
      expect(
        JSON.parse(
          readFileSync(resolve(outRoot, "save_content_manifest.json"), "utf-8"),
        ),
      ).toMatchObject({
        manifestVersion: 1,
        contentRevision: expect.any(String),
      });
    } finally {
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it.each([
    {
      label: "an undeclared record source group",
      expectedCode: "caseRecordSourceGroupUnknown",
      arrange(sourceRoot: string) {
        annotateCoffeeWithSourceGroup(sourceRoot);
      },
    },
    {
      label: "an unused catalog source group",
      expectedCode: "caseRecordSourceGroupUnused",
      arrange(sourceRoot: string) {
        writeFileSync(
          resolve(sourceRoot, "story_catalog.md"),
          SINGLETON_SOURCE_GROUP_CATALOG,
        );
      },
    },
  ])(
    "rejects $label before replacing any compiler-owned output",
    ({ expectedCode, arrange }) => {
      const sourceRoot = mkdtempSync(
        resolve(tmpdir(), "scene-compile-source-group-invalid-source-"),
      );
      const outRoot = mkdtempSync(
        resolve(tmpdir(), "scene-compile-source-group-invalid-out-"),
      );
      const sentinel = "preserve sentinel\n";
      try {
        cpSync("packages/scripts/__fixtures__/valid", sourceRoot, {
          recursive: true,
        });
        arrange(sourceRoot);
        for (const file of [
          "chapters.json",
          "story_catalog.json",
          "save_content_manifest.json",
        ]) {
          writeFileSync(resolve(outRoot, file), sentinel);
        }
        mkdirSync(resolve(outRoot, "chapter_1"));
        writeFileSync(resolve(outRoot, "chapter_1/sentinel.json"), sentinel);

        const result = compile({ sourceRoot, outputRoot: outRoot });

        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.errors).toContainEqual(
          expect.objectContaining({ code: expectedCode }),
        );
        for (const file of [
          "chapters.json",
          "story_catalog.json",
          "save_content_manifest.json",
          "chapter_1/sentinel.json",
        ]) {
          expect(readFileSync(resolve(outRoot, file), "utf-8")).toBe(sentinel);
        }
      } finally {
        rmSync(sourceRoot, { recursive: true, force: true });
        rmSync(outRoot, { recursive: true, force: true });
      }
    },
  );

  it("returns singleton warnings and emits structurally equal scene/catalog provenance from one corpus", () => {
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-source-group-success-source-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-source-group-success-out-"),
    );
    try {
      cpSync("packages/scripts/__fixtures__/valid", sourceRoot, {
        recursive: true,
      });
      annotateCoffeeWithSourceGroup(sourceRoot);
      writeFileSync(
        resolve(sourceRoot, "story_catalog.md"),
        SINGLETON_SOURCE_GROUP_CATALOG,
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });

      if (!result.ok) throw new Error(formatErrors(result.errors));
      expect(result.warnings).toContainEqual(
        expect.objectContaining({
          code: "singletonSourceGroup",
          sourceFile: resolve(sourceRoot, "story_catalog.md"),
        }),
      );
      const scene = JSON.parse(
        readFileSync(
          resolve(outRoot, "chapter_1/investigation_scene_1.json"),
          "utf-8",
        ),
      );
      const catalog = JSON.parse(
        readFileSync(resolve(outRoot, "story_catalog.json"), "utf-8"),
      );
      const sceneRecord = scene.evidenceManifest.find(
        ({ id }: { id: string }) => id === "coffee",
      );
      const catalogRecord = catalog.evidenceIndex.find(
        ({ id }: { id: string }) => id === "coffee",
      );
      assert.deepStrictEqual(sceneRecord.provenance, catalogRecord.provenance);
      expect(catalog.sourceGroups).toEqual([
        {
          id: "program_export",
          label: "Program export",
          summary: "Records derived from the same program export.",
          members: [{ kind: "evidence", id: "coffee" }],
        },
      ]);
      expect(catalogRecord.provenance.proofCapabilities).toEqual([
        "time",
        "procedure",
      ]);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
});

// Each test here compiles the whole live corpus, which grows with every
// authored beat: now 20-30s per test on 4-core dev boxes and slower on CI
// (HPA-853: chapter-2 layout batches pushed the old 30s block timeout past
// its limit under suite parallelism), so the block gets its own timeout.
describe("compile (tracked production corpus compatibility)", () => {
  // The live corpus costs ~30s per compile; these tests used to pay that
  // four times behind a 120s suite timeout. Compile the plain docs corpus
  // once in shared setup; the provenance test compiles its own asset-enabled
  // static+docs variant so a static/stories_plan failure cannot block the
  // docs-only assertions here.
  const repoRoot = resolve(".");
  let liveOutRoot = "";
  let liveAssetOutRoot = "";
  let liveWarnings: Extract<
    ReturnType<typeof compile>,
    { ok: true }
  >["warnings"] = [];

  beforeAll(() => {
    liveOutRoot = mkdtempSync(resolve(tmpdir(), "scene-compile-live-"));
    const plain = compile({
      sourceRoot: resolve(repoRoot, "docs/stories_plan"),
      outputRoot: liveOutRoot,
      assetConfigRoot: resolve(repoRoot, "static/assets/config"),
      repoRoot,
    });
    if (!plain.ok) {
      throw new Error(
        "Live corpus compile failed:\n" + formatErrors(plain.errors),
      );
    }
    liveWarnings = plain.warnings;
  }, 120_000);

  afterAll(() => {
    for (const root of [liveOutRoot, liveAssetOutRoot]) {
      if (root) rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps the three reply-packet targets separate on the service counter", () => {
    const investigation = JSON.parse(
      readFileSync(
        resolve(liveOutRoot, "chapter_1/investigation_scene_9.json"),
        "utf-8",
      ),
    );
    const desk = investigation.sublocations.find(
      (entry: { id: string }) => entry.id === "contractor_desk",
    );
    const boxes = [
      "workorder",
      "access_permission_list",
      "material_kit_list",
    ].map(
      (id) =>
        desk.hotspots.find((entry: { id: string }) => entry.id === id).layout,
    );
    expect(boxes.map(({ x }: { x: number }) => x)).toEqual([
      0.62, 0.475, 0.715,
    ]);
    expect(boxes.map(({ w }: { w: number }) => w)).toEqual([
      0.08, 0.075, 0.075,
    ]);
    // Each target is at least 44px in the 800x450 scene and none overlap.
    const byX = [...boxes].sort((left, right) => left.x - right.x);
    for (const { w, h } of byX) {
      expect(w * 800).toBeGreaterThanOrEqual(44);
      expect(h * 450).toBeGreaterThanOrEqual(44);
    }
    expect(byX[0].x + byX[0].w).toBeLessThan(byX[1].x);
    expect(byX[1].x + byX[1].w).toBeLessThan(byX[2].x);
  });

  it("compiles the canonical HPA-265 Analysis scene with only the requested outputs", () => {
    // Break caught: the production manifest can keep the superseded linear
    // scene (or drift from the canonical three-board contract) while the
    // compiler's generic Analysis fixture remains green.
    const outRoot = liveOutRoot;
    const readJson = (path: string) =>
      JSON.parse(readFileSync(resolve(outRoot, path), "utf-8"));

    const chapter = readJson("chapters.json").chapters.find(
      (entry: { id: string }) => entry.id === "chapter_1",
    );
    expect(chapter.scenes).toContainEqual({
      type: "analysis",
      file: "chapter_1/analysis_scene_8_5.json",
    });
    expect(chapter.scenes).not.toContainEqual({
      type: "linear",
      file: "chapter_1/scene_8_5.json",
    });

    const analysis = readJson("chapter_1/analysis_scene_8_5.json");
    const investigation = readJson("chapter_1/investigation_scene_8.json");
    const miyakeInterrogation = readJson(
      "chapter_1/interrogation_scene_4.json",
    );
    const motherCallLead = miyakeInterrogation.evidenceManifest.find(
      (record: { id: string }) => record.id === "miyake_mother_call_log",
    );
    const motherCallConfirmation = investigation.evidenceManifest.find(
      (record: { id: string }) =>
        record.id === "miyake_mother_call_confirmation",
    );
    const fixedPanel = investigation.sublocations.find(
      (sublocation: { id: string }) => sublocation.id === "fixed_panel",
    );
    assert.ok(
      fixedPanel,
      "fixed_panel sublocation should exist in investigation_scene_8",
    );
    const fixedRecordCarrier = fixedPanel.hotspots.find(
      (hotspot: { id: string }) => hotspot.id === "fixed_record",
    );
    assert.ok(
      fixedRecordCarrier,
      "fixed_record hotspot should exist under fixed_panel",
    );

    expect(motherCallLead).toMatchObject({
      id: "miyake_mother_call_log",
      details: expect.stringContaining("待確認項目"),
      provenance: {
        proceduralStatus: "unspecified",
        supersedesRecordId: null,
      },
    });
    expect(motherCallConfirmation).toMatchObject({
      id: "miyake_mother_call_confirmation",
      sourceSublocationId: "fixed_panel",
      provenance: {
        sourceKind: "digital",
        representationLayer: "summary",
        proceduralStatus: "exhibit",
        completeness: "complete",
        confidence: "corroborated",
        sourceGroupId: null,
        sourceLabel: "電信方通聯核實回覆",
        proofCapabilities: ["time", "source", "procedure"],
        supersedesRecordId: "evidence:miyake_mother_call_log",
      },
    });
    expect(fixedRecordCarrier.reveals).toContainEqual({
      kind: "evidence",
      id: "miyake_mother_call_confirmation",
    });
    expect(analysis.intro[0]).toMatchObject({
      kind: "sceneTag",
      text: expect.stringContaining("雨鐘咖啡館後場的保全鏈固定區"),
      assetCue: {
        backgroundAssetId:
          "background.chapter_1.analysis_scene_8_5.fixed_panel_cleared",
      },
    });
    expect(analysis.boards[0].common.resultDialogue[2]).toMatchObject({
      kind: "sceneTag",
      assetCue: {
        backgroundAssetId:
          "background.chapter_1.analysis_scene_8_5.fixed_panel_cleared",
      },
    });
    expect(
      analysis.boards.map((board: { kind: string }) => board.kind),
    ).toEqual(["classify", "order", "threshold"]);
    expect(
      analysis.boards.map(
        (board: { common: { id: string } }) => board.common.id,
      ),
    ).toEqual([
      "evidence_packages",
      "local_event_sequence",
      "narrow_request_basis",
    ]);

    expect(analysis.boards[0]).toMatchObject({
      common: {
        reveals: [
          {
            kind: "assertFact",
            factId: "miyake_known_lies_are_unrelated_to_murder",
          },
          { kind: "assertFact", factId: "earlier_external_entry_exists" },
        ],
      },
      groups: [{ id: "miyake_small_lies" }, { id: "earlier_third_party" }],
    });
    expect(
      analysis.boards[0].common.cards.map(
        (card: { id: string; source: unknown }) => ({
          id: card.id,
          source: card.source,
        }),
      ),
    ).toEqual([
      {
        id: "miyake_call",
        source: {
          kind: "evidence",
          id: "miyake_mother_call_confirmation",
        },
      },
      {
        id: "miyake_pov_replay",
        source: { kind: "evidence", id: "miyake_pov_replay" },
      },
      {
        id: "external_credential_event",
        source: { kind: "evidence", id: "external_maintenance_credential" },
      },
    ]);
    expect(analysis.boards[0].acceptedGroupByCard).toEqual({
      miyake_call: "miyake_small_lies",
      miyake_pov_replay: "earlier_third_party",
      external_credential_event: "earlier_third_party",
    });

    expect(analysis.boards[1]).toMatchObject({
      acceptedOrder: ["event_1841", "event_1842", "event_1843", "event_1844"],
      fixedAnchors: [{ cardId: "event_1841", position: 1 }],
      common: {
        reveals: [
          { kind: "assertFact", factId: "merge_time_is_not_event_time" },
        ],
      },
    });
    expect(
      analysis.boards[1].common.cards.every(
        (card: { source: unknown }) =>
          JSON.stringify(card.source) ===
          JSON.stringify({ kind: "evidence", id: "local_sequence_record" }),
      ),
    ).toBe(true);

    expect(analysis.boards[2]).toMatchObject({
      minimumSelected: 2,
      common: {
        reveals: [
          {
            kind: "assertFact",
            factId: "two_independent_lock_contradictions_identified",
          },
          {
            kind: "completeObjective",
            objectiveId: "prepare_narrow_lock_request",
          },
        ],
      },
    });
    expect(
      analysis.boards[2].common.cards.map(
        (card: { id: string; source: unknown }) => ({
          id: card.id,
          source: card.source,
        }),
      ),
    ).toEqual([
      {
        id: "lock_sequence",
        source: { kind: "evidence", id: "local_sequence_record" },
      },
      {
        id: "external_credential",
        source: { kind: "evidence", id: "external_maintenance_credential" },
      },
      {
        id: "phone_notification",
        source: { kind: "evidence", id: "victim_phone_notification" },
      },
    ]);
    expect(analysis.boards[2].acceptedSelections).toEqual([
      ["external_credential", "lock_sequence", "phone_notification"],
      ["external_credential", "phone_notification"],
      ["lock_sequence", "phone_notification"],
    ]);
    expect(analysis.boards[2]).toMatchObject({
      common: {
        feedback: {
          incorrectSelections: [
            {
              cards: ["external_credential", "lock_sequence"],
            },
          ],
        },
      },
    });
    expect(readJson("story_catalog.json").authorizations).toEqual([
      {
        id: "narrow_lock_export",
        label: "有限門鎖匯出",
        summary: "允許調閱有限門鎖匯出片段。",
        grantingAuthority: "KAGAMI 證據摘要審查會主理",
      },
    ]);
    expect(JSON.stringify(analysis)).not.toContain("grantAuthorization");
    expect(JSON.stringify(analysis)).not.toContain("narrow_lock_export");
  });

  it("keeps the HPA-265 hearing gate objective, authority, atomic grant, and p4 authorization fence", () => {
    const outRoot = liveOutRoot;
    const readJson = (path: string) =>
      JSON.parse(readFileSync(resolve(outRoot, path), "utf-8"));

    const interrogation = readJson("chapter_1/interrogation_scene_10.json");
    const gate = interrogation.phases.find(
      (phase: { id: string }) => phase.id === "gate",
    );
    const p4 = interrogation.phases.find(
      (phase: { id: string }) => phase.id === "p4",
    );
    const p1 = interrogation.phases.find(
      (phase: { id: string }) => phase.id === "p1",
    );
    const p1CorrectLine = p1.questions
      .find((question: { id: string }) => question.id === "q_p2")
      .testimony.lines.find(
        (line: { id: string }) => line.id === "summary_death_after_miyake",
      );
    expect(p1CorrectLine.onCorrect[0].text).toBe(
      "看這裡！死者手機通知最後點開在二十二點五十八分，還在三宅進場之前，連掛鐘都早早被撞停了。主時間線不能只靠他的動線。",
    );
    expect(gate).toMatchObject({
      id: "gate",
      status: "locked",
      representedAuthority: "KAGAMI 證據摘要審查會主理",
      unlock: {
        op: "and",
        left: { predicate: "phase_completed", id: "p1" },
        right: {
          predicate: "objective_completed",
          id: "prepare_narrow_lock_request",
        },
      },
    });
    expect(gate.questions[0].testimony.lines[0].reveals).toEqual([
      {
        kind: "grantAuthorization",
        authorizationId: "narrow_lock_export",
      },
      { kind: "evidence", id: "approved_clip" },
    ]);
    expect(p4).toMatchObject({
      id: "p4",
      status: "locked",
      unlock: {
        op: "and",
        left: { predicate: "phase_completed", id: "gate" },
        right: {
          predicate: "authorization_granted",
          id: "narrow_lock_export",
        },
      },
    });

    // Regression: p4's contradiction is the gate-granted approved_clip, not
    // local_sequence_record. The Challenge text ("對照核准片段") and the On
    // Wrong Evidence reply ("本機順序沒有被動過手腳") both require this proof
    // order; presenting local_sequence_record must be the wrong path that
    // does not complete p4.
    const p4Line = p4.questions[0].testimony.lines.find(
      (line: { id: string }) => line.id === "summary_doorlock_authentic",
    );
    expect(p4Line.contradiction).toEqual({
      kind: "evidence",
      id: "approved_clip",
    });
    expect(p4Line.contradiction).not.toEqual({
      kind: "evidence",
      id: "local_sequence_record",
    });

    const source = readFileSync(
      resolve(
        repoRoot,
        "docs/stories_plan/chapter_1/interrogation_scene_10.md",
      ),
      "utf-8",
    );
    expect(source).not.toContain("authorization_granted");
  });

  it("keeps the Chapter 1 warning and save-content manifest baseline", () => {
    const outRoot = liveOutRoot;

    expect(hpa257DiagnosticCodes(liveWarnings)).toEqual([]);
    expect(liveWarnings).toHaveLength(1);
    expect(liveWarnings[0]?.sourceFile).toBe(
      resolve(repoRoot, "docs/stories_plan/story_catalog.md"),
    );

    expect({
      warnings: liveWarnings.map(({ code, line, message }) => ({
        code,
        line,
        message,
      })),
      manifest: JSON.parse(
        readFileSync(resolve(outRoot, "save_content_manifest.json"), "utf-8"),
      ),
    }).toMatchSnapshot();

    // Live-content gate: every compiled investigation target must carry a
    // layout placement. `layout: null` renders as the player-visible
    // UNPLACED HOTSPOTS/WITNESSES fallback panel in production, which must
    // never ship on required exploration paths. Scenes without a sidecar
    // compile with `layout: null` for every target, so this catches both a
    // missing sidecar file and missing entries. The gate is scoped to
    // release-gated chapters so an in-progress chapter can still compile
    // and place targets incrementally in the layout editor.
    const RELEASE_GATED_CHAPTERS = new Set(["chapter_1", "chapter_2"]);
    // Every investigation scene the manifest declares for a release-gated
    // chapter must exist as a compiled file on disk — otherwise its targets
    // silently skip the placement gate below.
    const expectedInvestigationFiles = (
      JSON.parse(readFileSync(resolve(outRoot, "chapters.json"), "utf-8")) as {
        chapters: Array<{
          id: string;
          scenes: Array<{ type: string; file: string }>;
        }>;
      }
    ).chapters
      .filter((chapter) => RELEASE_GATED_CHAPTERS.has(chapter.id))
      .flatMap((chapter) =>
        chapter.scenes
          .filter((scene) => scene.type === "investigation")
          .map((scene) => resolve(outRoot, scene.file)),
      );
    expect(
      expectedInvestigationFiles.length,
      "expected release-gated chapters to declare investigation scenes",
    ).toBeGreaterThan(0);
    for (const file of expectedInvestigationFiles) {
      expect(
        existsSync(file),
        `chapters.json lists this investigation scene but its compiled file is missing: ${file}`,
      ).toBe(true);
    }
    const investigationFiles = readdirSync(outRoot)
      .filter((name) => RELEASE_GATED_CHAPTERS.has(name))
      .flatMap((name) =>
        readdirSync(resolve(outRoot, name))
          .filter((file) => /^investigation_scene_.*\.json$/.test(file))
          .map((file) => resolve(outRoot, name, file)),
      );
    const unplaced: string[] = [];
    for (const file of investigationFiles) {
      const scene = JSON.parse(readFileSync(file, "utf-8")) as {
        id: string;
        sublocations: Array<{
          id: string;
          hotspots: Array<{ id: string; layout: unknown }>;
          characters: Array<{ id: string; layout: unknown }>;
        }>;
      };
      for (const sublocation of scene.sublocations) {
        for (const hotspot of sublocation.hotspots) {
          if (hotspot.layout === null) {
            unplaced.push(
              `${scene.id}/${sublocation.id}/hotspot:${hotspot.id}`,
            );
          }
        }
        for (const character of sublocation.characters) {
          if (character.layout === null) {
            unplaced.push(
              `${scene.id}/${sublocation.id}/character:${character.id}`,
            );
          }
        }
      }
    }
    expect(
      unplaced,
      "every live investigation target must have a layout placement; " +
        "unplaced targets render as the production UNPLACED fallback panel",
    ).toEqual([]);
  });

  it("preserves neutral provenance outside the approved production migration", () => {
    // The combined static+docs corpus stays out of the shared beforeAll: a
    // static/stories_plan failure must only fail this test, not the
    // docs-only assertions above.
    liveAssetOutRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-live-assets-"),
    );
    const assets = compile({
      sourceRoot: [
        resolve(repoRoot, "static/stories_plan"),
        resolve(repoRoot, "docs/stories_plan"),
      ],
      outputRoot: liveAssetOutRoot,
      assetConfigRoot: resolve(repoRoot, "static/assets/config"),
      assetOutputRoot: resolve(liveAssetOutRoot, "assets"),
      repoRoot,
    });
    if (!assets.ok) {
      throw new Error(
        "Live corpus compile failed:\n" + formatErrors(assets.errors),
      );
    }
    const outRoot = liveAssetOutRoot;

    const chapters = JSON.parse(
      readFileSync(resolve(outRoot, "chapters.json"), "utf-8"),
    ) as {
      chapters: Array<{
        scenes: Array<{ type: string; file: string }>;
      }>;
    };
    const sceneRecords: Array<{
      kind: "evidence" | "statement";
      id: string;
      provenance: unknown;
    }> = [];
    for (const chapter of chapters.chapters) {
      for (const descriptor of chapter.scenes) {
        if (
          descriptor.type !== "investigation" &&
          descriptor.type !== "interrogation"
        ) {
          continue;
        }
        const scene = JSON.parse(
          readFileSync(resolve(outRoot, descriptor.file), "utf-8"),
        ) as {
          evidenceManifest: Array<{ id: string; provenance: unknown }>;
          statementManifest: Array<{ id: string; provenance: unknown }>;
        };
        sceneRecords.push(
          ...scene.evidenceManifest.map(({ id, provenance }) => ({
            kind: "evidence" as const,
            id,
            provenance,
          })),
          ...scene.statementManifest.map(({ id, provenance }) => ({
            kind: "statement" as const,
            id,
            provenance,
          })),
        );
      }
    }

    const catalog = JSON.parse(
      readFileSync(resolve(outRoot, "story_catalog.json"), "utf-8"),
    ) as {
      sourceGroups: unknown[];
      evidenceIndex: Array<{ id: string; provenance: unknown }>;
      statementsIndex: Array<{ id: string; provenance: unknown }>;
    };
    const catalogRecords = [
      ...catalog.evidenceIndex.map(({ id, provenance }) => ({
        kind: "evidence" as const,
        id,
        provenance,
      })),
      ...catalog.statementsIndex.map(({ id, provenance }) => ({
        kind: "statement" as const,
        id,
        provenance,
      })),
    ];

    expect(sceneRecords.length).toBeGreaterThan(0);
    expect(sceneRecords.map(({ kind, id }) => `${kind}:${id}`).sort()).toEqual(
      catalogRecords.map(({ kind, id }) => `${kind}:${id}`).sort(),
    );
    const migratedProvenance = new Map([
      [
        "evidence:victim_phone_notification",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceGroupId: "victim_phone_device",
          proofCapabilities: ["time"],
        },
      ],
      [
        "evidence:local_sequence_record",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceGroupId: "door_lock_fixed_record",
          proofCapabilities: ["order"],
        },
      ],
      [
        "evidence:external_maintenance_credential",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceGroupId: "door_lock_fixed_record",
          proofCapabilities: ["order", "access"],
        },
      ],
      [
        "evidence:miyake_mother_call_confirmation",
        {
          sourceKind: "digital",
          representationLayer: "summary",
          proceduralStatus: "exhibit",
          completeness: "complete",
          confidence: "corroborated",
          sourceGroupId: null,
          sourceLabel: "電信方通聯核實回覆",
          proofCapabilities: ["time", "source", "procedure"],
          supersedesRecordId: "evidence:miyake_mother_call_log",
        },
      ],
      // Chapter 2 Phase A records are authored with provenance from the
      // start rather than migrated.
      [
        "evidence:mashiro_phone_dock",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
        },
      ],
      [
        "evidence:sponsor_mode_signboard",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
        },
      ],
      [
        "evidence:press_camera_limits",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
        },
      ],
      [
        "evidence:program_composite_label",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          representationLayer: "composite",
          sourceLabel: "轉播車監看畫面",
        },
      ],
      [
        "evidence:silent_challenge_runsheet",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
        },
      ],
      [
        "evidence:platform_archive_rule",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
        },
      ],
      [
        "evidence:raw_buffer_rule",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
        },
      ],
      [
        "evidence:safety_briefing_record",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
        },
      ],
      [
        "evidence:togawa_phone_video",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          representationLayer: "raw",
          proceduralStatus: "lead",
          completeness: "partial",
          confidence: "unverified",
          sourceLabel: "粉絲手機錄影",
        },
      ],
      [
        "evidence:togawa_video_position_check",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "subjective",
          sourceLabel: "相馬現場對照",
        },
      ],
      [
        "evidence:glass_box_kagami_summary",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          representationLayer: "summary",
          sourceLabel: "KAGAMI 證據摘要",
        },
      ],
      [
        "evidence:police_footage_source_list",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
        },
      ],
      [
        "evidence:saegusa_stream_dashboard",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          representationLayer: "summary",
          proceduralStatus: "lead",
          confidence: "unverified",
          sourceLabel: "三枝帳號後台",
        },
      ],
      [
        "evidence:saegusa_studio_window",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "subjective",
          sourceLabel: "相馬現場觀察",
        },
      ],
      [
        "evidence:plaza_sightline_map",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "subjective",
          sourceLabel: "相馬現場觀察",
        },
      ],
      [
        "evidence:staff_leaked_clip",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          representationLayer: "raw",
          proceduralStatus: "lead",
          completeness: "partial",
          confidence: "unverified",
          sourceLabel: "匿名轉貼帳號",
        },
      ],
      [
        "evidence:leaked_clip_caption_timing",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "subjective",
          representationLayer: "composite",
          proceduralStatus: "lead",
          sourceLabel: "早坂比對（平台節目輸出副本）",
        },
      ],
      // Chapter 2 Beat 7 (side alley) records are all leads until the
      // rider's formal statement and the platform confirm them.
      [
        "evidence:rider_deleted_comment",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          completeness: "cropped",
          confidence: "unverified",
          sourceLabel: "拉麵店評論區的轉貼截圖",
        },
      ],
      [
        "evidence:rider_order_record",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          representationLayer: "summary",
          proceduralStatus: "lead",
          completeness: "partial",
          confidence: "unverified",
          sourceLabel: "柚木的外送 App 訂單紀錄",
        },
      ],
      [
        "evidence:alley_side_view_check",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "subjective",
          proceduralStatus: "lead",
          sourceLabel: "相馬現場觀察",
        },
      ],
      [
        "statement:rider_side_view_account",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "testimony",
          proceduralStatus: "lead",
          confidence: "unverified",
          sourceLabel: "柚木陸口述（非正式）",
        },
      ],
      // Chapter 2 Beat 8 (control room and building exterior) records are
      // leads: the defense only photographed or watched them with the
      // police present.
      [
        "evidence:sponsor_audio_routing",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          sourceLabel: "轉播車音訊機架上的路由表（警方在場拍攝）",
        },
      ],
      [
        "evidence:projection_silhouette_board",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          sourceLabel: "玻璃箱內投影輪廓板（警方在場檢視）",
        },
      ],
      [
        "evidence:silhouette_side_view_check",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "subjective",
          proceduralStatus: "lead",
          sourceLabel: "相馬現場觀察",
        },
      ],
      [
        "statement:vendor_projection_setup",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "testimony",
          proceduralStatus: "lead",
          confidence: "unverified",
          sourceLabel: "設備商技術員口述",
        },
      ],
      [
        "evidence:venue_logistics_board",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          sourceLabel: "後場隔板上的後勤配置板（警方在場拍攝）",
        },
      ],
      [
        "evidence:sponsor_maintenance_passcode",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "大樓防災中心的紀錄（警方在場檢視）",
        },
      ],
      [
        "evidence:qa_snapshot_frames",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "設備商提交的低幀率 QA 快照（黑瀨提供副本）",
        },
      ],
      [
        "evidence:m03_door_log",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "大樓防災中心的紀錄（警方在場檢視）",
        },
      ],
      [
        "evidence:mashiro_watch_ping",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "真白手錶帳號的定位紀錄（黑瀨提供副本）",
        },
      ],
      [
        "evidence:service_elevator_b_log",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "大樓防災中心的紀錄（警方在場檢視）",
        },
      ],
      [
        "evidence:fire_door_alarm_log",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "大樓防災中心的紀錄（警方在場檢視）",
        },
      ],
      [
        "evidence:building_night_access_log",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "大樓防災中心的紀錄（警方在場檢視）",
        },
      ],
      [
        "evidence:vacant_floor_traces",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          sourceLabel: "七樓空置樓層地面（警方現場照片，黑瀨提供）",
        },
      ],
      [
        "statement:cleaner_elevator_account",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "testimony",
          proceduralStatus: "lead",
          confidence: "unverified",
          sourceLabel: "商業大樓清潔員口述",
        },
      ],
      [
        "evidence:backup_account_scheduled_statement",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "真白留言用的舊手機（警方在場檢視）",
        },
      ],
      [
        "evidence:mashiro_cloud_activity",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "真白留言用的舊手機（警方在場檢視）",
        },
      ],
      [
        "evidence:mashiro_revenue_table",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          sourceLabel: "真白工作室抽屜裡的資料夾（警方在場檢視）",
        },
      ],
      [
        "evidence:accountant_engagement",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          sourceLabel: "真白工作室抽屜裡的資料夾（警方在場檢視）",
        },
      ],
      [
        "evidence:aoba_viral_screenshot",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          completeness: "cropped",
          sourceLabel: "真白工作室的企劃板",
        },
      ],
      [
        "evidence:aoba_official_database_page",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          completeness: "complete",
          sourceLabel: "真白工作室的企劃板",
        },
      ],
      [
        "evidence:hasumi_schedule_cancellations",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          sourceLabel: "真白工作室牆上的行程表列印",
        },
      ],
      [
        "evidence:mashiro_exit_message",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          completeness: "partial",
          sourceLabel: "警方抽出的真白手機對話紀錄（黑瀨提供一頁）",
        },
      ],
      [
        "evidence:process_channel_roster",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "physical",
          proceduralStatus: "lead",
          sourceLabel: "活動製作手冊（蓮見出借，辯方拍照）",
        },
      ],
      [
        "evidence:incident_comms_log",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "活動方整理的事故通訊紀錄影本（蓮見提供）",
        },
      ],
      [
        "statement:hasumi_after_project_account",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "testimony",
          proceduralStatus: "lead",
          confidence: "unverified",
          sourceLabel: "蓮見透的口述",
        },
      ],
      [
        "evidence:sr2307_submission_record",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "贊助商回覆警方的書面資料（黑瀨提供副本）",
        },
      ],
      [
        "evidence:saegusa_access_check",
        {
          ...NEUTRAL_CASE_RECORD_PROVENANCE,
          sourceKind: "digital",
          proceduralStatus: "lead",
          sourceLabel: "警方向活動方、贊助商與大樓的查核結果（黑瀨提供）",
        },
      ],
    ]);
    // A pin for a record missing from both compiled outputs would never be
    // exercised by the loop below; every named record must exist.
    const recordKeys = new Set(
      sceneRecords.map(({ kind, id }) => `${kind}:${id}`),
    );
    for (const key of migratedProvenance.keys()) {
      expect(
        recordKeys.has(key),
        `migrated provenance pin has no compiled record: ${key}`,
      ).toBe(true);
    }
    for (const record of [...sceneRecords, ...catalogRecords]) {
      const key = `${record.kind}:${record.id}`;
      expect(record.provenance).toEqual(
        migratedProvenance.get(key) ?? NEUTRAL_CASE_RECORD_PROVENANCE,
      );
    }
    expect(catalog.sourceGroups).toEqual([
      {
        id: "door_lock_fixed_record",
        label: "門鎖固定紀錄",
        summary: "依程序固定的同一門鎖本機事件紀錄。",
        members: [
          { kind: "evidence", id: "external_maintenance_credential" },
          { kind: "evidence", id: "local_sequence_record" },
        ],
      },
      {
        id: "victim_phone_device",
        label: "死者手機裝置",
        summary: "從死者手機裝置重新取得的通知紀錄。",
        members: [{ kind: "evidence", id: "victim_phone_notification" }],
      },
    ]);
  }, 120_000);
});

describe("compile (layout warning wiring)", () => {
  // End-to-end test for the orchestrator's non-blocking warning path:
  // a .layout.json sidecar with overlapping hotspot rects must produce a
  // successful compile (warnings are non-blocking) with layoutHotspotOverlap
  // entries in result.warnings. This verifies the full wiring from sidecar
  // parsing → detectLayoutOverlaps → CompileResult.warnings that the CLI
  // (compile-scenes.ts runOnce) prints via console.warn.
  it("returns ok with layoutHotspotOverlap warnings for overlapping hotspot rects", () => {
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-overlap-warn-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-overlap-warn-out-"),
    );
    try {
      const chapterRoot = resolve(sourceRoot, "chapter_1");
      mkdirSync(chapterRoot, { recursive: true });
      writeFileSync(
        resolve(chapterRoot, "chapter.md"),
        "# Chapter 1: Overlap Warn\n\n**Summary:** s\n\n## Scenes\n1. investigation_scene_1.md\n",
      );
      // Reuse the valid fixture's investigation scene — it has hotspots
      // `table` and `window` in sublocation `main_hall`.
      writeFileSync(
        resolve(chapterRoot, "investigation_scene_1.md"),
        readFileSync(
          "packages/scripts/__fixtures__/valid/chapter_1/investigation_scene_1.md",
          "utf-8",
        ),
      );
      // Sidecar with near-identical overlapping `table` and `window` rects
      // (>80% overlap of the smaller rect) and NO intentionalOverlaps opt-out
      // → should trigger layoutHotspotOverlap.
      writeFileSync(
        resolve(chapterRoot, "investigation_scene_1.layout.json"),
        JSON.stringify(
          {
            version: 1,
            sceneId: "investigation_scene_1",
            sublocations: {
              main_hall: {
                hotspots: {
                  table: { kind: "rect", x: 0.1, y: 0.1, w: 0.3, h: 0.3 },
                  window: { kind: "rect", x: 0.11, y: 0.11, w: 0.3, h: 0.3 },
                },
                characters: {},
              },
              back_room: {
                hotspots: {
                  cabinet: { kind: "rect", x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
                },
                characters: {},
              },
            },
          },
          null,
          2,
        ),
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });

      // Warnings are non-blocking — compile must still succeed.
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // The orchestrator must have wired detectLayoutOverlaps output into
      // CompileResult.warnings (the array the CLI prints).
      expect(result.warnings.length).toBeGreaterThan(0);
      const overlapWarnings = result.warnings.filter(
        (w) => w.code === "layoutHotspotOverlap",
      );
      expect(overlapWarnings.length).toBe(1);
      expect(overlapWarnings[0]!.sourceFile).toBe(
        "chapter_1/investigation_scene_1.layout.json",
      );
      expect(overlapWarnings[0]!.message).toContain("table");
      expect(overlapWarnings[0]!.message).toContain("window");
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("returns ok with no warnings when intentionalOverlaps suppresses the overlap", () => {
    const sourceRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-overlap-suppressed-"),
    );
    const outRoot = mkdtempSync(
      resolve(tmpdir(), "scene-compile-overlap-suppressed-out-"),
    );
    try {
      const chapterRoot = resolve(sourceRoot, "chapter_1");
      mkdirSync(chapterRoot, { recursive: true });
      writeFileSync(
        resolve(chapterRoot, "chapter.md"),
        "# Chapter 1: Overlap Suppressed\n\n**Summary:** s\n\n## Scenes\n1. investigation_scene_1.md\n",
      );
      writeFileSync(
        resolve(chapterRoot, "investigation_scene_1.md"),
        readFileSync(
          "packages/scripts/__fixtures__/valid/chapter_1/investigation_scene_1.md",
          "utf-8",
        ),
      );
      // Same near-identical overlapping rects (>80%), but with
      // intentionalOverlaps opt-out → no warning should be emitted.
      writeFileSync(
        resolve(chapterRoot, "investigation_scene_1.layout.json"),
        JSON.stringify(
          {
            version: 1,
            sceneId: "investigation_scene_1",
            sublocations: {
              main_hall: {
                hotspots: {
                  table: { kind: "rect", x: 0.1, y: 0.1, w: 0.3, h: 0.3 },
                  window: { kind: "rect", x: 0.11, y: 0.11, w: 0.3, h: 0.3 },
                },
                characters: {},
                intentionalOverlaps: [{ hotspots: ["table", "window"] }],
              },
              back_room: {
                hotspots: {
                  cabinet: { kind: "rect", x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
                },
                characters: {},
              },
            },
          },
          null,
          2,
        ),
      );

      const result = compile({ sourceRoot, outputRoot: outRoot });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings).toEqual([]);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
});

describe("compile (city map topology)", () => {
  const CITY_MAP = {
    version: 2,
    id: "tokyo",
    backgroundPrompt: "Stylized illustrated Tokyo map at night.",
    regions: [
      {
        id: "kichijoji",
        label: "吉祥寺",
        x: 0.09,
        y: 0.42,
        backgroundPrompt: "Stylized illustrated Kichijoji district at night.",
      },
    ],
    locations: [
      {
        id: "rain_bell_cafe",
        label: "雨鐘咖啡館",
        regionId: "kichijoji",
        x: 0.16,
        y: 0.45,
      },
      {
        id: "kagami_review_room",
        label: "KAGAMI 證據摘要審查室",
        regionId: null,
        x: 0.72,
        y: 0.45,
      },
    ],
  };

  function wrapperMd(h1: string, anchor: string, label: string): string {
    return [
      `# ${h1}`,
      "",
      "- **Summary:** 調查增田圭死亡現場。",
      "- **Map:** tokyo",
      "",
      `## Sub-location: ${label} {#${anchor}}`,
      "- **Status:** unlocked",
      "",
      "[場景：東京調查地圖]",
      "",
      "## Outro",
      "",
    ].join("\n");
  }

  function setupMappedCorpus(
    sourceRoot: string,
    options: {
      cityMap?: object | null;
      scenes?: Array<{ h1: string; anchor: string; label: string }>;
      sceneMapField?: string;
    } = {},
  ): void {
    const chapterDir = resolve(sourceRoot, "chapter_1");
    mkdirSync(chapterDir, { recursive: true });
    const scenes = options.scenes ?? [
      {
        h1: "Scene 2.1: 前往雨鐘咖啡館",
        anchor: "rain_bell_cafe",
        label: "雨鐘咖啡館",
      },
    ];
    writeFileSync(
      resolve(chapterDir, "chapter.md"),
      [
        "# Chapter 1: 地圖章節",
        "",
        "**Summary:** 線性地圖導航測試。",
        "",
        "## Scenes",
        "",
        ...scenes.map(
          (_, i) =>
            `${i + 1}. investigation_scene_map_${String(i + 1).padStart(2, "0")}.md`,
        ),
        "",
      ].join("\n"),
    );
    for (const [i, scene] of scenes.entries()) {
      const md = wrapperMd(scene.h1, scene.anchor, scene.label).replace(
        "- **Map:** tokyo",
        `- **Map:** ${options.sceneMapField ?? "tokyo"}`,
      );
      writeFileSync(
        resolve(
          chapterDir,
          `investigation_scene_map_${String(i + 1).padStart(2, "0")}.md`,
        ),
        md,
      );
    }
    if (options.cityMap !== null) {
      writeFileSync(
        resolve(sourceRoot, "city_map.json"),
        JSON.stringify(options.cityMap ?? CITY_MAP, null, 2) + "\n",
      );
    }
  }

  function readEmittedMap(outRoot: string, file: string): unknown {
    const json = JSON.parse(
      readFileSync(resolve(outRoot, "chapter_1", file), "utf-8"),
    ) as { map?: unknown };
    return json.map;
  }

  it("compiles a mapped scene against one root-level city_map.json", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-ok-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-ok-out-"));
    try {
      setupMappedCorpus(sourceRoot);
      const result = compile({ sourceRoot, outputRoot: outRoot });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }
      expect(
        readEmittedMap(outRoot, "investigation_scene_map_01.json"),
      ).toEqual({
        id: "tokyo",
        backgroundAssetId: null,
        regions: [
          {
            id: "kichijoji",
            label: "吉祥寺",
            x: 0.09,
            y: 0.42,
            backgroundAssetId: null,
          },
        ],
        nodes: [
          {
            sublocationId: "rain_bell_cafe",
            regionId: "kichijoji",
            x: 0.16,
            y: 0.45,
          },
        ],
      });
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("reports both paths for duplicate global map files", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-dup-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-dup-out-"));
    try {
      setupMappedCorpus(sourceRoot);
      const secondRoot = resolve(sourceRoot, "../city-map-dup-second-root");
      mkdirSync(resolve(secondRoot, "chapter_1"), { recursive: true });
      writeFileSync(
        resolve(secondRoot, "city_map.json"),
        JSON.stringify(CITY_MAP, null, 2),
      );
      const result = compile({
        sourceRoot: [sourceRoot, secondRoot],
        outputRoot: outRoot,
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      const dup = result.errors.find((e) => e.code === "duplicateCityMap");
      expect(dup).toBeDefined();
      expect(dup?.message).toContain("city_map.json");
      expect(dup?.message).toContain("city_map.json");
      rmSync(secondRoot, { recursive: true, force: true });
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("fails a mapped scene when no topology exists", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-missing-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-missing-out-"));
    try {
      setupMappedCorpus(sourceRoot, { cityMap: null });
      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(
        result.errors.some((e) => e.code === "cityMapTopologyMissing"),
      ).toBe(true);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("fails a scene map ID that mismatches the topology", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-mismatch-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-mismatch-out-"));
    try {
      setupMappedCorpus(sourceRoot, { sceneMapField: "osaka" });
      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors.some((e) => e.code === "cityMapIdMismatch")).toBe(
        true,
      );
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("fails a sublocation anchor unknown to the topology", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-unknown-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-unknown-out-"));
    try {
      setupMappedCorpus(sourceRoot, {
        scenes: [
          {
            h1: "Scene 2.1: 前往未知地點",
            anchor: "nowhere",
            label: "未知地點",
          },
        ],
      });
      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(
        result.errors.some((e) => e.code === "cityMapUnknownLocation"),
      ).toBe(true);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("fails a sublocation label that mismatches the topology", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-label-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-label-out-"));
    try {
      setupMappedCorpus(sourceRoot, {
        scenes: [
          {
            h1: "Scene 2.1: 前往雨鐘咖啡館",
            anchor: "rain_bell_cafe",
            label: "雨鐘咖啡店",
          },
        ],
      });
      const result = compile({ sourceRoot, outputRoot: outRoot });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors.some((e) => e.code === "cityMapLabelMismatch")).toBe(
        true,
      );
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("compiles a map-less corpus without topology and emits map null", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-mapless-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-mapless-out-"));
    try {
      cpSync("packages/scripts/__fixtures__/valid", sourceRoot, {
        recursive: true,
      });
      const result = compile({ sourceRoot, outputRoot: outRoot });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }
      expect(readEmittedMap(outRoot, "investigation_scene_1.json")).toBeNull();
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("allows unused topology locations", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-unused-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-unused-out-"));
    try {
      // CITY_MAP declares kagami_review_room; only rain_bell_cafe
      // is used by the single mapped scene.
      setupMappedCorpus(sourceRoot);
      const result = compile({ sourceRoot, outputRoot: outRoot });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("reuses canonical coordinates for repeated locations", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-repeat-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-repeat-out-"));
    try {
      setupMappedCorpus(sourceRoot, {
        scenes: [
          {
            h1: "Scene 2.1: 前往雨鐘咖啡館",
            anchor: "rain_bell_cafe",
            label: "雨鐘咖啡館",
          },
          {
            h1: "Scene 3.1: 前往 KAGAMI 證據摘要審查室",
            anchor: "kagami_review_room",
            label: "KAGAMI 證據摘要審查室",
          },
          {
            h1: "Scene 6.1: 返回雨鐘咖啡館",
            anchor: "rain_bell_cafe",
            label: "雨鐘咖啡館",
          },
        ],
      });
      const result = compile({ sourceRoot, outputRoot: outRoot });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }
      expect(
        readEmittedMap(outRoot, "investigation_scene_map_01.json"),
      ).toEqual({
        id: "tokyo",
        backgroundAssetId: null,
        regions: [
          {
            id: "kichijoji",
            label: "吉祥寺",
            x: 0.09,
            y: 0.42,
            backgroundAssetId: null,
          },
        ],
        nodes: [
          {
            sublocationId: "rain_bell_cafe",
            regionId: "kichijoji",
            x: 0.16,
            y: 0.45,
          },
        ],
      });
      expect(
        readEmittedMap(outRoot, "investigation_scene_map_02.json"),
      ).toEqual({
        id: "tokyo",
        backgroundAssetId: null,
        regions: [],
        nodes: [
          {
            sublocationId: "kagami_review_room",
            regionId: null,
            x: 0.72,
            y: 0.45,
          },
        ],
      });
      expect(
        readEmittedMap(outRoot, "investigation_scene_map_03.json"),
      ).toEqual({
        id: "tokyo",
        backgroundAssetId: null,
        regions: [
          {
            id: "kichijoji",
            label: "吉祥寺",
            x: 0.09,
            y: 0.42,
            backgroundAssetId: null,
          },
        ],
        nodes: [
          {
            sublocationId: "rain_bell_cafe",
            regionId: "kichijoji",
            x: 0.16,
            y: 0.45,
          },
        ],
      });
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });

  it("registers the global map background once when assets are enabled", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-assets-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-assets-out-"));
    const assetOutRoot = mkdtempSync(resolve(tmpdir(), "city-map-assets-m-"));
    try {
      setupMappedCorpus(sourceRoot, {
        scenes: [
          {
            h1: "Scene 2.1: 前往雨鐘咖啡館",
            anchor: "rain_bell_cafe",
            label: "雨鐘咖啡館",
          },
          {
            h1: "Scene 3.1: 前往 KAGAMI 證據摘要審查室",
            anchor: "kagami_review_room",
            label: "KAGAMI 證據摘要審查室",
          },
        ],
      });
      const result = compile({
        sourceRoot,
        outputRoot: outRoot,
        assetConfigRoot:
          "packages/scripts/__fixtures__/asset_enabled/assets/config",
        assetOutputRoot: assetOutRoot,
      });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }
      // Assets are enabled, so the map geometry binds the global rasters.
      const emittedMap = readEmittedMap(
        outRoot,
        "investigation_scene_map_01.json",
      ) as {
        backgroundAssetId: string;
        regions: Array<{ id: string; backgroundAssetId: string }>;
      };
      expect(emittedMap.backgroundAssetId).toBe("background.city_map.tokyo");
      expect(emittedMap.regions).toEqual([
        {
          id: "kichijoji",
          label: "吉祥寺",
          x: 0.09,
          y: 0.42,
          backgroundAssetId: "background.city_map.kichijoji",
        },
      ]);
      // Global ownership: one deduped manifest entry per map raster (map +
      // referenced regions), each sourced from the authored topology file.
      const manifest = JSON.parse(
        readFileSync(resolve(assetOutRoot, "manifest.json"), "utf-8"),
      ) as { entries: Array<{ assetId: string; source: unknown }> };
      const mapEntries = manifest.entries.filter((entry) =>
        entry.assetId.startsWith("background.city_map."),
      );
      expect(mapEntries.map((entry) => entry.assetId)).toEqual([
        "background.city_map.tokyo",
        "background.city_map.kichijoji",
      ]);
      for (const entry of mapEntries) {
        expect(entry.source).toEqual({
          globalFile: expect.stringContaining("city_map.json"),
        });
      }
      expect(result.assetReport.requested.background).toBeGreaterThanOrEqual(1);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
      rmSync(assetOutRoot, { recursive: true, force: true });
    }
  });

  it("emits only sublocations authored in the scene", () => {
    const sourceRoot = mkdtempSync(resolve(tmpdir(), "city-map-nodes-"));
    const outRoot = mkdtempSync(resolve(tmpdir(), "city-map-nodes-out-"));
    try {
      setupMappedCorpus(sourceRoot);
      const result = compile({ sourceRoot, outputRoot: outRoot });
      if (!result.ok) {
        throw new Error("Compile failed:\n" + formatErrors(result.errors));
      }
      const map = readEmittedMap(
        outRoot,
        "investigation_scene_map_01.json",
      ) as { nodes: unknown[] };
      expect(map.nodes).toHaveLength(1);
    } finally {
      rmSync(sourceRoot, { recursive: true, force: true });
      rmSync(outRoot, { recursive: true, force: true });
    }
  });
});
