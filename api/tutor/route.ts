import { NextResponse } from "next/server";
import OpenAI from "openai";
import { readCurriculumEntries, readItemBank, readSkillMap, type BankItem } from "../../lib/dataLoaders";

const client = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

type TutorAction = "next_question" | "grade_answer" | "summarize";

const skillConceptLines: Record<string, string> = {
  S1: "컴퓨팅 시스템은 하드웨어와 소프트웨어가 함께 문제를 해결하는 장치예요.",
  S2: "하드웨어는 물리 장치, 소프트웨어는 작업을 지시하는 프로그램이에요.",
  S3: "운영체제 같은 시스템 소프트웨어가 하드웨어를 제어하고, 응용 소프트웨어가 사용 목적을 도와요.",
  S4: "센서는 주변 환경 정보를 전기 신호로 바꾸는 장치예요.",
  S5: "피지컬 컴퓨팅은 입력→처리→출력 흐름으로 물리 세계와 상호작용해요.",
  S6: "진위 문제는 개념 정의를 근거로 옳고 그름을 판단해야 해요."
};

const normalizeString = (value: string) =>
  value
    .split(";")
    .map((segment) =>
      segment
        .replace(/[()\[\]{}]/g, "")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase()
    )
    .filter(Boolean)
    .sort()
    .join(";");

const normalizeRecord = (value: Record<string, string>) =>
  Object.entries(value)
    .map(([key, val]) => `${normalizeString(key)}=${normalizeString(val)}`)
    .sort()
    .join("|");

