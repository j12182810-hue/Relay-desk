import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import type { ActionParams, ActionStep, WorkspaceEntry } from './src/types.ts';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_ID = 'gemini-3.1-flash-lite';
const WORKSPACE_ROOT = path.resolve(process.cwd(), 'workspace');
const MAX_READ_BYTES = 512 * 1024;
const MAX_WRITE_BYTES = 1024 * 1024;

function ensureWorkspaceSeed(): void {
  fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });
  const existing = fs.readdirSync(WORKSPACE_ROOT);
  if (existing.length === 0) {
    const readmePath = path.join(WORKSPACE_ROOT, 'README.txt');
    fs.writeFileSync(
      readmePath,
      [
        'Relay Desk Host Workspace',
        '=========================',
        '',
        'All host file commands, text searches, and allowlisted Node utilities',
        'are confined to this workspace directory.',
        '',
        'You can inspect, edit, upload, or delete files here at any time.',
      ].join('\n'),
      'utf8'
    );
  }
}

function resolveWorkspacePath(relPath: string): string {
  if (typeof relPath !== 'string') {
    throw new Error('A valid relative path string is required.');
  }
  const trimmed = relPath.trim();
  if (!trimmed || trimmed.includes('\0') || path.isAbsolute(trimmed)) {
    throw new Error('Invalid workspace path: use a relative path inside the workspace.');
  }
  const normalized = trimmed.replace(/^[/\\]+/, '');
  const resolved = path.resolve(WORKSPACE_ROOT, normalized);
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Access denied: path escapes the confined workspace root.');
  }
  return resolved;
}

function listWorkspaceEntries(dir = WORKSPACE_ROOT, baseRel = ''): WorkspaceEntry[] {
  const entries: WorkspaceEntry[] = [];
  const items = fs.readdirSync(dir, { withFileTypes: true });

  for (const item of items) {
    if (item.name.startsWith('.')) continue;
    const fullPath = path.join(dir, item.name);
    const relPath = baseRel ? `${baseRel}/${item.name}` : item.name;
    const stat = fs.statSync(fullPath);

    if (item.isDirectory()) {
      entries.push({
        name: item.name,
        relativePath: relPath,
        type: 'directory',
        sizeBytes: 0,
        updatedAt: stat.mtime.toISOString(),
      });
      entries.push(...listWorkspaceEntries(fullPath, relPath));
    } else if (item.isFile()) {
      entries.push({
        name: item.name,
        relativePath: relPath,
        type: 'file',
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
      });
    }
  }

  return entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

function buildDirTreeText(dir = WORKSPACE_ROOT, prefix = ''): string {
  const items = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => !d.name.startsWith('.'))
    .sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

  if (items.length === 0 && prefix === '') {
    return '(workspace is empty)';
  }

  const lines: string[] = [];
  items.forEach((item, index) => {
    const isLast = index === items.length - 1;
    const branch = isLast ? '└── ' : '├── ';
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      lines.push(`${prefix}${branch}${item.name}/`);
      lines.push(buildDirTreeText(fullPath, prefix + (isLast ? '    ' : '│   ')));
    } else {
      const size = fs.statSync(fullPath).size;
      lines.push(`${prefix}${branch}${item.name} (${size} B)`);
    }
  });
  return lines.filter(Boolean).join('\n');
}

