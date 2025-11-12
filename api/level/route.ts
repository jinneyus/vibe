import { NextResponse } from "next/server";
import { levelSchema } from "../../lib/jsonSchemas";

type LevelRequest = {
  score: number;
  total: number;
  skill_summary: Array<{ skill: string; acc: number }>;
};

const levels = ["L0", "L1", "L2", "L3"] as const;

const determineGlobalLevel = (score: number) => {
  if (score <= 1) return "L0" as const;
  if (score <= 3) return "L1" as const;
  if (score === 4) return "L2" as const;
  return "L3" as const;
};

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as LevelRequest;
    const { score, total, skill_summary } = body;

    if (typeof score !== "number" || typeof total !== "number" || !Array.isArray(skill_summary)) {
      return NextResponse.json({ error: "score, total, skill_summary가 필요합니다." }, { status: 400 });
    }

    const global_level = determineGlobalLevel(score);
    const baseIndex = levels.indexOf(global_level);

    const skill_levels = skill_summary.map(({ skill, acc }) => {
      let levelIndex = baseIndex;
      if (acc < 0.5) {
        levelIndex = Math.max(0, baseIndex - 1);
      }
      return { skill, level: levels[levelIndex] };
    });

    const rationale = `총 ${total}문항 중 ${score}문항 정답으로 ${global_level} 단계로 판정했습니다.`;

    const payload = levelSchema.parse({
      global_level,
      skill_levels,
      rationale
    });

    return NextResponse.json(payload);
  } catch (error) {
    console.error("/api/level error", error);
    return NextResponse.json({ error: "Failed to evaluate level" }, { status: 500 });
  }
}

