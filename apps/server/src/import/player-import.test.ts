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
});