function searchWorkspaceFiles(query: string): Array<{ path: string; line: number; text: string }> {
  const q = query.trim().toLowerCase();
  if (!q) throw new Error('Search query cannot be empty.');
  const matches: Array<{ path: string; line: number; text: string }> = [];
  const entries = listWorkspaceEntries();

  for (const entry of entries) {
    if (entry.type !== 'file' || entry.sizeBytes > MAX_READ_BYTES) continue;
    const full = resolveWorkspacePath(entry.relativePath);
    const content = fs.readFileSync(full, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((lineText, idx) => {
      if (lineText.toLowerCase().includes(q) && matches.length < 60) {
        matches.push({
          path: entry.relativePath,
          line: idx + 1,
          text: lineText.trim().slice(0, 180),
        });
      }
    });
  }
  return matches;
}

function createAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return {
      status: 500,
      message: 'API key not configured. Add GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'Gemini API permission denied. Check your API key in Settings > Secrets.',
    };
  }
  if (raw.includes('400') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 400,
      message: 'Invalid Gemini API request or key. Verify your key in Settings > Secrets.',
    };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Rate limit reached for Gemini 3.1 Flash-Lite. Wait a moment and try again.',
    };
  }
  if (raw.includes('404') || raw.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: `Model ${MODEL_ID} was not found or is unavailable for this key.`,
    };
  }
  return { status: 500, message: raw || 'Unexpected server error.' };
}

const PLAN_SYSTEM_INSTRUCTION = `You are the command planner for Relay Desk, a careful device and workspace automation workbench.
Your job is to break the user's command into an ordered list of concrete, minimal, safe steps using ONLY the supported action types below.
Every step you emit will be shown to the user with a step preview and explicit permission prompt before it executes.

Supported Browser Actions (executor: "browser"):
- "browser.clipboard_read": Read current text from the user's clipboard. Params: {}
- "browser.clipboard_write": Write text to the user's clipboard. Params: { text }
- "browser.notify": Send a desktop/browser notification. Params: { title, body }
- "browser.geolocation": Read the device's approximate latitude/longitude. Params: {}
- "browser.device_info": Read browser/device environment metadata (platform, language, screen, timezone, online status). Params: {}
- "browser.speak": Speak text aloud via browser text-to-speech. Params: { text, rate? }
- "browser.pick_local_file": Prompt user to pick a file from their device and import/inspect it. Params: {}
- "browser.download_file": Download a generated text/JSON/CSV file to the user's Downloads folder. Params: { filename, content }
- "browser.open_media_check": Request microphone/camera access or enumerate connected audio/video devices. Params: { kind: "audio" | "video" | "devices" }

Supported Host Workspace Actions (executor: "workspace", confined strictly to ./workspace):
- "workspace.list_files": List files inside the host workspace. Params: { subdir? }
- "workspace.read_file": Read a workspace file's contents. Params: { path }
- "workspace.write_file": Create or overwrite a file in the workspace. Params: { path, content }
- "workspace.append_file": Append text to an existing or new file in the workspace. Params: { path, content }
- "workspace.rename_move": Rename or move a file inside the workspace. Params: { fromPath, toPath }
- "workspace.delete_file": Delete a file from the workspace. Params: { path }
- "workspace.search_text": Search text across workspace files. Params: { query }
- "workspace.run_utility": Run a safe allowlisted host utility. Params: { utility: "dir_tree" | "word_count" | "json_validate" | "csv_summary" | "node_eval_file" | "system_env", path? }

Rules:
1. Keep plans concise (1 to 6 steps) and directly actionable.
2. Always match "executor" to the action prefix ("browser" for browser.*, "workspace" for workspace.*).
3. Assign accurate riskLevel: "read" for read/list/inspect/search, "write" for write/append/rename/clipboard_write/download, "system" for delete_file, notify, geolocation, open_media_check, or node_eval_file.
4. Use clear, plain human language in title, rationale, permissionScope, and planSummary. No code comments or sci-fi jargon.
5. Note when a user asks to write or summarize something from a file or clipboard that hasn't been read yet: include the read step first, then the write/notify step with sensible placeholder or draft content so the user can review it before running.
6. If the request asks for an unsupported OS-level action (e.g., modifying system registry or rebooting OS), return zero steps and explain clearly in planSummary what browser/workspace alternatives exist.`;

