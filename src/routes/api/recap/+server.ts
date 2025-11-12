import { json } from '@sveltejs/kit';
import OpenAI from 'openai';
import { env } from '$env/dynamic/private';
import { recapSchema } from '../../../../lib/jsonSchemas';
import { readCurriculumEntries } from '../../../../lib/dataLoaders';

const recapJsonSchema = {
  type: 'json_schema',
  name: 'recapSchema',
  schema: {
    type: 'object',
    properties: {
      bullets: {
        type: 'array',
        items: { type: 'string' }
      },
      self_check: {
        type: 'array',
        items: { type: 'string' }
      }
    },
    required: ['bullets', 'self_check'],
    additionalProperties: false
  }
};

const createClient = () => {
  const apiKey = (env.OPENAI_API_KEY ?? process.env.OPENAI_API_KEY)?.trim();
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
};

export async function POST() {
  try {
    const client = createClient();
    if (!client) {
      return json({ error: 'OPENAI_API_KEY not configured' }, { status: 500 });
    }

    const curriculum = readCurriculumEntries('m1_1');
    const systemPrompt = '너는 중학교 정보 교과 튜터. curriculum만 근거. 허위 금지. 출력은 recapSchema JSON.';

    const response = await client.responses.create({
      model: 'gpt-4.1-mini',
      input: [
        {
          role: 'system',
          content: [{ type: 'input_text', text: systemPrompt }]
        },
        {
          role: 'user',
          content: [{ type: 'input_text', text: JSON.stringify({ module: 'm1_1', curriculum }) }]
        }
      ],
      text: {
        format: recapJsonSchema
      }
    });

    const raw = response.output_text ?? response.output?.[0]?.content?.[0]?.text ?? JSON.stringify(response);

    const parsed = recapSchema.parse(JSON.parse(raw));

    return json(parsed);
  } catch (error) {
    console.error('/api/recap error', error);
    const detail =
      typeof error === 'string'
        ? error
        : error instanceof Error
          ? error.message
          : 'Unknown error';
    return json({ error: 'Failed to generate recap', detail }, { status: 500 });
  }
}

