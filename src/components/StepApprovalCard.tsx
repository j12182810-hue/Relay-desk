import React from 'react';
import { Check, X, Play, CornerDownRight, AlertCircle } from 'lucide-react';
import type { ActionParams, ActionStep } from '../types.ts';

interface StepApprovalCardProps {
  step: ActionStep;
  index: number;
  isActivePending: boolean;
  previousOutput?: string;
  onUpdateParams: (stepId: string, nextParams: ActionParams) => void;
  onApprove: (stepId: string) => void;
  onSkip: (stepId: string) => void;
}

function formatRiskText(risk: ActionStep['riskLevel']): { label: string; className: string } {
  switch (risk) {
    case 'read':
      return { label: 'Read access', className: 'text-[#52504A]' };
    case 'write':
      return { label: 'Write access', className: 'text-[#8C6830]' };
    case 'system':
      return { label: 'System / Device prompt', className: 'text-[#8F423B]' };
  }
}

function formatStatusText(status: ActionStep['status']): { label: string; className: string } {
  switch (status) {
    case 'pending_approval':
      return { label: 'Awaiting permission', className: 'text-[#8C6830]' };
    case 'running':
      return { label: 'Running', className: 'text-[#4E564C]' };
    case 'completed':
      return { label: 'Completed', className: 'text-[#46694F]' };
    case 'skipped':
      return { label: 'Skipped', className: 'text-[#726F66]' };
    case 'failed':
      return { label: 'Failed', className: 'text-[#8F423B]' };
  }
}

const PARAM_LABELS: Array<{ key: keyof ActionParams; label: string; multiline?: boolean }> = [
  { key: 'path', label: 'Workspace Path' },
  { key: 'fromPath', label: 'Source Path' },
  { key: 'toPath', label: 'Destination Path' },
  { key: 'subdir', label: 'Subdirectory' },
  { key: 'filename', label: 'Download Filename' },
  { key: 'query', label: 'Search Query' },
  { key: 'utility', label: 'Utility' },
  { key: 'kind', label: 'Media Kind' },
  { key: 'title', label: 'Notification Title' },
  { key: 'body', label: 'Notification Body', multiline: true },
  { key: 'text', label: 'Text Payload', multiline: true },
  { key: 'content', label: 'File Content', multiline: true },
];

