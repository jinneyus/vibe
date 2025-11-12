import { NextResponse } from "next/server";
import OpenAI from "openai";
import { quizSchema } from "../../lib/jsonSchemas";
import { readItemBank, readCurriculumEntries } from "../../lib/dataLoaders";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const quizJsonSchema = {
  name: "quizSchema",
  schema: {
    type: "object",
    properties: {
      module: { type: "string" },
      items: {
        type: "array",
        minItems: 5,
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            skill: { type: "string" },
            difficulty: { type: "string", enum: ["L0", "L1", "L2", "L3"] },
            type: { type: "string", enum: ["short", "mcq", "match"] },
            stem: { type: "string" },
            choices: { type: "array", items: { type: "string" } },
            answer: {
              anyOf: [
                { type: "string" },
                { type: "object", additionalProperties: { type: "string" } }
              ]
            },
            aliases: { type: "array", items: { type: "string" } },
            explain: { type: "string" },
            remedial: { type: "boolean" }
          },
          required: ["id", "skill", "difficulty", "type", "stem", "answer", "explain"],
          additionalProperties: false
        }
      }
    },
    required: ["module", "items"],
    additionalProperties: false
  }
};

export async function POST(request: Request) {
  try {
    const payload = await request.json().catch(() => ({}));
    const moduleId: string = payload.module ?? "m1_1";
    const bank = readItemBank(moduleId);

    if (bank.items.length >= 5) {
      const shuffled = [...bank.items].sort(() => Math.random() - 0.5);
      const items = shuffled.slice(0, 5);
      return NextResponse.json({ module: moduleId, items });
    }

    if (!process.env.OPENAI_API_KEY) {
      return NextResponse.json({ error: "Insufficient items and OpenAI unavailable" }, { status: 500 });
    }

    const curriculum = readCurriculumEntries(moduleId);

    const response = await client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content: [
            {
              type: "text",
              text: "너는 중학교 정보 교과 튜터. curriculum 데이터 근거로 진단 문제를 5개 작성하라."
            }
          ]
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: JSON.stringify({ module: moduleId, curriculum })
            }
          ]
        }
      ],
      response_format: {
        type: "json_schema",
        json_schema: quizJsonSchema
      }
    });

    const generated = quizSchema.parse(JSON.parse(response.output_text));
    return NextResponse.json(generated);
  } catch (error) {
    console.error("/api/diagnostic error", error);
    return NextResponse.json({ error: "Failed to prepare diagnostic" }, { status: 500 });
  }
}

