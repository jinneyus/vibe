import fs from "fs";
import path from "path";

export interface CurriculumEntry {
  id: string;
  title: string;
  standard: string;
  source_page: number[];
  summary: string;
  keywords: string[];
  anchor_quotes: string[];
}

export interface BankItem {
  id: string;
  skill: string;
  difficulty: string;
  type: "short" | "mcq" | "match";
  stem: string;
  choices?: string[];
  answer: string | Record<string, string>;
  aliases?: string[];
  explain: string;
  remedial?: boolean;
}

export interface SkillMapEntry {
  id: string;
  name: string;
}

export const readCurriculumEntries = (moduleId: string): CurriculumEntry[] => {
  const moduleSlug = moduleId.startsWith("m") ? `module_${moduleId.slice(1)}` : moduleId;
  const filePath = path.join(process.cwd(), "curriculum", `${moduleSlug}.jsonl`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Curriculum file not found for module ${moduleId}`);
  }
  const lines = fs.readFileSync(filePath, "utf-8").split(/\r?\n/).filter(Boolean);
  return lines.map((line) => JSON.parse(line) as CurriculumEntry);
};

export const readItemBank = (moduleId: string): { module: string; items: BankItem[] } => {
  const filePath = path.join(process.cwd(), "bank", `${moduleId}_items.json`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Item bank not found for module ${moduleId}`);
  }
  const raw = fs.readFileSync(filePath, "utf-8");
  return JSON.parse(raw) as { module: string; items: BankItem[] };
};

export const readSkillMap = (moduleId: string): SkillMapEntry[] => {
  const filePath = path.join(process.cwd(), "configs", "skills_map.json");
  if (!fs.existsSync(filePath)) {
    throw new Error("skills_map.json not found");
  }
  const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as {
    module: string;
    skills: SkillMapEntry[];
  };
  if (raw.module !== moduleId) {
    return raw.skills ?? [];
  }
  return raw.skills ?? [];
};

