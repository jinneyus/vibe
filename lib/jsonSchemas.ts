import { z } from "zod";

export const recapSchema = z.object({
  bullets: z.array(z.string().min(1)),
  self_check: z.array(z.string().min(1))
});

const difficultyLevels = z.enum(["L0", "L1", "L2", "L3"]);

export const quizSchema = z.object({
  module: z.string(),
  items: z
    .array(
      z.object({
        id: z.string(),
        skill: z.string(),
        difficulty: difficultyLevels,
        type: z.enum(["short", "mcq", "match"]),
        stem: z.string(),
        choices: z.array(z.string()).optional(),
        answer: z.union([z.string(), z.record(z.string())]),
        aliases: z.array(z.string()).optional(),
        explain: z.string(),
        remedial: z.boolean().optional()
      })
    )
    .min(1)
});

export const gradeSchema = z.object({
  score: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  detail: z
    .array(
      z.object({
        id: z.string(),
        correct: z.boolean(),
        skill: z.string(),
        mistype: z.boolean().optional(),
        feedback: z.string()
      })
    )
    .min(1),
  skill_summary: z
    .array(
      z.object({
        skill: z.string(),
        acc: z.number().min(0).max(1)
      })
    )
});

const levelEnum = z.enum(["L0", "L1", "L2", "L3"]);

export const levelSchema = z.object({
  global_level: levelEnum,
  skill_levels: z
    .array(
      z.object({
        skill: z.string(),
        level: levelEnum
      })
    )
    .min(1),
  rationale: z.string()
});