const sanitizeSentence = (value: string) =>
  value
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, " ")
    .replace(/\b(은|는|이|가|을|를|과|와|으로|로|에서|이다|입니다|예요|에요|이에요|였어요|란|이란|란|으로서|으로써|것이다|것입니다|입니다\.)\b/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const toTokenKey = (value: string) =>
  sanitizeSentence(value)
    .split(" ")
    .filter(Boolean)
    .sort()
    .join(" ");

const normalizeValue = (value: unknown): string => {
  if (typeof value === "string") {
    return normalizeString(value);
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return normalizeRecord(value as Record<string, string>);
  }
  return "";
};

const buildReaction = (correct: boolean) => (correct ? "잘했습니다~" : "앗! 다시 생각해보세요");

const pickNextQuestion = (items: BankItem[], exclude: string[]) => {
  const candidates = items.filter((item) => !exclude.includes(item.id));
  if (candidates.length === 0) {
    return null;
  }
  const randomIndex = Math.floor(Math.random() * candidates.length);
  return candidates[randomIndex];
};

const gradeResponse = (item: BankItem, response: unknown) => {
  const acceptableAnswers = [
    item.answer,
    ...(Array.isArray(item.aliases) ? item.aliases : [])
  ];
  const normalizedResponse = normalizeValue(response);
  const correct =
    normalizedResponse.length > 0 &&
    acceptableAnswers.some((answer) => {
      const normalizedAnswer = normalizeValue(answer);
      if (normalizedAnswer === normalizedResponse) {
        return true;
      }
      if (typeof answer === "string" && typeof response === "string") {
        const sanitizedAnswer = sanitizeSentence(answer);
        const sanitizedResponse = sanitizeSentence(response);
        if (
          sanitizedAnswer.length > 0 &&
          sanitizedResponse.length > 0 &&
          (sanitizedResponse.includes(sanitizedAnswer) ||
            sanitizedAnswer.includes(sanitizedResponse))
        ) {
          return true;
        }
        const tokenAnswer = toTokenKey(answer);
        const tokenResponse = toTokenKey(response);
        if (tokenAnswer.length > 0 && tokenAnswer === tokenResponse) {
          return true;
        }
      }
      return false;
    });

  const conceptLine = skillConceptLines[item.skill] ?? item.explain ?? "";

  return {
    correct,
    feedback: correct
      ? `잘했습니다! ${conceptLine}`
      : buildReaction(correct),
    explain: correct ? conceptLine : item.explain,
    correctAnswer: item.answer
  };
};

export async function POST(request: Request) {
  try {
    const payload = await request.json().catch(() => ({}));
    const action: TutorAction = payload.action;
    const moduleId: string = payload.module ?? "m1_1";

    if (!action) {
      return NextResponse.json({ error: "action is required" }, { status: 400 });
    }

    const bank = readItemBank(moduleId);
    const itemMap = new Map(bank.items.map((item) => [item.id, item]));

    if (action === "next_question") {
      const exclude: string[] = Array.isArray(payload.exclude) ? payload.exclude : [];
      const nextQuestion = pickNextQuestion(bank.items, exclude);
      if (!nextQuestion) {
        return NextResponse.json({ done: true });
      }
      const { answer, aliases, ...questionPayload } = nextQuestion;
      return NextResponse.json({
        module: moduleId,
        question: {
          ...questionPayload
        }
      });
    }

    if (action === "grade_answer") {
      const questionId: string | undefined = payload.questionId;
      if (!questionId) {
        return NextResponse.json({ error: "questionId is required" }, { status: 400 });
      }
      const item = itemMap.get(questionId);
      if (!item) {
        return NextResponse.json({ error: "Unknown questionId" }, { status: 404 });
      }

      const result = gradeResponse(item, payload.response);
      return NextResponse.json({
        module: moduleId,
        questionId,
        skill: item.skill,
        result
      });
    }

    if (action === "summarize") {
      const results: Array<{ questionId: string; correct: boolean }> = Array.isArray(payload.results)
        ? payload.results
        : [];
      if (results.length === 0) {
        return NextResponse.json({ error: "results are required for summarize" }, { status: 400 });
      }

      const stats = new Map<
        string,
        { total: number; correct: number; items: BankItem[]; incorrectItems: BankItem[] }
      >();

      for (const entry of results) {
        const item = itemMap.get(entry.questionId);
        if (!item) continue;
        if (!stats.has(item.skill)) {
          stats.set(item.skill, { total: 0, correct: 0, items: [], incorrectItems: [] });
        }
        const stat = stats.get(item.skill)!;
        stat.total += 1;
        if (entry.correct) {
          stat.correct += 1;
        } else {
          stat.incorrectItems.push(item);
        }
        stat.items.push(item);
      }

      const breakdown = Array.from(stats.entries()).map(([skill, stat]) => ({
        skill,
        total: stat.total,
        correct: stat.correct,
        accuracy: stat.total > 0 ? stat.correct / stat.total : 0,
        incorrect_items: stat.incorrectItems.map((item) => ({
          id: item.id,
          stem: item.stem,
          answer: item.answer,
          explain: item.explain
        }))
      }));

      const weakSkills = breakdown.filter((entry) => entry.accuracy < 1);
      const skillMap = readSkillMap(moduleId);
      const skillNameById = new Map(skillMap.map((skill) => [skill.id, skill.name]));

      let explanation = "훌륭해요! 모든 문항을 정확히 풀었습니다.";

      if (weakSkills.length > 0) {
        const curriculum = readCurriculumEntries(moduleId);

        if (client) {
          const response = await client.responses.create({
            model: "gpt-4o-mini",
            input: [
              {
                role: "system",
                content: [
                  {
                    type: "text",
                    text: "너는 중학교 정보 교과 튜터다. 주어진 결과를 바탕으로 학생이 부족한 개념을 3문장 이내로 간단하게 설명하라. 새로운 사실을 만들지 말고, curriculum 데이터와 skill 정보를 근거로만 작성해라."
                  }
                ]
              },
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      module: moduleId,
                      weak_skills: weakSkills.map((entry) => ({
                        skill_id: entry.skill,
                        skill_name: skillNameById.get(entry.skill) ?? entry.skill,
                        accuracy: entry.accuracy,
                        incorrect_examples: entry.incorrect_items
                      })),
                      curriculum
                    })
                  }
                ]
              }
            ]
          });

          explanation = response.output_text.trim();
        } else {
          const parts = weakSkills.map((entry) => {
            const name = skillNameById.get(entry.skill) ?? entry.skill;
            return `${name} 개념을 다시 복습해 보세요. 핵심 포인트: ${entry.incorrect_items
              .map((item) => item.explain)
              .join("; ")}`;
          });
          explanation = parts.join(" ");
        }
      }

      return NextResponse.json({
        module: moduleId,
        summary: {
          breakdown: breakdown.map((entry) => ({
            skill: entry.skill,
            skillName: skillNameById.get(entry.skill) ?? entry.skill,
            total: entry.total,
            correct: entry.correct,
            accuracy: entry.accuracy
          })),
          explanation
        }
      });
    }

    return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (error) {
    console.error("/api/tutor error", error);
    return NextResponse.json({ error: "Failed to process tutor request" }, { status: 500 });
  }
}


