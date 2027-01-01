export type RecoveryTopic = {
  storage_path?: unknown;
  storage_bucket?: unknown;
  studio_source?: unknown;
  nombre?: unknown;
  titulo?: unknown;
};
export type RecoveryEssay = {
  id: string;
  nombre?: string;
  fecha?: string;
  duracion?: number;
  temas?: unknown;
};
export type RecoveryJob = {
  id: string;
  ensayo_id: string;
  source_path: string;
  status: string;
  error_code?: string | null;
  created_at?: string;
  updated_at?: string;
  completed_at?: string | null;
};
export type RecoveryItem = { ensayo: RecoveryEssay; jobs: RecoveryJob[] };

export function buildRecoveryItems(
  essays: RecoveryEssay[],
  jobsByEssay: Map<string, RecoveryJob[]>,
): RecoveryItem[] {
  const items: RecoveryItem[] = [];
  for (const essay of essays) {
    const topics = Array.isArray(essay.temas) ? essay.temas as RecoveryTopic[] : [];
    const validPaths = new Set(topics
      .filter(topic => topic && topic.storage_bucket === "ensayos-privado" &&
        typeof topic.storage_path === "string")
      .map(topic => topic.storage_path as string));
    const jobs = (jobsByEssay.get(essay.id) || [])
      .filter(job => validPaths.has(job.source_path))
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    const hasStudioTopic = topics.some(topic =>
      topic?.storage_bucket === "ensayos-privado" &&
      topic?.studio_source === "sala-pro-studio" &&
      typeof topic.storage_path === "string");
    if (jobs.length || hasStudioTopic) items.push({ ensayo: essay, jobs });
  }
  return items.sort((a, b) =>
    String(b.jobs[0]?.created_at || b.ensayo.fecha || "")
      .localeCompare(String(a.jobs[0]?.created_at || a.ensayo.fecha || "")));
}
