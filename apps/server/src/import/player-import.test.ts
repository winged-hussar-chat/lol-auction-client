import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { readPlayerDrafts } from "./player-import.js";

describe("Excel player import", () => {
  it("reads Chinese column headers and ignores empty rows", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("选手");
    sheet.addRow(["选手ID", "主位置", "次位置1", "次位置2", "次位置3"]);
    sheet.addRow(["P-001", "MID", "JUG", "null", null]);
    sheet.addRow([]);
    const bytes = await workbook.xlsx.writeBuffer();

    const drafts = await readPlayerDrafts(Buffer.from(bytes));
    expect(drafts).toEqual([
      {
        sourceRow: 2,
        id: "P-001",
        primaryPosition: "MID",
        secondaryPositions: ["JUG"],
      },
    ]);
  });

  it("normalizes mixed position labels and compacts secondary positions", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("报名名单");
    sheet.addRow(["选手ID", "主位置", "次位置1", "次位置2", "次位置3", "段位", "参赛宣言", "履历介绍"]);
    sheet.addRow(["captain-pick", "辅助", "打野", "无", "中单", "钻石2", "开混开混", "曾获城市赛冠军"]);

    const bytes = await workbook.xlsx.writeBuffer();
    const drafts = await readPlayerDrafts(Buffer.from(bytes));

    expect(drafts).toEqual([
      {
        sourceRow: 2,
        id: "captain-pick",
        primaryPosition: "SUP",
        secondaryPositions: ["JUG", "MID"],
        rank: "钻石2",
        declaration: "开混开混",
        biography: "曾获城市赛冠军",
      },
    ]);
  });

  it("accepts the registration sheet's alternate headers and biography column", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("报名名单");
    sheet.addRow(["游戏ID", "主选位置", "次选位置1", "次选位置2", "次选位置3", "段位", "参赛宣言", "过往履历介绍(评价仅供参考)"]);
    sheet.addRow(["player-1", "辅助", "打野", "无", "中单", "黄金", "测试宣言", "城市赛经历"]);

    const drafts = await readPlayerDrafts(Buffer.from(await workbook.xlsx.writeBuffer()));

    expect(drafts[0]).toMatchObject({
      id: "player-1",
      primaryPosition: "SUP",
      secondaryPositions: ["JUG", "MID"],
      biography: "城市赛经历",
    });
  });
});
