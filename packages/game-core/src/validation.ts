import {
  POSITIONS,
  type ImportIssue,
  type Player,
  type PlayerDraft,
  type PlayerValidationResult,
  type Position,
} from "./types.js";

const positionSet = new Set<string>(POSITIONS);

export function validatePlayerDrafts(
  drafts: readonly PlayerDraft[],
  captainCount: number,
): PlayerValidationResult {
  const issues: ImportIssue[] = [];
  const players: Player[] = [];
  const seenIds = new Set<string>();

  for (const draft of drafts) {
    const id = draft.id.trim();
    const primary = normalizePosition(draft.primaryPosition);
    const secondary = draft.secondaryPositions
      .map(normalizePosition)
      .filter((value): value is Position => value !== undefined);

    if (!id) addError(issues, "EMPTY_ID", "选手 ID 不能为空", draft.sourceRow);
    if (id && seenIds.has(id)) {
      addError(issues, "DUPLICATE_ID", `选手 ID ${id} 重复`, draft.sourceRow);
    }
    if (id) seenIds.add(id);
    if (!primary) {
      addError(
        issues,
        "INVALID_PRIMARY_POSITION",
        `主位置 ${draft.primaryPosition || "（空）"} 不合法`,
        draft.sourceRow,
      );
    }

    const rawSecondary = draft.secondaryPositions
      .map((value) => value.trim())
      .filter(Boolean);
    if (rawSecondary.length < 1) {
      addError(issues, "MISSING_SECONDARY_POSITION", "至少需要一个次位置", draft.sourceRow);
    }
    if (rawSecondary.length > 3) {
      addError(issues, "TOO_MANY_SECONDARY_POSITIONS", "次位置最多三个", draft.sourceRow);
    }
    for (const value of rawSecondary) {
      if (!normalizePosition(value)) {
        addError(issues, "INVALID_SECONDARY_POSITION", `次位置 ${value} 不合法`, draft.sourceRow);
      }
    }
    if (primary && secondary.includes(primary)) {
      addError(issues, "SECONDARY_EQUALS_PRIMARY", "次位置不能与主位置相同", draft.sourceRow);
    }
    if (new Set(secondary).size !== secondary.length) {
      addError(issues, "DUPLICATE_SECONDARY_POSITION", "不同次位置不能重复", draft.sourceRow);
    }

    const hasRowError = issues.some(
      (issue) => issue.severity === "ERROR" && issue.sourceRow === draft.sourceRow,
    );
    if (!hasRowError && primary) {
      players.push({
        id,
        primaryPosition: primary,
        secondaryPositions: secondary,
        ...(draft.rank?.trim() ? { rank: draft.rank.trim() } : {}),
        ...(draft.declaration?.trim() ? { declaration: draft.declaration.trim() } : {}),
        ...(draft.biography?.trim() ? { biography: draft.biography.trim() } : {}),
        status: "AVAILABLE",
      });
    }
  }

  const supplyByPosition = Object.fromEntries(
    POSITIONS.map((position) => [
      position,
      players.filter(
        (player) =>
          player.primaryPosition === position || player.secondaryPositions.includes(position),
      ).length,
    ]),
  ) as Record<Position, number>;

  for (const position of POSITIONS) {
    if (supplyByPosition[position] < captainCount) {
      issues.push({
        severity: "WARNING",
        code: "POSITION_SUPPLY_RISK",
        message: `${position} 可担任选手只有 ${supplyByPosition[position]} 人，少于 ${captainCount} 名队长`,
      });
    }
  }

  const requiredPlayers = captainCount * 4;
  if (players.length < requiredPlayers) {
    issues.push({
      severity: "ERROR",
      code: "INSUFFICIENT_PLAYERS",
      message: `选手总数 ${players.length}，少于 ${captainCount} 名队长所需的 ${requiredPlayers} 人`,
    });
  }

  return {
    players,
    issues,
    canStart: !issues.some(({ severity }) => severity === "ERROR"),
    supplyByPosition,
  };
}

function normalizePosition(value: string): Position | undefined {
  const normalized = value.trim().toUpperCase().replace(/[\s_-]/g, "");
  const aliases: Record<string, Position> = {
    MID: "MID", 中单: "MID", 中路: "MID",
    JUG: "JUG", JG: "JUG", 打野: "JUG",
    ADC: "ADC", AD: "ADC", 下路: "ADC", 射手: "ADC",
    SUP: "SUP", SUPPORT: "SUP", 辅助: "SUP",
  };
  const position = aliases[normalized];
  return position && positionSet.has(position) ? position : undefined;
}

function addError(
  issues: ImportIssue[],
  code: string,
  message: string,
  sourceRow: number,
): void {
  issues.push({ severity: "ERROR", code, message, sourceRow });
}