const PLAN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    planSummary: {
      type: Type.STRING,
      description: 'A 1-2 sentence plain-English summary of the planned workflow.',
    },
    steps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Short imperative step title (3-8 words).',
          },
          rationale: {
            type: Type.STRING,
            description: 'Plain-language reason this step is needed.',
          },
          executor: {
            type: Type.STRING,
            description: 'Either "browser" or "workspace".',
          },
          actionType: {
            type: Type.STRING,
            description: 'Exact supported actionType string.',
          },
          permissionScope: {
            type: Type.STRING,
            description: 'Human-readable permission label, e.g. "Browser · Clipboard Read" or "Workspace · Write File".',
          },
          riskLevel: {
            type: Type.STRING,
            description: '"read", "write", or "system".',
          },
          params: {
            type: Type.OBJECT,
            properties: {
              path: { type: Type.STRING },
              fromPath: { type: Type.STRING },
              toPath: { type: Type.STRING },
              subdir: { type: Type.STRING },
              content: { type: Type.STRING },
              text: { type: Type.STRING },
              query: { type: Type.STRING },
              utility: { type: Type.STRING },
              filename: { type: Type.STRING },
              title: { type: Type.STRING },
              body: { type: Type.STRING },
              kind: { type: Type.STRING },
              rate: { type: Type.NUMBER },
            },
          },
        },
        required: [
          'title',
          'rationale',
          'executor',
          'actionType',
          'permissionScope',
          'riskLevel',
          'params',
        ],
      },
    },
  },
  required: ['planSummary', 'steps'],
};

const VALID_ACTIONS = new Set([
  'browser.clipboard_read',
  'browser.clipboard_write',
  'browser.notify',
  'browser.geolocation',
  'browser.device_info',
  'browser.speak',
  'browser.pick_local_file',
  'browser.download_file',
  'browser.open_media_check',
  'workspace.list_files',
  'workspace.read_file',
  'workspace.write_file',
  'workspace.append_file',
  'workspace.rename_move',
  'workspace.delete_file',
  'workspace.search_text',
  'workspace.run_utility',
]);

