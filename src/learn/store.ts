import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { readJson, writeJson, type Workspace } from "../core/store.js";
import { LearningBriefSchema, type LearningBrief } from "./types.js";

export async function listBriefs(ws: Workspace): Promise<LearningBrief[]> {
  const dir = ws.learningDir();
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  const briefs: LearningBrief[] = [];
  for (const f of files) briefs.push(await readJson(path.join(dir, f), LearningBriefSchema));
  return briefs;
}

export async function latestApprovedBrief(ws: Workspace): Promise<LearningBrief | undefined> {
  return (await listBriefs(ws)).filter((b) => b.approved).at(-1);
}

export async function saveBrief(ws: Workspace, brief: LearningBrief): Promise<string> {
  const file = path.join(ws.learningDir(), `${brief.id}.json`);
  await writeJson(file, brief);
  return file;
}

export async function approveBrief(ws: Workspace, id: string): Promise<LearningBrief> {
  const file = path.join(ws.learningDir(), `${id}.json`);
  const brief = await readJson(file, LearningBriefSchema);
  const approved = { ...brief, approved: true };
  await writeJson(file, approved);
  return approved;
}
