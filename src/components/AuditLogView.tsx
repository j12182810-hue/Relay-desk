import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, Trash2 } from 'lucide-react';
import type { TaskRun } from '../types.ts';

interface AuditLogViewProps {
  history: TaskRun[];
  onClearHistory: () => void;
}

type LogFilter = 'all' | 'completed' | 'skipped' | 'errors';

export function AuditLogView({ history, onClearHistory }: AuditLogViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LogFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((run) => {
      if (q && !run.prompt.toLowerCase().includes(q) && !run.planSummary.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === 'completed') {
        return run.steps.every((s) => s.status === 'completed');
      }
      if (filter === 'skipped') {
        return run.steps.some((s) => s.status === 'skipped');
      }
      if (filter === 'errors') {
        return run.steps.some((s) => s.status === 'failed');
      }
      return true;
    });
  }, [history, query, filter]);

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold text-[#2B2A27]">Execution Audit Log</h2>
          <p className="text-[13px] text-[#52504A] mt-0.5 break-words">
            Local record of every AI-planned command, user permission decision, and output.
          </p>
        </div>
        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#DCD9D0] bg-[#FAF9F6] text-[12px] font-medium text-[#52504A] hover:bg-[#EAE8E2] transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear History
          </button>
        )}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative w-full sm:flex-1 sm:max-w-md">
          <Search className="w-4 h-4 text-[#726F66] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by command or summary..."
            className="w-full rounded-md border border-[#DCD9D0] bg-[#FAF9F6] pl-9 pr-3 py-2 text-[13px] text-[#2B2A27] focus:border-[#4E564C] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-1 p-1 rounded-md border border-[#DCD9D0] bg-[#EAE8E2]/70">
          {(
            [
              { id: 'all', label: 'All Runs' },
              { id: 'completed', label: 'Completed' },
              { id: 'skipped', label: 'With Skips' },
              { id: 'errors', label: 'With Errors' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded text-[12px] font-medium transition-colors whitespace-nowrap text-center ${
                filter === tab.id
                  ? 'bg-[#FAF9F6] text-[#2B2A27] border border-[#DCD9D0]'
                  : 'text-[#52504A] hover:text-[#2B2A27] border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] p-8 text-center">
          <p className="text-[14px] font-medium text-[#2B2A27]">
            {history.length === 0 ? 'No runs recorded yet' : 'No matching runs found'}
          </p>
          <p className="text-[13px] text-[#726F66] mt-1">
            {history.length === 0
              ? 'Run a command from the Command Queue to build an execution history.'
              : 'Adjust your search query or status filter.'}
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] divide-y divide-[#DCD9D0]">
          {filtered.map((run) => {
            const isOpen = expandedId === run.id;
            const completedCount = run.steps.filter((s) => s.status === 'completed').length;
            const failedCount = run.steps.filter((s) => s.status === 'failed').length;
            const skippedCount = run.steps.filter((s) => s.status === 'skipped').length;
            return (
              <div key={run.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : run.id)}
                  className="w-full p-4 text-left flex items-start justify-between gap-3 hover:bg-[#F3F2EE]/60 transition-colors min-w-0"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-[#726F66] mt-0.5 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#726F66] mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-[#2B2A27] break-words">
                        {run.prompt}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#726F66] tabular-nums">
                        <span>{new Date(run.createdAt).toLocaleString()}</span>
                        <span aria-hidden="true">·</span>
                        <span>{run.model}</span>
                        <span aria-hidden="true">·</span>
                        <span>{completedCount} completed</span>
                        {skippedCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{skippedCount} skipped</span>
                          </>
                        )}
                        {failedCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#8F423B]">{failedCount} failed</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 pt-1 border-t border-[#DCD9D0]/70 bg-[#F3F2EE]/50 space-y-2.5">
                    {run.finalSummary && (
                      <p className="text-[13px] text-[#2B2A27] leading-relaxed break-words">
                        {run.finalSummary}
                      </p>
                    )}
                    <ul className="space-y-1.5">
                      {run.steps.map((s, idx) => (
                        <li
                          key={s.id}
                          className="rounded border border-[#DCD9D0] bg-[#FAF9F6] px-3 py-2 text-[12px] min-w-0"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2 min-w-0">
                            <span className="font-medium text-[#2B2A27] break-words min-w-0">
                              {idx + 1}. {s.title}
                            </span>
                            <span className="font-mono text-[#726F66] break-all shrink-0">
                              {s.actionType} · {s.status}
                            </span>
                          </div>
                          {s.output && (
                            <pre className="mt-1.5 font-mono text-[11px] text-[#52504A] whitespace-pre-wrap break-words max-h-32 overflow-y-auto">
                              {s.output}
                            </pre>
                          )}
                          {s.error && (
                            <p className="mt-1 font-mono text-[11px] text-[#8F423B] break-words">
                              {s.error}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
