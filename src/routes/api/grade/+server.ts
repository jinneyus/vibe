import { json } from '@sveltejs/kit';
import OpenAI from 'openai';
import { env } from '$env/dynamic/private';
import { gradeSchema } from '../../../../lib/jsonSchemas';
import type { BankItem } from '../../../../lib/dataLoaders';

const judgeJsonSchema = {
  type: 'json_schema',
  name: 'gradingJudgement',
  schema: {
    type: 'object',
    properties: {
      correct: { type: 'boolean' },
      feedback: { type: 'string' }
    },
    required: ['correct', 'feedback'],
    additionalProperties: false
  }
};

type GradeRequest = {
  module: string;
  items: BankItem[];
  responses: Record<string, string | undefined>;
};

const createClient = () => {
  const apiKey = (env.OPENAI_API_KEY ?? process.env.OPENAI_API_KEY)?.trim();
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
};

const normalize = (value: string) => value.replace(/\s+/g, '').toLowerCase();

const compareShortAnswer = (item: BankItem, userAnswer: string): { correct: boolean; mistype?: boolean } => {
  const expectedParts = String(item.answer)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  const userParts = userAnswer.split(';').map((part) => part.trim()).filter(Boolean);

  if (expectedParts.length > 1) {
    const sortedExpected = [...expectedParts].map(normalize).sort();
    const sortedUser = [...userParts].map(normalize).sort();
    const correct = JSON.stringify(sortedExpected) === JSON.stringify(sortedUser);
    return { correct, mistype: correct && JSON.stringify(expectedParts) !== JSON.stringify(userParts) };
  }

  const expectedNormalized = normalize(String(item.answer));
  const userNormalized = normalize(userAnswer);
  const aliasMatch = (item.aliases ?? []).some((alias) => normalize(alias) === userNormalized);
  const correct = expectedNormalized === userNormalized || aliasMatch;
  return { correct, mistype: correct && String(item.answer).trim() !== userAnswer.trim() };
};

const normalizePairList = (value: string) => {
  return value
    .split(',')
    .map((segment) => segment.split('=').map((part) => part.trim()))
    .filter(([lhs, rhs]) => lhs && rhs)
    .map(([lhs, rhs]) => [normalize(lhs), normalize(rhs)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
};

const gradeMatchAnswer = (item: BankItem, userAnswer: string) => {
  const expected = normalizePairList(String(item.answer));
  const actual = normalizePairList(userAnswer);
  const correct =
    expected.length > 0 &&
    expected.length === actual.length &&
    expected.every(([lhs, rhs], index) => {
      const [lhsActual, rhsActual] = actual[index];
      return lhs === lhsActual && rhs === rhsActual;
    });

  return {
    correct,
    feedback: correct ? '정답입니다!' : item.explain
  };
};

const gradeLocally = (item: BankItem, userAnswer: string | undefined) => {
  if (userAnswer == null) {
    return { correct: false, feedback: '미응답입니다.' };
  }

  if (item.type === 'mcq') {
    const correct = String(item.answer).trim() === userAnswer.trim();
    return { correct, feedback: correct ? '정답입니다!' : item.explain };
  }

  if (item.type === 'short') {
    const { correct, mistype } = compareShortAnswer(item, userAnswer);
    return {
      correct,
      feedback: correct ? (mistype ? '거의 완벽해요. 철자만 주의하세요.' : '정답입니다!') : item.explain,
      mistype
    };
  }

  if (item.type === 'match') {
    return gradeMatchAnswer(item, userAnswer);
  }

  return null;
};

const judgeWithOpenAI = async (item: BankItem, userAnswer: string) => {
  const client = createClient();
  if (!client) {
    return {
      correct: false,
      feedback: `${item.explain}`
    };
  }

  const response = await client.responses.create({
    model: 'gpt-4.1-mini',
    input: [
      {
        role: 'system',
        content: [
          {
            type: 'input_text',
            text: '너는 중학교 정보 교과 튜터. curriculum 근거 답안을 평가하되, 판정과 1줄 피드백만 JSON으로 출력하라.'
          }
        ]
      },
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: JSON.stringify({
              stem: item.stem,
              expected_answer: item.answer,
              user_answer: userAnswer,
              explain: item.explain
            })
          }
        ]
      }
    ],
    text: { format: judgeJsonSchema }
  });

  const raw =
    response.output_text ??
    response.output?.[0]?.content?.[0]?.text ??
    JSON.stringify(response);

  return JSON.parse(raw) as { correct: boolean; feedback: string };
};

export async function POST({ request }: { request: Request }) {
  try {
    const { module, items, responses } = (await request.json()) as GradeRequest;

    if (!items || !responses) {
      return json({ error: 'items와 responses가 필요합니다.' }, { status: 400 });
    }

    const detail: Array<{
      id: string;
      correct: boolean;
      skill: string;
      mistype?: boolean;
      feedback: string;
    }> = [];

    let score = 0;

    for (const item of items) {
      const userAnswer = responses[item.id];
      const local = gradeLocally(item, userAnswer);

      if (local && local.correct) {
        score += 1;
        detail.push({
          id: item.id,
          correct: true,
          skill: item.skill,
          mistype: local.mistype,
          feedback: local.feedback
        });
        continue;
      }

      if (local && !local.correct && (!userAnswer || item.type === 'mcq')) {
        detail.push({
          id: item.id,
          correct: false,
          skill: item.skill,
          feedback: local.feedback
        });
        continue;
      }

      if (!userAnswer) {
        detail.push({
          id: item.id,
          correct: false,
          skill: item.skill,
          feedback: '응답이 없어 정답을 확인해 보세요.'
        });
        continue;
      }

      const openAIResult = await judgeWithOpenAI(item, userAnswer);
      if (openAIResult.correct) {
        score += 1;
      }
      detail.push({
        id: item.id,
        correct: openAIResult.correct,
        skill: item.skill,
        feedback: openAIResult.feedback
      });
    }

    const total = items.length;
    const skillMap = new Map<string, { correct: number; total: number }>();
    for (const entry of detail) {
      const bucket = skillMap.get(entry.skill) ?? { correct: 0, total: 0 };
      bucket.total += 1;
      if (entry.correct) bucket.correct += 1;
      skillMap.set(entry.skill, bucket);
    }

    const skill_summary = Array.from(skillMap.entries()).map(([skill, value]) => ({
      skill,
      acc: value.total === 0 ? 0 : value.correct / value.total
    }));

    const payload = gradeSchema.parse({
      score,
      total,
      detail,
      skill_summary
    });

    return json(payload);
  } catch (error) {
    console.error('/api/grade error', error);
    return json({ error: 'Failed to grade responses' }, { status: 500 });
  }
}

