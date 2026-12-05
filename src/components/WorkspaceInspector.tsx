import React, { useEffect, useState } from 'react';
import { FileText, Plus, Save, Trash2, Download } from 'lucide-react';
import type { WorkspaceEntry } from '../types.ts';
import {
  deleteWorkspaceFile,
  readWorkspaceFile,
  saveWorkspaceFile,
} from '../lib/workspaceApi.ts';

interface WorkspaceInspectorProps {
  files: WorkspaceEntry[];
  selectedPath: string | null;
  onSelectPath: (path: string | null) => void;
  onRefreshFiles: () => Promise<void>;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function WorkspaceInspector({
  files,
  selectedPath,
  onSelectPath,
  onRefreshFiles,
}: WorkspaceInspectorProps) {
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [newPath, setNewPath] = useState('');
  const [newContent, setNewContent] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const fileEntries = files.filter((f) => f.type === 'file');

  useEffect(() => {
    if (!selectedPath) {
      setContent('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setNotice(null);
    readWorkspaceFile(selectedPath)
      .then((res) => {
        if (!cancelled) setContent(res.content);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to read file.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPath]);

  const handleSaveExisting = async () => {
    if (!selectedPath) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await saveWorkspaceFile(selectedPath, content);
      await onRefreshFiles();
      setNotice(`Saved changes to ${selectedPath}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save file.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPath.trim();
    if (!trimmed) {
      setError('Enter a relative file path (for example, notes/todo.txt).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveWorkspaceFile(trimmed, newContent);
      await onRefreshFiles();
      setCreatingNew(false);
      setNewPath('');
      setNewContent('');
      onSelectPath(trimmed);
      setNotice(`Created ${trimmed}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create file.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (pathToDelete: string) => {
    setSaving(true);
    setError(null);
    try {
      await deleteWorkspaceFile(pathToDelete);
      setConfirmDelete(null);
      if (selectedPath === pathToDelete) {
        onSelectPath(null);
      }
      await onRefreshFiles();
      setNotice(`Deleted ${pathToDelete}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete file.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    if (!selectedPath) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = selectedPath.split('/').pop() || 'workspace-file.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold text-[#2B2A27]">Host Workspace Files</h2>
          <p className="text-[13px] text-[#52504A] mt-0.5 break-words">
            Inspect, edit, and manage files inside the confined host workspace directory.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreatingNew((prev) => !prev);
            setError(null);
            setNotice(null);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#4E564C] text-[#FAF9F6] text-[13px] font-medium hover:bg-[#3F463D] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New File
        </button>
      </div>

      {creatingNew && (
        <form
          onSubmit={handleCreateFile}
          className="rounded-lg border border-[#C9C5B9] bg-[#FAF9F6] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[#2B2A27]">Create Workspace File</h3>
            <button
              type="button"
              onClick={() => setCreatingNew(false)}
              className="text-[12px] text-[#726F66] hover:text-[#2B2A27] whitespace-nowrap"
            >
              Cancel
            </button>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#52504A] mb-1">
              Relative Path
            </label>
            <input
              type="text"
              value={newPath}
              onChange={(e) => setNewPath(e.target.value)}
              placeholder="notes/daily-summary.txt"
              className="w-full rounded-md border border-[#DCD9D0] bg-[#F3F2EE] px-3 py-2 font-mono text-[13px] text-[#2B2A27] focus:border-[#4E564C] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#52504A] mb-1">
              Initial Content
            </label>
            <textarea
              rows={5}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Write file contents..."
              className="w-full rounded-md border border-[#DCD9D0] bg-[#F3F2EE] px-3 py-2 font-mono text-[13px] text-[#2B2A27] focus:border-[#4E564C] focus:outline-none"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-md bg-[#4E564C] text-[#FAF9F6] text-[13px] font-medium hover:bg-[#3F463D] disabled:opacity-60 transition-colors"
            >
              {saving ? 'Creating...' : 'Create File'}
            </button>
          </div>
        </form>
      )}

      {(error || notice) && (
        <div
          className={`rounded-md border px-3.5 py-2.5 text-[13px] break-words ${
            error
              ? 'border-[#8F423B]/40 bg-[#FAF9F6] text-[#8F423B]'
              : 'border-[#46694F]/40 bg-[#FAF9F6] text-[#46694F]'
          }`}
        >
          {error || notice}
        </div>
      )}

      {fileEntries.length === 0 ? (
        <div className="rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] p-8 text-center">
          <p className="text-[14px] font-medium text-[#2B2A27]">Workspace is empty</p>
          <p className="text-[13px] text-[#726F66] mt-1">
            Create a file above or run a command to generate workspace files.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* File Table */}
          <div className="lg:col-span-5 rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] overflow-hidden min-w-0">
            <table className="w-full text-left border-collapse table-fixed">
              <thead>
                <tr className="border-b border-[#DCD9D0] bg-[#EAE8E2]/50 text-[12px] font-medium text-[#52504A]">
                  <th className="py-2.5 px-3">Path</th>
                  <th className="py-2.5 px-3 text-right w-20">Size</th>
                  <th className="py-2.5 px-3 text-right w-32 hidden sm:table-cell">Modified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCD9D0]/70">
                {fileEntries.map((file) => {
                  const active = selectedPath === file.relativePath;
                  return (
                    <tr
                      key={file.relativePath}
                      onClick={() => onSelectPath(file.relativePath)}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-[#EAE8E2]' : 'hover:bg-[#F3F2EE]'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono text-[12px] text-[#2B2A27] truncate">
                        <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                          <FileText className="w-3.5 h-3.5 text-[#726F66] shrink-0" />
                          <span className="truncate">{file.relativePath}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[12px] text-[#52504A] text-right whitespace-nowrap">
                        {file.sizeBytes} B
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-[12px] text-[#726F66] text-right whitespace-nowrap hidden sm:table-cell">
                        {formatDate(file.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* File Editor / Viewer */}
          <div className="lg:col-span-7 rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] p-4 min-w-0">
            {!selectedPath ? (
              <p className="text-[13px] text-[#726F66] py-12 text-center">
                Select a file to inspect or edit its contents.
              </p>
            ) : loading ? (
              <div className="space-y-2 py-6">
                <div className="h-4 w-1/3 rounded bg-[#EAE8E2] animate-pulse" />
                <div className="h-32 w-full rounded bg-[#EAE8E2] animate-pulse" />
              </div>
            ) : (
              <div className="space-y-3 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pb-3 border-b border-[#DCD9D0] min-w-0">
                  <span className="font-mono text-[13px] font-medium text-[#2B2A27] break-all min-w-0">
                    {selectedPath}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#DCD9D0] bg-[#F3F2EE] text-[12px] font-medium text-[#2B2A27] hover:bg-[#EAE8E2] transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveExisting}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#4E564C] text-[#FAF9F6] text-[12px] font-medium hover:bg-[#3F463D] disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Saving...' : 'Save'}
                    </button>
                    {confirmDelete === selectedPath ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDelete(selectedPath)}
                          className="px-2.5 py-1.5 rounded-md bg-[#8F423B] text-[#FAF9F6] text-[12px] font-medium whitespace-nowrap"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(null)}
                          className="px-2 py-1.5 text-[12px] text-[#726F66]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(selectedPath)}
                        className="p-2 rounded-md border border-[#DCD9D0] text-[#8F423B] hover:bg-[#EAE8E2] transition-colors"
                        title="Delete file"
                        aria-label="Delete file"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={12}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full rounded-md border border-[#DCD9D0] bg-[#F3F2EE] p-3 font-mono text-[12px] text-[#2B2A27] leading-relaxed focus:border-[#4E564C] focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
