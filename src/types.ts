export type ExecutorKind = 'browser' | 'workspace';
export type RiskLevel = 'read' | 'write' | 'system';

export type StepStatus =
  | 'pending_approval'
  | 'running'
  | 'completed'
  | 'skipped'
  | 'failed';

export type TaskStatus =
  | 'planning'
  | 'awaiting_approval'
  | 'running'
  | 'completed'
  | 'cancelled';

export type BrowserActionType =
  | 'browser.clipboard_read'
  | 'browser.clipboard_write'
  | 'browser.notify'
  | 'browser.geolocation'
  | 'browser.device_info'
  | 'browser.speak'
  | 'browser.pick_local_file'
  | 'browser.download_file'
  | 'browser.open_media_check';

export type WorkspaceActionType =
  | 'workspace.list_files'
  | 'workspace.read_file'
  | 'workspace.write_file'
  | 'workspace.append_file'
  | 'workspace.rename_move'
  | 'workspace.delete_file'
  | 'workspace.search_text'
  | 'workspace.run_utility';

export type ActionType = BrowserActionType | WorkspaceActionType;

export interface ActionParams {
  path?: string;
  fromPath?: string;
  toPath?: string;
  subdir?: string;
  content?: string;
  text?: string;
  query?: string;
  utility?:
    | 'dir_tree'
    | 'word_count'
    | 'json_validate'
    | 'csv_summary'
    | 'node_eval_file'
    | 'system_env';
  filename?: string;
  title?: string;
  body?: string;
  kind?: 'audio' | 'video' | 'devices';
  rate?: number;
}

export interface ActionStep {
  id: string;
  title: string;
  rationale: string;
  executor: ExecutorKind;
  actionType: ActionType;
  permissionScope: string;
  riskLevel: RiskLevel;
  params: ActionParams;
  status: StepStatus;
  output?: string;
  data?: unknown;
  error?: string;
  executedAt?: string;
  durationMs?: number;
}

export interface TaskRun {
  id: string;
  prompt: string;
  model: string;
  createdAt: string;
  status: TaskStatus;
  planSummary: string;
  steps: ActionStep[];
  finalSummary?: string;
}

export interface WorkspaceEntry {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  sizeBytes: number;
  updatedAt: string;
}

export type PermissionKey =
  | 'notifications'
  | 'clipboard_read'
  | 'clipboard_write'
  | 'geolocation'
  | 'microphone'
  | 'camera'
  | 'file_picker';

export type PermissionStatusValue =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unsupported';

export interface DevicePermissionItem {
  key: PermissionKey;
  label: string;
  apiName: string;
  status: PermissionStatusValue;
  note: string;
}