export function StepApprovalCard({
  step,
  index,
  isActivePending,
  previousOutput,
  onUpdateParams,
  onApprove,
  onSkip,
}: StepApprovalCardProps) {
  const riskInfo = formatRiskText(step.riskLevel);
  const statusInfo = formatStatusText(step.status);

  const activeParamFields = PARAM_LABELS.filter(
    (f) => step.params[f.key] !== undefined && step.params[f.key] !== ''
  );

  const supportsTextInsertion =
    previousOutput &&
    isActivePending &&
    (step.actionType === 'workspace.write_file' ||
      step.actionType === 'workspace.append_file' ||
      step.actionType === 'browser.clipboard_write' ||
      step.actionType === 'browser.download_file' ||
      step.actionType === 'browser.notify' ||
      step.actionType === 'browser.speak');

  const handleInsertPreviousOutput = () => {
    if (!previousOutput) return;
    if (step.actionType === 'browser.notify') {
      onUpdateParams(step.id, { ...step.params, body: previousOutput.slice(0, 240) });
    } else if (
      step.actionType === 'browser.clipboard_write' ||
      step.actionType === 'browser.speak'
    ) {
      onUpdateParams(step.id, { ...step.params, text: previousOutput });
    } else {
      onUpdateParams(step.id, { ...step.params, content: previousOutput });
    }
  };

  return (
    <div
      className={`rounded-lg border transition-colors min-w-0 ${
        isActivePending
          ? 'bg-[#FAF9F6] border-[#C9C5B9]'
          : 'bg-[#FAF9F6]/75 border-[#DCD9D0]'
      }`}
    >
      <div className="p-4 min-w-0">
        {/* Step Title & Quiet Unboxed Metadata */}
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5 sm:gap-3 min-w-0">
          <h3 className="text-[15px] font-semibold text-[#2B2A27] break-words min-w-0">
            <span className="font-mono tabular-nums text-[#726F66] mr-2">
              {String(index + 1).padStart(2, '0')}.
            </span>
            {step.title}
          </h3>
          <span className={`text-[12px] font-medium whitespace-nowrap shrink-0 ${statusInfo.className}`}>
            {statusInfo.label}
          </span>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#726F66] min-w-0">
          <span className="break-words">{step.permissionScope}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono break-all">{step.actionType}</span>
          <span aria-hidden="true">·</span>
          <span className={riskInfo.className}>{riskInfo.label}</span>
          {typeof step.durationMs === 'number' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{step.durationMs} ms</span>
            </>
          )}
        </div>

        {step.rationale && (
          <p className="mt-2.5 text-[13px] text-[#52504A] leading-relaxed break-words">
            {step.rationale}
          </p>
        )}

        {/* Step Preview Parameters (Editable before approval) */}
        {(isActivePending || activeParamFields.length > 0) &&
          step.status !== 'completed' &&
          step.status !== 'skipped' && (
            <div className="mt-3.5 pt-3.5 border-t border-[#DCD9D0] space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[#52504A]">
                  Action Preview &amp; Parameters
                </span>
                {supportsTextInsertion && (
                  <button
                    type="button"
                    onClick={handleInsertPreviousOutput}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#4E564C] hover:text-[#2B2A27] underline underline-offset-2 whitespace-nowrap"
                  >
                    <CornerDownRight className="w-3.5 h-3.5 shrink-0" />
                    Use previous step output
                  </button>
                )}
              </div>

              {activeParamFields.length === 0 ? (
                <p className="text-[12px] font-mono text-[#726F66] break-words">
                  No extra parameters required for this permission check.
                </p>
              ) : (
                <div className="space-y-2">
                  {activeParamFields.map((field) => {
                    const val = String(step.params[field.key] ?? '');
                    return (
                      <div key={field.key} className="min-w-0">
                        <label className="block text-[11px] font-medium text-[#726F66] mb-1">
                          {field.label}
                        </label>
                        {field.multiline ? (
                          <textarea
                            rows={Math.min(6, Math.max(2, val.split('\n').length))}
                            value={val}
                            disabled={!isActivePending}
                            onChange={(e) =>
                              onUpdateParams(step.id, {
                                ...step.params,
                                [field.key]: e.target.value,
                              })
                            }
                            className="w-full rounded-md border border-[#DCD9D0] bg-[#F3F2EE] px-3 py-2 font-mono text-[12px] text-[#2B2A27] focus:border-[#4E564C] focus:outline-none disabled:opacity-70"
                          />
                        ) : (
                          <input
                            type="text"
                            value={val}
                            disabled={!isActivePending}
                            onChange={(e) =>
                              onUpdateParams(step.id, {
                                ...step.params,
                                [field.key]: e.target.value,
                              })
                            }
                            className="w-full rounded-md border border-[#DCD9D0] bg-[#F3F2EE] px-3 py-2 sm:py-1.5 font-mono text-[12px] text-[#2B2A27] focus:border-[#4E564C] focus:outline-none disabled:opacity-70"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

        {/* Approval Action Controls */}
        {isActivePending && (
          <div className="mt-4 pt-3.5 border-t border-[#DCD9D0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <span className="text-[12px] text-[#726F66] leading-snug">
              Review parameters above before granting execution permission.
            </span>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSkip(step.id)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-md border border-[#C9C5B9] bg-[#FAF9F6] text-[13px] font-medium text-[#52504A] hover:bg-[#EAE8E2] transition-colors whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Skip Step
              </button>
              <button
                type="button"
                onClick={() => onApprove(step.id)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-md bg-[#4E564C] text-[#FAF9F6] text-[13px] font-medium hover:bg-[#3F463D] transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                Approve &amp; Run
              </button>
            </div>
          </div>
        )}

        {/* Completed Output */}
        {step.status === 'completed' && step.output !== undefined && (
          <div className="mt-3 pt-3 border-t border-[#DCD9D0] min-w-0">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#46694F] mb-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>Execution Output</span>
            </div>
            <pre className="rounded-md border border-[#DCD9D0] bg-[#F3F2EE] p-3 font-mono text-[12px] text-[#2B2A27] whitespace-pre-wrap break-words max-h-60 overflow-y-auto">
              {step.output}
            </pre>
          </div>
        )}

        {/* Error Output */}
        {step.status === 'failed' && step.error && (
          <div className="mt-3 pt-3 border-t border-[#DCD9D0] min-w-0">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#8F423B] mb-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Execution Error</span>
            </div>
            <p className="rounded-md border border-[#DCD9D0] bg-[#F3F2EE] p-3 font-mono text-[12px] text-[#8F423B] break-words">
              {step.error}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
