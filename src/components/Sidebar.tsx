import React from 'react';
import { Folder, FileText, Plus, Upload, RefreshCw, ShieldCheck } from 'lucide-react';
import type { DevicePermissionItem, PermissionKey, WorkspaceEntry } from '../types.ts';

interface SidebarProps {
  permissions: DevicePermissionItem[];
  permissionNote: string | null;
  onRequestPermission: (key: PermissionKey) => void;
  onRefreshPermissions: () => void;
  files: WorkspaceEntry[];
  selectedFilePath: string | null;
  onSelectFile: (relPath: string) => void;
  onCreateNewFile: () => void;
  onUploadFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRefreshFiles: () => void;
  mobileView?: boolean;
}

function formatStatusLabel(status: DevicePermissionItem['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'granted':
      return { label: 'Granted', className: 'text-[#46694F]' };
    case 'denied':
      return { label: 'Denied', className: 'text-[#8F423B]' };
    case 'unsupported':
      return { label: 'Unavailable', className: 'text-[#726F66]' };
    default:
      return { label: 'Prompt', className: 'text-[#8C6830]' };
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function Sidebar({
  permissions,
  permissionNote,
  onRequestPermission,
  onRefreshPermissions,
  files,
  selectedFilePath,
  onSelectFile,
  onCreateNewFile,
  onUploadFile,
  onRefreshFiles,
  mobileView = false,
}: SidebarProps) {
  return (
    <aside
      className={
        mobileView
          ? 'w-full rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] flex flex-col'
          : 'hidden md:flex md:w-[252px] lg:w-[272px] shrink-0 border-r border-[#DCD9D0] bg-[#EAE8E2]/60 flex-col'
      }
    >
      {/* Device Permissions Section */}
      <div className="p-4 border-b border-[#DCD9D0]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-[#52504A] shrink-0" aria-hidden="true" />
            <h2 className="text-[13px] font-semibold text-[#2B2A27] truncate">
              Device Permissions
            </h2>
          </div>
          <button
            type="button"
            onClick={onRefreshPermissions}
            className="min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 p-1.5 flex items-center justify-center rounded-md text-[#52504A] hover:text-[#2B2A27] hover:bg-[#E3E0D8] transition-colors shrink-0"
            title="Refresh permission states"
            aria-label="Refresh permission states"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <ul className="divide-y divide-[#DCD9D0]/70">
          {permissions.map((perm) => {
            const st = formatStatusLabel(perm.status);
            return (
              <li key={perm.key} className="py-2.5 md:py-2 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-[13px] font-medium text-[#2B2A27] truncate min-w-0">
                    {perm.label}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[12px] font-medium whitespace-nowrap ${st.className}`}>
                      {st.label}
                    </span>
                    {perm.status !== 'granted' && perm.status !== 'unsupported' && (
                      <button
                        type="button"
                        onClick={() => onRequestPermission(perm.key)}
                        className="text-[11px] font-medium px-2.5 py-1 md:px-2 md:py-0.5 rounded border border-[#C9C5B9] bg-[#FAF9F6] text-[#2B2A27] hover:bg-[#E3E0D8] transition-colors whitespace-nowrap shrink-0"
                      >
                        Allow
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-[#726F66] mt-0.5 leading-snug break-words">
                  {perm.note}
                </p>
              </li>
            );
          })}
        </ul>

        {permissionNote && (
          <p className="mt-3 pt-2.5 border-t border-[#DCD9D0] text-[12px] text-[#52504A] leading-snug break-words">
            {permissionNote}
          </p>
        )}
      </div>

      {/* Host Workspace Explorer Section */}
      <div className="p-4 flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-[13px] font-semibold text-[#2B2A27] truncate">Host Workspace</h2>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onCreateNewFile}
              className="p-1.5 rounded-md text-[#52504A] hover:text-[#2B2A27] hover:bg-[#E3E0D8] transition-colors"
              title="New workspace file"
              aria-label="New workspace file"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <label
              className="p-1.5 rounded-md text-[#52504A] hover:text-[#2B2A27] hover:bg-[#E3E0D8] transition-colors cursor-pointer"
              title="Upload file to workspace"
            >
              <Upload className="w-3.5 h-3.5" />
              <input
                type="file"
                className="sr-only"
                onChange={onUploadFile}
                aria-label="Upload file to workspace"
              />
            </label>
            <button
              type="button"
              onClick={onRefreshFiles}
              className="p-1.5 rounded-md text-[#52504A] hover:text-[#2B2A27] hover:bg-[#E3E0D8] transition-colors"
              title="Refresh workspace files"
              aria-label="Refresh workspace files"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto -mx-2 px-2">
          {files.length === 0 ? (
            <p className="text-[12px] text-[#726F66] py-3">No files in workspace yet.</p>
          ) : (
            <ul className="space-y-0.5">
              {files.map((entry) => {
                const isSelected = selectedFilePath === entry.relativePath;
                return (
                  <li key={entry.relativePath}>
                    {entry.type === 'directory' ? (
                      <div className="flex items-center gap-2 px-2 py-1.5 text-[12px] text-[#52504A] min-w-0">
                        <Folder className="w-3.5 h-3.5 shrink-0 text-[#726F66]" />
                        <span className="font-mono truncate">{entry.relativePath}/</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectFile(entry.relativePath)}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-2 md:py-1.5 rounded-md text-left transition-colors min-w-0 ${
                          isSelected
                            ? 'bg-[#FAF9F6] text-[#2B2A27] border border-[#DCD9D0]'
                            : 'text-[#2B2A27] hover:bg-[#E3E0D8]/80 border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 shrink-0 text-[#726F66]" />
                          <span className="font-mono text-[12px] truncate">
                            {entry.relativePath}
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-[#726F66] shrink-0">
                          {formatBytes(entry.sizeBytes)}
                        </span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
