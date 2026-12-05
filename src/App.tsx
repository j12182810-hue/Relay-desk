import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  FolderOpen,
  History,
  Loader2,
  RotateCcw,
  ShieldCheck,
  TerminalSquare,
} from 'lucide-react';
import type {
  ActionParams,
  ActionStep,
  BrowserActionType,
  DevicePermissionItem,
  PermissionKey,
  TaskRun,
  WorkspaceEntry,
} from './types.ts';
import {
  executeBrowserAction,
  queryDevicePermissions,
  requestSinglePermission,
} from './lib/devicePermissions.ts';
import {
  executeWorkspaceStep,
  fetchWorkspaceFiles,
  requestTaskPlan,
  saveWorkspaceFile,
  summarizeTaskRun,
} from './lib/workspaceApi.ts';
import { Sidebar } from './components/Sidebar.tsx';
import { StepApprovalCard } from './components/StepApprovalCard.tsx';
import { WorkspaceInspector } from './components/WorkspaceInspector.tsx';
import { AuditLogView } from './components/AuditLogView.tsx';

type ActiveTab = 'queue' | 'workspace' | 'permissions' | 'audit';

const HISTORY_STORAGE_KEY = 'relay_desk_audit_history_v1';

const STARTER_COMMANDS = [
  'Inspect my browser and device environment, then save a report to workspace/device-report.txt',
  'Read my clipboard text and save it to notes/clipboard.txt',
  'List all workspace files and run a directory tree summary',
  'Check my approximate location and send a desktop notification with the coordinates',
];