async function startServer() {
  ensureWorkspaceSeed();
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: MODEL_ID, workspaceRoot: 'workspace' });
  });

  app.get('/api/workspace/files', (_req, res) => {
    try {
      ensureWorkspaceSeed();
      const files = listWorkspaceEntries();
      res.json({ files });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list files.' });
    }
  });

  app.get('/api/workspace/file', (req, res) => {
    try {
      const relPath = String(req.query.path ?? '');
      const fullPath = resolveWorkspacePath(relPath);
      if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
        return res.status(404).json({ error: 'File not found in workspace.' });
      }
      const stat = fs.statSync(fullPath);
      if (stat.size > MAX_READ_BYTES) {
        return res.status(400).json({ error: 'File exceeds 512 KB preview limit.' });
      }
      const content = fs.readFileSync(fullPath, 'utf8');
      res.json({ path: relPath, sizeBytes: stat.size, updatedAt: stat.mtime.toISOString(), content });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to read file.' });
    }
  });

  app.post('/api/workspace/file', (req, res) => {
    try {
      const { path: relPath, content } = req.body as { path?: string; content?: string };
      if (typeof relPath !== 'string' || typeof content !== 'string') {
        return res.status(400).json({ error: 'Both path and content strings are required.' });
      }
      if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
        return res.status(400).json({ error: 'Content exceeds 1 MB workspace write limit.' });
      }
      const fullPath = resolveWorkspacePath(relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
      const stat = fs.statSync(fullPath);
      res.json({
        ok: true,
        path: relPath,
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to write file.' });
    }
  });

  app.delete('/api/workspace/file', (req, res) => {
    try {
      const relPath = String(req.query.path ?? '');
      const fullPath = resolveWorkspacePath(relPath);
      if (fullPath === WORKSPACE_ROOT) {
        return res.status(400).json({ error: 'Cannot delete workspace root.' });
      }
      if (!fs.existsSync(fullPath)) {
        return res.status(404).json({ error: 'File not found.' });
      }
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        fs.rmSync(fullPath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(fullPath);
      }
      res.json({ ok: true, deleted: relPath });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete file.' });
    }
  });

  app.post('/api/plan', async (req, res) => {
    try {
      const { prompt, workspaceFiles, browserCapabilities } = req.body as {
        prompt?: string;
        workspaceFiles?: string[];
        browserCapabilities?: Record<string, string>;
      };

      if (typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'Please enter a task command.' });
      }
      if (prompt.length > 4000) {
        return res.status(400).json({ error: 'Command prompt must be 4,000 characters or fewer.' });
      }

      const ai = createAiClient();
      const fileList = Array.isArray(workspaceFiles) && workspaceFiles.length > 0
        ? workspaceFiles.slice(0, 60).join(', ')
        : listWorkspaceEntries()
            .map((e) => e.relativePath)
            .slice(0, 60)
            .join(', ') || '(empty)';

      const capSummary = browserCapabilities
        ? Object.entries(browserCapabilities)
            .map(([k, v]) => `${k}: ${v}`)
            .join(', ')
        : 'standard web APIs';

      const userMessage = [
        `User Command: ${prompt.trim()}`,
        `Current Host Workspace Files: ${fileList}`,
        `Current Browser Permission States: ${capSummary}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: MODEL_ID,
        contents: userMessage,
        config: {
          systemInstruction: PLAN_SYSTEM_INSTRUCTION,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: PLAN_RESPONSE_SCHEMA,
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        return res.status(502).json({ error: 'Model returned an empty plan.' });
      }

      const parsed = JSON.parse(rawText) as {
        planSummary?: string;
        steps?: Array<{
          title?: string;
          rationale?: string;
          executor?: string;
          actionType?: string;
          permissionScope?: string;
          riskLevel?: string;
          params?: ActionParams;
        }>;
      };

      const sanitizedSteps: ActionStep[] = (parsed.steps ?? [])
        .filter((s) => s.actionType && VALID_ACTIONS.has(s.actionType))
        .slice(0, 8)
        .map((s, index) => {
          const actionType = s.actionType as ActionStep['actionType'];
          const executor = actionType.startsWith('browser.') ? 'browser' : 'workspace';
          const risk =
            s.riskLevel === 'read' || s.riskLevel === 'write' || s.riskLevel === 'system'
              ? s.riskLevel
              : 'write';

          return {
            id: `step_${Date.now()}_${index + 1}`,
            title: String(s.title || actionType),
            rationale: String(s.rationale || ''),
            executor,
            actionType,
            permissionScope: String(
              s.permissionScope || (executor === 'browser' ? 'Browser API' : 'Host Workspace')
            ),
            riskLevel: risk,
            params: s.params ?? {},
            status: 'pending_approval',
          };
        });

      res.json({
        model: MODEL_ID,
        planSummary: parsed.planSummary || 'Prepared execution steps for your review.',
        steps: sanitizedSteps,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/workspace/execute', async (req, res) => {
    const started = Date.now();
    try {
      const { actionType, params, approved } = req.body as {
        actionType?: string;
        params?: ActionParams;
        approved?: boolean;
      };

      if (approved !== true) {
        return res.status(403).json({ error: 'Explicit step approval is required before execution.' });
      }
      if (!actionType || !actionType.startsWith('workspace.')) {
        return res.status(400).json({ error: 'Invalid workspace actionType.' });
      }

      const p = params ?? {};
      let output = '';
      let data: unknown = undefined;

      switch (actionType) {
        case 'workspace.list_files': {
          const targetDir = p.subdir ? resolveWorkspacePath(p.subdir) : WORKSPACE_ROOT;
          if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
            throw new Error('Target directory does not exist in workspace.');
          }
          const entries = listWorkspaceEntries(
            targetDir,
            p.subdir ? p.subdir.replace(/^[/\\]+/, '') : ''
          );
          data = entries;
          output =
            entries.length === 0
              ? 'Workspace directory is empty.'
              : entries
                  .map((e) => `${e.type === 'directory' ? '[dir] ' : '[file]'} ${e.relativePath} (${e.sizeBytes} B)`)
                  .join('\n');
          break;
        }

        case 'workspace.read_file': {
          const full = resolveWorkspacePath(String(p.path ?? ''));
          if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
            throw new Error(`File not found: ${p.path}`);
          }
          const stat = fs.statSync(full);
          if (stat.size > MAX_READ_BYTES) {
            throw new Error('File exceeds 512 KB read limit.');
          }
          const content = fs.readFileSync(full, 'utf8');
          data = { path: p.path, sizeBytes: stat.size, content };
          output = content;
          break;
        }

        case 'workspace.write_file': {
          const rel = String(p.path ?? '');
          const content = String(p.content ?? p.text ?? '');
          if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
            throw new Error('Content exceeds 1 MB write limit.');
          }
          const full = resolveWorkspacePath(rel);
          fs.mkdirSync(path.dirname(full), { recursive: true });
          fs.writeFileSync(full, content, 'utf8');
          const stat = fs.statSync(full);
          data = { path: rel, sizeBytes: stat.size };
          output = `Wrote ${stat.size} bytes to ${rel}`;
          break;
        }

        case 'workspace.append_file': {
          const rel = String(p.path ?? '');
          const content = String(p.content ?? p.text ?? '');
          const full = resolveWorkspacePath(rel);
          fs.mkdirSync(path.dirname(full), { recursive: true });
          const prefix = fs.existsSync(full) && fs.statSync(full).size > 0 ? '\n' : '';
          fs.appendFileSync(full, prefix + content, 'utf8');
          const stat = fs.statSync(full);
          data = { path: rel, sizeBytes: stat.size };
          output = `Appended ${Buffer.byteLength(content, 'utf8')} bytes to ${rel} (total ${stat.size} B)`;
          break;
        }

        case 'workspace.rename_move': {
          const fromRel = String(p.fromPath ?? '');
          const toRel = String(p.toPath ?? '');
          const fromFull = resolveWorkspacePath(fromRel);
          const toFull = resolveWorkspacePath(toRel);
          if (!fs.existsSync(fromFull)) {
            throw new Error(`Source path not found: ${fromRel}`);
          }
          fs.mkdirSync(path.dirname(toFull), { recursive: true });
          fs.renameSync(fromFull, toFull);
          data = { fromPath: fromRel, toPath: toRel };
          output = `Moved ${fromRel} -> ${toRel}`;
          break;
        }

        case 'workspace.delete_file': {
          const rel = String(p.path ?? '');
          const full = resolveWorkspacePath(rel);
          if (full === WORKSPACE_ROOT) {
            throw new Error('Cannot delete workspace root.');
          }
          if (!fs.existsSync(full)) {
            throw new Error(`File not found: ${rel}`);
          }
          const stat = fs.statSync(full);
          if (stat.isDirectory()) {
            fs.rmSync(full, { recursive: true, force: true });
          } else {
            fs.unlinkSync(full);
          }
          data = { deleted: rel };
          output = `Deleted ${rel}`;
          break;
        }

        case 'workspace.search_text': {
          const query = String(p.query ?? '');
          const matches = searchWorkspaceFiles(query);
          data = matches;
          output =
            matches.length === 0
              ? `No matches found for "${query}".`
              : matches.map((m) => `${m.path}:${m.line}  ${m.text}`).join('\n');
          break;
        }

        case 'workspace.run_utility': {
          const utility = String(p.utility ?? 'dir_tree');
          switch (utility) {
            case 'dir_tree': {
              output = buildDirTreeText();
              break;
            }
            case 'word_count': {
              const full = resolveWorkspacePath(String(p.path ?? ''));
              if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
                throw new Error(`File not found: ${p.path}`);
              }
              const text = fs.readFileSync(full, 'utf8');
              const lines = text.split(/\r?\n/).length;
              const words = text.trim() ? text.trim().split(/\s+/).length : 0;
              const bytes = Buffer.byteLength(text, 'utf8');
              output = `${p.path}: ${lines} lines, ${words} words, ${text.length} chars, ${bytes} bytes`;
              data = { path: p.path, lines, words, chars: text.length, bytes };
              break;
            }
            case 'json_validate': {
              const full = resolveWorkspacePath(String(p.path ?? ''));
              if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
                throw new Error(`File not found: ${p.path}`);
              }
              const parsedJson = JSON.parse(fs.readFileSync(full, 'utf8'));
              const kind = Array.isArray(parsedJson)
                ? `Array (${parsedJson.length} items)`
                : typeof parsedJson === 'object' && parsedJson !== null
                  ? `Object (${Object.keys(parsedJson).length} keys)`
                  : typeof parsedJson;
              output = `Valid JSON (${kind}) in ${p.path}`;
              data = { valid: true, summary: kind };
              break;
            }
            case 'csv_summary': {
              const full = resolveWorkspacePath(String(p.path ?? ''));
              if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
                throw new Error(`File not found: ${p.path}`);
              }
              const lines = fs
                .readFileSync(full, 'utf8')
                .split(/\r?\n/)
                .filter((l) => l.trim().length > 0);
              const headers = lines[0] ? lines[0].split(',').map((h) => h.trim()) : [];
              const rows = Math.max(0, lines.length - 1);
              output = `CSV ${p.path}: ${rows} data rows, ${headers.length} columns (${headers.join(', ')})`;
              data = { headers, rowCount: rows };
              break;
            }
            case 'node_eval_file': {
              const rel = String(p.path ?? '');
              if (!rel.endsWith('.js') && !rel.endsWith('.mjs')) {
                throw new Error('Only .js or .mjs files inside the workspace can be executed.');
              }
              const full = resolveWorkspacePath(rel);
              if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
                throw new Error(`Script not found: ${rel}`);
              }
              const result = await execFileAsync(process.execPath, [full], {
                cwd: WORKSPACE_ROOT,
                timeout: 5000,
                maxBuffer: 256 * 1024,
                env: {
                  PATH: process.env.PATH ?? '',
                  NODE_ENV: 'sandbox',
                },
              });
              const combined = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
              output = combined || '(script exited with code 0 and no output)';
              break;
            }
            case 'system_env': {
              const info = {
                platform: os.platform(),
                arch: os.arch(),
                nodeVersion: process.version,
                cpuCount: os.cpus().length,
                freeMemoryMb: Math.round(os.freemem() / (1024 * 1024)),
                workspaceDir: 'workspace',
              };
              data = info;
              output = Object.entries(info)
                .map(([k, v]) => `${k}: ${v}`)
                .join('\n');
              break;
            }
            default:
              throw new Error(`Unsupported workspace utility: ${utility}`);
          }
          break;
        }

        default:
          throw new Error(`Unsupported workspace action: ${actionType}`);
      }

      res.json({
        ok: true,
        output,
        data,
        durationMs: Date.now() - started,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Workspace execution failed.',
        durationMs: Date.now() - started,
      });
    }
  });

  app.post('/api/summarize', async (req, res) => {
    try {
      const { prompt, steps } = req.body as {
        prompt?: string;
        steps?: Array<{
          title: string;
          actionType: string;
          status: string;
          output?: string;
          error?: string;
        }>;
      };

      if (typeof prompt !== 'string' || !Array.isArray(steps)) {
        return res.status(400).json({ error: 'Invalid summarize payload.' });
      }

      const ai = createAiClient();
      const stepLines = steps
        .map((s, idx) => {
          const detail =
            s.status === 'completed'
              ? `Output: ${(s.output ?? '').slice(0, 600)}`
              : s.status === 'failed'
                ? `Error: ${s.error ?? 'unknown'}`
                : 'Skipped by user';
          return `${idx + 1}. ${s.title} (${s.actionType}) -> ${s.status}. ${detail}`;
        })
        .join('\n');

      const response = await ai.models.generateContent({
        model: MODEL_ID,
        contents: `Original user command: ${prompt}\n\nExecution results:\n${stepLines}`,
        config: {
          systemInstruction:
            'Summarize the completed automation run in 2-3 clear, grounded sentences in plain human prose. Mention exact files modified or permissions skipped. Do not invent outcomes that did not happen.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      res.json({ summary: (response.text ?? '').trim() });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Relay Desk server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
