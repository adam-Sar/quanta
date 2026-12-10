import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { datasetsApi } from "@/api/endpoints";
import { AgentChatPanel } from "@/components/agent/AgentChatPanel";

describe("Dataset delete and chat limits", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("handles 204 No Content when deleting a dataset", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));

    await expect(datasetsApi.remove("ds-123")).resolves.toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/datasets/ds-123"),
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("shows 6/6 message cap and disables composer once thread hits limit", async () => {
    const messages = Array.from({ length: 6 }, (_, index) => [
      {
        message_id: `u-${index}`,
        thread_id: "th-full",
        role: "user" as const,
        content: `Question ${index + 1}`,
        tool_events: [],
        proposed_recommendation_ids: [],
        pending_action: null,
        created_at: "2026-12-10T00:00:00Z",
      },
      {
        message_id: `a-${index}`,
        thread_id: "th-full",
        role: "assistant" as const,
        content: `Answer ${index + 1}`,
        tool_events: [],
        proposed_recommendation_ids: [],
        pending_action: null,
        created_at: "2026-12-10T00:00:01Z",
      },
    ]).flat();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/agent/threads/th-full")) {
        return new Response(
          JSON.stringify({
            thread_id: "th-full",
            dataset_id: "ds-1",
            dataset_version_id: "ver-1",
            focus_recommendation_id: null,
            title: "Capped chat",
            provider_name: "gemini",
            model_name: "gemini-2.5-flash",
            created_at: "2026-12-10T00:00:00Z",
            updated_at: "2026-12-10T00:00:01Z",
            messages,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 200 });
    });

    HTMLElement.prototype.scrollIntoView = vi.fn();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <AgentChatPanel datasetId="ds-1" threadId="th-full" />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/6\/6 messages/)).toBeInTheDocument();
    });
    expect(
      screen.getByText("This chat reached the 6-message limit. Start a new chat to continue."),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Chat limit reached (6/6). Start a new chat."),
    ).toBeDisabled();
  });
});