function loadSavedHistory(): TaskRun[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('queue');
  const [permissions, setPermissions] = useState<DevicePermissionItem[]>([]);
  const [permissionNote, setPermissionNote] = useState<string | null>(null);
  const [files, setFiles] = useState<WorkspaceEntry[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);

  const [promptInput, setPromptInput] = useState('');
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [activeRun, setActiveRun] = useState<TaskRun | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [history, setHistory] = useState<TaskRun[]>(() => loadSavedHistory());

  // Fallback local file picker input for browser.pick_local_file inside iframes
  const localPickerInputRef = useRef<HTMLInputElement | null>(null);
  const pendingFileResolverRef = useRef<
    ((val: { name: string; content: string; sizeBytes: number } | null) => void) | null
  >(null);

  const refreshPermissions = useCallback(async () => {
    const list = await queryDevicePermissions();
    setPermissions(list);
  }, []);

  const refreshFiles = useCallback(async () => {
    try {
      const list = await fetchWorkspaceFiles();
      setFiles(list);
    } catch {
      // Sidebar handles empty state cleanly
    }
  }, []);

  useEffect(() => {
    void refreshPermissions();
    void refreshFiles();
  }, [refreshPermissions, refreshFiles]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 50)));
    } catch {
      // Ignore quota errors
    }
  }, [history]);

  const handleRequestPermission = async (key: PermissionKey) => {
    const res = await requestSinglePermission(key);
    setPermissionNote(res.message);
    await refreshPermissions();
  };

  const handleUploadToWorkspace = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      await saveWorkspaceFile(file.name, text);
      await refreshFiles();
      setSelectedFilePath(file.name);
      setActiveTab('workspace');
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Failed to upload file.');
    }
  };

  const triggerLocalFilePickerFallback = () => {
    return new Promise<{ name: string; content: string; sizeBytes: number } | null>((resolve) => {
      pendingFileResolverRef.current = resolve;
      localPickerInputRef.current?.click();
    });
  };

  const handleLocalPickerChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const resolver = pendingFileResolverRef.current;
    pendingFileResolverRef.current = null;
    if (!resolver) return;
    if (!file) {
      resolver(null);
      return;
    }
    try {
      const content = await file.text();
      resolver({ name: file.name, content, sizeBytes: file.size });
    } catch {
      resolver(null);
    }
  };

  const handlePlanCommand = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || planning) return;

    setPlanning(true);
    setPlanError(null);

    try {
      const capMap: Record<string, string> = {};
      permissions.forEach((p) => {
        capMap[p.key] = p.status;
      });

      const plan = await requestTaskPlan({
        prompt: trimmed,
        workspaceFiles: files.filter((f) => f.type === 'file').map((f) => f.relativePath),
        browserCapabilities: capMap,
      });

      const newRun: TaskRun = {
        id: `run_${Date.now()}`,
        prompt: trimmed,
        model: plan.model,
        createdAt: new Date().toISOString(),
        status: plan.steps.length > 0 ? 'awaiting_approval' : 'completed',
        planSummary: plan.planSummary,
        steps: plan.steps,
      };

      setActiveRun(newRun);
      setActiveTab('queue');

      if (plan.steps.length === 0) {
        setHistory((prev) => [newRun, ...prev]);
      }
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Could not generate a plan.');
    } finally {
      setPlanning(false);
    }
  };

  const finalizeRunIfDone = useCallback(async (run: TaskRun) => {
    const anyPending = run.steps.some(
      (s) => s.status === 'pending_approval' || s.status === 'running'
    );
    if (anyPending) return;

    const completedRun: TaskRun = { ...run, status: 'completed' };
    setActiveRun(completedRun);
    setSummarizing(true);

    try {
      const { summary } = await summarizeTaskRun({
        prompt: completedRun.prompt,
        steps: completedRun.steps.map((s) => ({
          title: s.title,
          actionType: s.actionType,
          status: s.status,
          output: s.output,
          error: s.error,
        })),
      });
      const finalized = { ...completedRun, finalSummary: summary };
      setActiveRun(finalized);
      setHistory((prev) => [finalized, ...prev.filter((r) => r.id !== finalized.id)]);
    } catch {
      setHistory((prev) => [completedRun, ...prev.filter((r) => r.id !== completedRun.id)]);
    } finally {
      setSummarizing(false);
    }
  }, []);

  const handleUpdateStepParams = (stepId: string, nextParams: ActionParams) => {
    setActiveRun((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        steps: prev.steps.map((s) => (s.id === stepId ? { ...s, params: nextParams } : s)),
      };
    });
  };

  const handleApproveStep = async (stepId: string) => {
    if (!activeRun) return;
    const step = activeRun.steps.find((s) => s.id === stepId);
    if (!step || step.status !== 'pending_approval') return;

    const markRunning: TaskRun = {
      ...activeRun,
      status: 'running',
      steps: activeRun.steps.map((s) => (s.id === stepId ? { ...s, status: 'running' } : s)),
    };
    setActiveRun(markRunning);

    let updatedStep: ActionStep;
    try {
      if (step.executor === 'browser') {
        const res = await executeBrowserAction(
          step.actionType as BrowserActionType,
          step.params,
          triggerLocalFilePickerFallback
        );
        updatedStep = {
          ...step,
          status: 'completed',
          output: res.output,
          data: res.data,
          durationMs: res.durationMs,
          executedAt: new Date().toISOString(),
        };
        await refreshPermissions();
      } else {
        const res = await executeWorkspaceStep({
          actionType: step.actionType,
          params: step.params,
        });
        updatedStep = {
          ...step,
          status: 'completed',
          output: res.output,
          data: res.data,
          durationMs: res.durationMs,
          executedAt: new Date().toISOString(),
        };
        await refreshFiles();
      }
    } catch (err) {
      updatedStep = {
        ...step,
        status: 'failed',
        error: err instanceof Error ? err.message : 'Step execution failed.',
        executedAt: new Date().toISOString(),
      };
      await refreshPermissions();
    }

    const nextRun: TaskRun = {
      ...markRunning,
      status: 'awaiting_approval',
      steps: markRunning.steps.map((s) => (s.id === stepId ? updatedStep : s)),
    };
    setActiveRun(nextRun);
    await finalizeRunIfDone(nextRun);
  };

  const handleSkipStep = async (stepId: string) => {
    if (!activeRun) return;
    const nextRun: TaskRun = {
      ...activeRun,
      steps: activeRun.steps.map((s) =>
        s.id === stepId
          ? { ...s, status: 'skipped', executedAt: new Date().toISOString() }
          : s
      ),
    };
    setActiveRun(nextRun);
    await finalizeRunIfDone(nextRun);
  };

  const handleCancelRemaining = async () => {
    if (!activeRun) return;
    const nextRun: TaskRun = {
      ...activeRun,
      status: 'cancelled',
      steps: activeRun.steps.map((s) =>
        s.status === 'pending_approval' ? { ...s, status: 'skipped' } : s
      ),
    };
    setActiveRun(nextRun);
    await finalizeRunIfDone(nextRun);
  };

  const handleNewTask = () => {
    setActiveRun(null);
    setPlanError(null);
    setPromptInput('');
    setActiveTab('queue');
  };

  const firstPendingIndex = activeRun
    ? activeRun.steps.findIndex((s) => s.status === 'pending_approval')
    : -1;

  const latestCompletedOutput = activeRun
    ? [...activeRun.steps]
        .reverse()
        .find((s) => s.status === 'completed' && typeof s.output === 'string')?.output
    : undefined;

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F2EE] text-[#2B2A27] overflow-x-hidden">
      {/* Hidden input for iframe-safe local file picking */}
      <input
        ref={localPickerInputRef}
        type="file"
        tabIndex={-1}
        className="sr-only"
        onChange={handleLocalPickerChange}
        aria-hidden="true"
      />

      {/* Top Bar: Compact on smartphone (Brand + New Task), Full 3-Zone on md+ */}
      <header className="sticky top-0 z-30 h-12 md:h-14 px-4 md:px-6 border-b border-[#DCD9D0] bg-[#FAF9F6] flex items-center justify-between gap-4 md:gap-8 shrink-0">
        {/* Zone 1: Single text wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className="text-[16px] font-semibold tracking-tight text-[#2B2A27] whitespace-nowrap shrink-0"
        >
          Relay Desk
        </button>

        {/* Zone 2: Clean single-line navigation links (Desktop / Tablet) */}
        <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`py-1 border-b transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'queue' || activeTab === 'permissions'
                ? 'border-[#2B2A27] text-[#2B2A27]'
                : 'border-transparent text-[#52504A] hover:text-[#2B2A27]'
            }`}
          >
            Command Queue
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('workspace')}
            className={`py-1 border-b transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'workspace'
                ? 'border-[#2B2A27] text-[#2B2A27]'
                : 'border-transparent text-[#52504A] hover:text-[#2B2A27]'
            }`}
          >
            Workspace Files
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`py-1 border-b transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'audit'
                ? 'border-[#2B2A27] text-[#2B2A27]'
                : 'border-transparent text-[#52504A] hover:text-[#2B2A27]'
            }`}
          >
            Audit Log
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleNewTask}
            className="px-3.5 py-1.5 md:px-4 md:py-2 rounded-md bg-[#4E564C] text-[#FAF9F6] text-[12px] md:text-[13px] font-medium hover:bg-[#3F463D] transition-colors whitespace-nowrap shrink-0"
          >
            New Task
          </button>
        </div>
      </header>

      {/* Main Layout: Sidebar (md+) + Content Canvas */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 min-w-0">
        <Sidebar
          permissions={permissions}
          permissionNote={permissionNote}
          onRequestPermission={handleRequestPermission}
          onRefreshPermissions={refreshPermissions}
          files={files}
          selectedFilePath={selectedFilePath}
          onSelectFile={(relPath) => {
            setSelectedFilePath(relPath);
            setActiveTab('workspace');
          }}
          onCreateNewFile={() => {
            setSelectedFilePath(null);
            setActiveTab('workspace');
          }}
          onUploadFile={handleUploadToWorkspace}
          onRefreshFiles={refreshFiles}
        />

        <main className="flex-1 min-w-0 overflow-y-auto px-4 py-5 pb-20 md:p-6 md:pb-8 lg:p-8">
          <div className="max-w-[920px] mx-auto min-w-0">
            {(activeTab === 'queue' || activeTab === 'permissions') && (
              <>
                {activeTab === 'permissions' && (
                  <div className="md:hidden mb-6">
                    <Sidebar
                      mobileView
                      permissions={permissions}
                      permissionNote={permissionNote}
                      onRequestPermission={handleRequestPermission}
                      onRefreshPermissions={refreshPermissions}
                      files={files}
                      selectedFilePath={selectedFilePath}
                      onSelectFile={(relPath) => {
                        setSelectedFilePath(relPath);
                        setActiveTab('workspace');
                      }}
                      onCreateNewFile={() => {
                        setSelectedFilePath(null);
                        setActiveTab('workspace');
                      }}
                      onUploadFile={handleUploadToWorkspace}
                      onRefreshFiles={refreshFiles}
                    />
                  </div>
                )}

                {activeTab === 'queue' && (
                  <div className="space-y-6 min-w-0">
                    {/* Command Composer */}
                    <section className="rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] p-4 sm:p-5 min-w-0">
                      <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 sm:gap-2 mb-3">
                        <h1 className="text-[18px] sm:text-[20px] font-semibold text-[#2B2A27]">
                          Task Automation Workbench
                        </h1>
                        <span className="text-[12px] text-[#726F66]">
                          Gemini 3.1 Flash-Lite · Prompt per action
                        </span>
                      </div>

                      <form onSubmit={handlePlanCommand} className="space-y-3">
                        <textarea
                          rows={3}
                          value={promptInput}
                          onChange={(e) => setPromptInput(e.target.value)}
                          onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                              void handlePlanCommand();
                            }
                          }}
                          placeholder="Describe a device or workspace task, e.g. 'Read my clipboard, save a summary to notes/clip.txt, and notify me'"
                          className="w-full rounded-md border border-[#DCD9D0] bg-[#F3F2EE] p-3 text-[14px] text-[#2B2A27] placeholder:text-[#726F66] focus:border-[#4E564C] focus:outline-none"
                        />

                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <span className="text-[12px] text-[#726F66] leading-snug">
                            Every planned step pauses for your review before running.
                          </span>
                          <button
                            type="submit"
                            disabled={planning || !promptInput.trim()}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 rounded-md bg-[#4E564C] text-[#FAF9F6] text-[13px] font-medium hover:bg-[#3F463D] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 w-full sm:w-auto"
                          >
                            {planning ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Planning Steps...
                              </>
                            ) : (
                              <>
                                Plan Steps
                                <ArrowRight className="w-4 h-4" />
                              </>
                            )}
                          </button>
                        </div>
                      </form>

                      {planError && (
                        <div className="mt-3 rounded-md border border-[#8F423B]/40 bg-[#F3F2EE] px-3.5 py-2.5 text-[13px] text-[#8F423B] break-words">
                          {planError}
                        </div>
                      )}
                    </section>

                    {/* Starter Tasks when no active run */}
                    {!activeRun && !planning && (
                      <section className="space-y-2.5">
                        <h2 className="text-[13px] font-medium text-[#52504A]">
                          Suggested Commands
                        </h2>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {STARTER_COMMANDS.map((example) => (
                            <button
                              key={example}
                              type="button"
                              onClick={() => setPromptInput(example)}
                              className="rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] p-3.5 text-left text-[13px] text-[#2B2A27] hover:bg-[#EAE8E2]/60 transition-colors leading-snug break-words"
                            >
                              {example}
                            </button>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Active Run & Step Approval Queue */}
                    {activeRun && (
                      <section className="space-y-4 min-w-0">
                        <div className="rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] p-4 min-w-0">
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#726F66] tabular-nums">
                                <span>Active Run</span>
                                <span aria-hidden="true">·</span>
                                <span>{activeRun.model}</span>
                                <span aria-hidden="true">·</span>
                                <span>{activeRun.steps.length} steps</span>
                              </div>
                              <p className="text-[14px] font-medium text-[#2B2A27] break-words">
                                {activeRun.planSummary}
                              </p>
                            </div>

                            {firstPendingIndex !== -1 ? (
                              <button
                                type="button"
                                onClick={handleCancelRemaining}
                                className="px-3 py-1.5 rounded-md border border-[#DCD9D0] text-[12px] font-medium text-[#52504A] hover:bg-[#EAE8E2] transition-colors whitespace-nowrap shrink-0 self-start"
                              >
                                Cancel Remaining
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={handleNewTask}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#DCD9D0] text-[12px] font-medium text-[#52504A] hover:bg-[#EAE8E2] transition-colors whitespace-nowrap shrink-0 self-start"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Clear Run
                              </button>
                            )}
                          </div>

                          {(summarizing || activeRun.finalSummary) && (
                            <div className="mt-3.5 pt-3.5 border-t border-[#DCD9D0]">
                              <p className="text-[12px] font-medium text-[#46694F] mb-1">
                                Run Summary
                              </p>
                              {summarizing ? (
                                <p className="text-[13px] text-[#726F66]">
                                  Summarizing execution results...
                                </p>
                              ) : (
                                <p className="text-[13px] text-[#2B2A27] leading-relaxed break-words">
                                  {activeRun.finalSummary}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="space-y-3">
                          {activeRun.steps.map((step, idx) => (
                            <StepApprovalCard
                              key={step.id}
                              step={step}
                              index={idx}
                              isActivePending={idx === firstPendingIndex}
                              previousOutput={latestCompletedOutput}
                              onUpdateParams={handleUpdateStepParams}
                              onApprove={(id) => void handleApproveStep(id)}
                              onSkip={(id) => void handleSkipStep(id)}
                            />
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </>
            )}

            {activeTab === 'workspace' && (
              <WorkspaceInspector
                files={files}
                selectedPath={selectedFilePath}
                onSelectPath={setSelectedFilePath}
                onRefreshFiles={refreshFiles}
              />
            )}

            {activeTab === 'audit' && (
              <AuditLogView
                history={history}
                onClearHistory={() => {
                  setHistory([]);
                  localStorage.removeItem(HISTORY_STORAGE_KEY);
                }}
              />
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (under 15% total sticky viewport height) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-[52px] border-t border-[#DCD9D0] bg-[#FAF9F6]/95 backdrop-blur-sm grid grid-cols-4"
      >
        {(
          [
            { id: 'queue', label: 'Queue', Icon: TerminalSquare },
            { id: 'workspace', label: 'Files', Icon: FolderOpen },
            { id: 'permissions', label: 'Access', Icon: ShieldCheck },
            { id: 'audit', label: 'History', Icon: History },
          ] as const
        ).map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 transition-colors ${
                isActive ? 'text-[#2B2A27] font-semibold' : 'text-[#726F66] font-medium'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="text-[11px] leading-none whitespace-nowrap">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
