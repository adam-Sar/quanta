import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MessageSquarePlus } from "lucide-react";
import { useAgentThreads, useDatasets } from "@/api/hooks";
import { AgentChatPanel } from "@/components/agent/AgentChatPanel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, formatRelativeTime } from "@/lib/utils";

export default function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDatasetId = searchParams.get("dataset") ?? "";
  const initialThreadId = searchParams.get("thread") ?? null;

  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(initialDatasetId);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(initialThreadId);

  const datasetsQuery = useDatasets(1, 50);
  const datasets = datasetsQuery.data?.items ?? [];
  const selectedDataset = datasets.find((d) => d.id === selectedDatasetId) ?? null;

  const threadsQuery = useAgentThreads(selectedDatasetId || undefined);
  const threads = threadsQuery.data ?? [];

  const handleDatasetChange = (value: string) => {
    const nextId = value === "__all__" ? "" : value;
    setSelectedDatasetId(nextId);
    setActiveThreadId(null);
    const next = new URLSearchParams(searchParams);
    if (nextId) next.set("dataset", nextId);
    else next.delete("dataset");
    next.delete("thread");
    setSearchParams(next);
  };

  const handleSelectThread = (id: string) => {
    setActiveThreadId(id);
    const next = new URLSearchParams(searchParams);
    next.set("thread", id);
    setSearchParams(next);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-medium tracking-[-0.015em] text-[var(--text-primary)] leading-[1.15]">
            AI Chat
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Inspect datasets, discuss findings, and refine fixes before applying changes.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="w-56">
            <Select
              value={selectedDatasetId || "__all__"}
              onValueChange={handleDatasetChange}
            >
              <SelectTrigger aria-label="Select dataset context">
                <SelectValue placeholder="All datasets" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All datasets</SelectItem>
                {datasets.map((ds) => (
                  <SelectItem key={ds.id} value={ds.id}>
                    {ds.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            variant="secondary"
            onClick={() => {
              setActiveThreadId(null);
              const next = new URLSearchParams(searchParams);
              next.delete("thread");
              setSearchParams(next);
            }}
          >
            <MessageSquarePlus className="h-4 w-4" strokeWidth={1.5} />
            <span>New chat</span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        <Card className="lg:col-span-4 overflow-hidden">
          <CardHeader className="py-3.5">
            <CardTitle>Conversations</CardTitle>
            {selectedDataset && (
              <Link
                to={`/datasets/${selectedDataset.id}`}
                className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline"
              >
                Open dataset
              </Link>
            )}
          </CardHeader>
          <CardContent className="space-y-1 p-3 max-h-[520px] overflow-y-auto">
            {threadsQuery.isLoading ? (
              <div className="p-3 text-[12px] text-[var(--text-muted)]">
                Loading conversations...
              </div>
            ) : threads.length === 0 ? (
              <div className="p-3 text-[12px] text-[var(--text-muted)]">
                No conversations yet. Send a message to start one.
              </div>
            ) : (
              threads.map((t) => (
                <button
                  key={t.thread_id}
                  type="button"
                  onClick={() => handleSelectThread(t.thread_id)}
                  className={cn(
                    "w-full rounded-[var(--radius-control)] border px-3 py-2 text-left text-[12px] transition-colors cursor-pointer",
                    t.thread_id === activeThreadId
                      ? "border-[#bfdbfe] bg-[var(--accent-subtle)]"
                      : "border-transparent hover:bg-[var(--bg-raised)]",
                  )}
                >
                  <div className="truncate font-medium text-[var(--text-primary)]">
                    {t.title}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>{t.provider_name}</span>
                    <span>{formatRelativeTime(t.updated_at)}</span>
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <div className="lg:col-span-8">
          <AgentChatPanel
            datasetId={selectedDataset?.id ?? null}
            datasetName={selectedDataset?.name ?? null}
            versionId={selectedDataset?.current_version?.id ?? null}
            versionNumber={selectedDataset?.current_version?.version_number ?? null}
            threadId={activeThreadId}
            onThreadChange={handleSelectThread}
          />
        </div>
      </div>
    </div>
  );
}
