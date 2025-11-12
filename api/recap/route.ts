import { NextResponse } from "next/server";
import OpenAI from "openai";
import { recapSchema } from "../../lib/jsonSchemas";
import { readCurriculumEntries } from "../../lib/dataLoaders";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const recapJsonSchema = {
  name: "recapSchema",
  schema: {
    type: "object",
    properties: {
      bullets: {
        type: "array",
        items: { type: "string" }
      },
      self_check: {
        type: "array",
        items: { type: "string" }
      }
    },
    required: ["bullets", "self_check"],
    additionalProperties: false
  }
};

export async function POST() {
  try {
    if (!process.env.OPENAI_API_KEY) {
      return NextResponse.json({ error: "OPENAI_API_KEY not configured" }, { status: 500 });
    }

    const curriculum = readCurriculumEntries("m1_1");
    const systemPrompt = "너는 중학교 정보 교과 튜터. curriculum만 근거. 허위 금지. 출력은 recapSchema JSON.";

    const response = await client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content: [{ type: "text", text: systemPrompt }]
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: JSON.stringify({ module: "m1_1", curriculum })
            }
          ]
        }
      ],
      response_format: {
        type: "json_schema",
        json_schema: recapJsonSchema
      }
    });

    const raw = response.output_text;
    const parsed = recapSchema.parse(JSON.parse(raw));

    return NextResponse.json(parsed);
  } catch (error) {
    console.error("/api/recap error", error);
    return NextResponse.json({ error: "Failed to generate recap" }, { status: 500 });
  }
}

