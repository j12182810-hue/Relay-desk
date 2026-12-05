import type { ActionParams, ActionStep, WorkspaceEntry } from '../types.ts';

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}

export async function fetchWorkspaceFiles(): Promise<WorkspaceEntry[]> {
  const res = await fetch('/api/workspace/files');
  const data = await parseJsonResponse<{ files: WorkspaceEntry[] }>(res);
  return data.files;
}

export async function readWorkspaceFile(relPath: string): Promise<{
  path: string;
  sizeBytes: number;
  updatedAt: string;
  content: string;
}> {
  const res = await fetch(`/api/workspace/file?path=${encodeURIComponent(relPath)}`);
  return parseJsonResponse(res);
}

export async function saveWorkspaceFile(relPath: string, content: string): Promise<void> {
  const res = await fetch('/api/workspace/file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: relPath, content }),
  });
  await parseJsonResponse(res);
}

export async function deleteWorkspaceFile(relPath: string): Promise<void> {
  const res = await fetch(`/api/workspace/file?path=${encodeURIComponent(relPath)}`, {
    method: 'DELETE',
  });
  await parseJsonResponse(res);
}

export async function requestTaskPlan(payload: {
  prompt: string;
  workspaceFiles: string[];
  browserCapabilities: Record<string, string>;
}): Promise<{ model: string; planSummary: string; steps: ActionStep[] }> {
  const res = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function executeWorkspaceStep(payload: {
  actionType: string;
  params: ActionParams;
}): Promise<{ ok: boolean; output: string; data?: unknown; durationMs: number; error?: string }> {
  const res = await fetch('/api/workspace/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, approved: true }),
  });
  return parseJsonResponse(res);
}

export async function summarizeTaskRun(payload: {
  prompt: string;
  steps: Array<{
    title: string;
    actionType: string;
    status: string;
    output?: string;
    error?: string;
  }>;
}): Promise<{ summary: string }> {
  const res = await fetch('/api/summarize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}
