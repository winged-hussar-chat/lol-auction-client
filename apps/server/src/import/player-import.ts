import ExcelJS from "exceljs";
import type { PlayerDraft } from "@lol-auction/game-core";

const aliases = {
  id: ["id", "唯一id", "选手id", "游戏id"],
  primary: ["primaryposition", "主位置", "主选位置"],
  secondary1: ["secondaryposition1", "次位置1", "次选位置1", "第一次位置"],
  secondary2: ["secondaryposition2", "次位置2", "次选位置2", "第二次位置"],
  secondary3: ["secondaryposition3", "次位置3", "次选位置3", "第三次位置"],
  rank: ["rank", "段位", "当前段位"],
  declaration: ["declaration", "参赛宣言", "竞选宣言", "宣言"],
  biography: ["biography", "履历介绍", "过往履历介绍", "履历", "经历"],
} as const;

export class ExcelImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExcelImportError";
  }
}

export async function readPlayerDrafts(buffer: Buffer): Promise<PlayerDraft[]> {
  const workbook = new ExcelJS.Workbook();
  const excelBuffer = buffer as unknown as Parameters<typeof workbook.xlsx.load>[0];
  await workbook.xlsx.load(excelBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new ExcelImportError("Excel 文件中没有工作表");

  const headerRow = sheet.getRow(1);
  const headerMap = new Map<string, number>();
  headerRow.eachCell((cell, column) => {
    headerMap.set(normalizeHeader(cell.text), column);
  });

  const columns = {
    id: findColumn(headerMap, aliases.id),
    primary: findColumn(headerMap, aliases.primary),
    secondary1: findColumn(headerMap, aliases.secondary1),
    secondary2: findColumn(headerMap, aliases.secondary2),
    secondary3: findColumn(headerMap, aliases.secondary3),
    rank: findColumn(headerMap, aliases.rank),
    declaration: findColumn(headerMap, aliases.declaration),
    biography: findColumn(headerMap, aliases.biography),
  };
  if (!columns.id || !columns.primary || !columns.secondary1) {
    throw new ExcelImportError(
      "缺少必填列：选手ID、主位置、次位置1（支持对应英文列名）",
    );
  }

  const drafts: PlayerDraft[] = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const values = [columns.id, columns.primary, columns.secondary1].map((column) => cellText(row, column));
    if (values.every((value) => !value)) continue;
    const rank = nullableText(cellText(row, columns.rank));
    const declaration = nullableText(cellText(row, columns.declaration));
    const biography = nullableText(cellText(row, columns.biography));
    drafts.push({
      sourceRow: rowNumber,
      id: values[0] ?? "",
      primaryPosition: normalizePositionLabel(values[1] ?? ""),
      secondaryPositions: [
        normalizePositionLabel(nullablePositionText(values[2] ?? "")),
        normalizePositionLabel(nullablePositionText(cellText(row, columns.secondary2))),
        normalizePositionLabel(nullablePositionText(cellText(row, columns.secondary3))),
      ].filter(Boolean),
      ...(rank ? { rank } : {}),
      ...(declaration ? { declaration } : {}),
      ...(biography ? { biography } : {}),
    });
  }
  if (drafts.length === 0) throw new ExcelImportError("Excel 文件没有选手数据");
  return drafts;
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[（(].*?[）)]/g, "")
    .replace(/[\s_-]/g, "");
}

function findColumn(headers: Map<string, number>, names: readonly string[]): number | undefined {
  for (const name of names) {
    const column = headers.get(normalizeHeader(name));
    if (column) return column;
  }
  return undefined;
}

function cellText(row: ExcelJS.Row, column: number | undefined): string {
  return column ? row.getCell(column).text.trim() : "";
}

function nullablePositionText(value: string): string {
  return nullableText(value);
}

function normalizePositionLabel(value: string): string {
  const normalized = value.trim().toUpperCase().replace(/[\s_-]/g, "");
  const aliases: Record<string, string> = {
    MID: "MID", 中单: "MID", 中路: "MID",
    JUG: "JUG", JG: "JUG", 打野: "JUG",
    ADC: "ADC", AD: "ADC", 下路: "ADC", 射手: "ADC",
    SUP: "SUP", SUPPORT: "SUP", 辅助: "SUP",
  };
  return aliases[normalized] ?? value.trim();
}

function nullableText(value: string): string {
  const normalized = value.trim().toLowerCase();
  return normalized === "null" || normalized === "无" || normalized === "-" ? "" : value.trim();
}
