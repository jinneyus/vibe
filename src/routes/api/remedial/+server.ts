import { json } from '@sveltejs/kit';
import OpenAI from 'openai';
import { env } from '$env/dynamic/private';
import { quizSchema } from '../../../../lib/jsonSchemas';
import { readItemBank, type BankItem, readCurriculumEntries } from '../../../../lib/dataLoaders';

const quizJsonSchema = {
  type: 'json_schema',
  name: 'quizSchema',
  schema: {
    type: 'object',
    properties: {
      module: { type: 'string' },
      items: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            skill: { type: 'string' },
            difficulty: { type: 'string', enum: ['L0', 'L1', 'L2', 'L3'] },
            type: { type: 'string', enum: ['short', 'mcq', 'match'] },
            stem: { type: 'string' },
            choices: { type: 'array', items: { type: 'string' } },
            answer: {
              anyOf: [
                { type: 'string' },
                { type: 'object', additionalProperties: { type: 'string' } }
              ]
            },
            aliases: { type: 'array', items: { type: 'string' } },
            explain: { type: 'string' },
            remedial: { type: 'boolean' }
          },
          required: ['id', 'skill', 'difficulty', 'type', 'stem', 'answer', 'explain'],
          additionalProperties: false
        }
      }
    },
    required: ['module', 'items'],
    additionalProperties: false
  }
};

type RemedialRequest = {
  module?: string;
  detail?: Array<{ id: string; correct: boolean }>;
  skill_summary?: Array<{ skill: string; acc: number }>;
};

const createClient = () => {
  const apiKey = (env.OPENAI_API_KEY ?? process.env.OPENAI_API_KEY)?.trim();
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
};

const shuffle = <T>(list: T[]) => [...list].sort(() => Math.random() - 0.5);

const pickItems = (
  bankItems: BankItem[],
  skills: string[],
  count: number,
  incorrectIds: Set<string>,
  alreadyPicked: Set<string>
) => {
  const candidates = bankItems.filter((item) => skills.includes(item.skill) && !alreadyPicked.has(item.id));
  const prioritized = shuffle(candidates.filter((item) => incorrectIds.has(item.id)));
  const others = shuffle(candidates.filter((item) => !incorrectIds.has(item.id)));
  const combined = [...prioritized, ...others];
  const result: BankItem[] = [];

  for (const item of combined) {
    if (result.length >= count) break;
    alreadyPicked.add(item.id);
    result.push({ ...item, remedial: true });
  }

  return result;
};

const requestNewItems = async (moduleId: string, missing: number, focusSkills: string[]) => {
  const client = createClient();
  if (!client) return [];

  const curriculum = readCurriculumEntries(moduleId);

  const response = await client.responses.create({
    model: 'gpt-4.1-mini',
    input: [
      {
        role: 'system',
        content: [
          {
            type: 'input_text',
            text: '너는 중학교 정보 교과 튜터. curriculum 데이터만 근거로 부족한 remedial 문항을 생성하라.'
          }
        ]
      },
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: JSON.stringify({
              module: moduleId,
              focus_skills: focusSkills,
              required_count: missing,
              curriculum
            })
          }
        ]
      }
    ],
    text: { format: quizJsonSchema }
  });

  const raw =
    response.output_text ??
    response.output?.[0]?.content?.[0]?.text ??
    JSON.stringify(response);

  const generated = quizSchema.parse(JSON.parse(raw));
  return generated.items.map((item) => ({ ...item, remedial: true }));
};

export async function POST({ request }: { request: Request }) {
  try {
    const { module = 'm1_1', detail = [], skill_summary = [] } =
      ((await request.json()) as RemedialRequest) ?? {};

    const bank = readItemBank(module);
    const incorrectIds = new Set(detail.filter((d) => !d.correct).map((d) => d.id));
    const weakSkills = skill_summary.filter((s) => s.acc < 0.6).map((s) => s.skill);
    const maintainSkills = skill_summary.filter((s) => s.acc >= 0.6).map((s) => s.skill);

    const picked = new Set<string>();
    let items: BankItem[] = [];

    if (weakSkills.length > 0) {
      items = [...items, ...pickItems(bank.items, weakSkills, 2, incorrectIds, picked)];
    }

    if (items.length < 2) {
      const fallbackWeak = bank.items.filter((item) => !picked.has(item.id));
      for (const entry of shuffle(fallbackWeak)) {
        if (items.length >= 2) break;
        picked.add(entry.id);
        items.push({ ...entry, remedial: true });
      }
    }

    if (items.length < 3) {
      const skillsForKeep = maintainSkills.length ? maintainSkills : bank.items.map((item) => item.skill);
      const keepItem = pickItems(bank.items, skillsForKeep, 1, incorrectIds, picked);
      items = [...items, ...keepItem];
    }

    if (items.length < 3) {
      const misses = 3 - items.length;
      const focus = weakSkills.length ? weakSkills : maintainSkills;
      const generated = await requestNewItems(module, misses, focus);
      for (const generatorItem of generated) {
        if (items.length >= 3) break;
        items.push(generatorItem);
      }
    }

    if (items.length < 3) {
      return json({ error: '충분한 remedial 문항을 구성하지 못했습니다.' }, { status: 500 });
    }

    return json({ module, items: items.slice(0, 3) });
  } catch (error) {
    console.error('/api/remedial error', error);
    return json({ error: 'Failed to prepare remedial set' }, { status: 500 });
  }
}

