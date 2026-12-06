import { API_BASE_URL, requestJson } from "./client";
import type {
  AIInterpretationListResponse,
  AIInterpretationResponse,
  AgentThreadResponse,
  AgentThreadSummaryResponse,
  AgentTurnResponse,
  ApplyRecommendationResponse,
  DatasetListResponse,
  DatasetProfileListResponse,
  DatasetProfileResponse,
  DatasetResponse,
  DatasetRowsPreviewResponse,
  DatasetVersionListResponse,
  DetectionRunResponse,
  FindingListResponse,
  HistoryComparisonListResponse,
  HistoryComparisonRequest,
  HistoryComparisonResponse,
  JobCreateRequest,
  JobListResponse,
  JobResponse,
  LimitsPayload,
  LineageResponse,
  QualityScoreListResponse,
  QualityScoreResponse,
  RecommendationListResponse,
  RecommendationResponse,
  ValidationListResponse,
  ValidationResponse,
} from "./types";

function withPage(path: string, page = 1, pageSize = 50): string {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  return `${path}?${params.toString()}`;
}

export const opsApi = {
  getLimits: () => requestJson<LimitsPayload>("/limits"),
};

export const datasetsApi = {
  list: (page = 1, pageSize = 50) =>
    requestJson<DatasetListResponse>(withPage("/datasets", page, pageSize)),
  get: (datasetId: string) =>
    requestJson<DatasetResponse>(`/datasets/${datasetId}`),
  listVersions: (datasetId: string, page = 1, pageSize = 50) =>
    requestJson<DatasetVersionListResponse>(
      withPage(`/datasets/${datasetId}/versions`, page, pageSize),
    ),
  previewRows: (datasetId: string, versionId: string, page = 1, pageSize = 50) =>
    requestJson<DatasetRowsPreviewResponse>(
      withPage(`/datasets/${datasetId}/versions/${versionId}/rows`, page, pageSize),
    ),
  downloadUrl: (datasetId: string, versionId: string) =>
    `${API_BASE_URL}/datasets/${datasetId}/versions/${versionId}/download`,
};

export const profilesApi = {
  run: (datasetId: string) =>
    requestJson<DatasetProfileResponse>(`/datasets/${datasetId}/profile`, {
      method: "POST",
    }),
  getLatest: (datasetId: string) =>
    requestJson<DatasetProfileResponse>(`/datasets/${datasetId}/profile`),
  getForVersion: (datasetId: string, versionId: string) =>
    requestJson<DatasetProfileResponse>(
      `/datasets/${datasetId}/versions/${versionId}/profile`,
    ),
  listRuns: (datasetId: string, page = 1, pageSize = 50) =>
    requestJson<DatasetProfileListResponse>(
      withPage(`/datasets/${datasetId}/profiles`, page, pageSize),
    ),
};

export const findingsApi = {
  run: (datasetId: string) =>
    requestJson<DetectionRunResponse>(`/datasets/${datasetId}/detections`, {
      method: "POST",
    }),
  list: (
    datasetId: string,
    page = 1,
    pageSize = 200,
    versionId?: string,
    profileId?: string,
  ) => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });
    if (versionId) {
      params.set("version_id", versionId);
    }
    if (profileId) {
      params.set("profile_id", profileId);
    }
    return requestJson<FindingListResponse>(
      `/datasets/${datasetId}/detections?${params.toString()}`,
    );
  },
};

export const scoresApi = {
  run: (datasetId: string) =>
    requestJson<QualityScoreResponse>(`/datasets/${datasetId}/scores`, {
      method: "POST",
    }),
  getLatest: (datasetId: string) =>
    requestJson<QualityScoreResponse>(`/datasets/${datasetId}/score`),
  getForVersion: (datasetId: string, versionId: string) =>
    requestJson<QualityScoreResponse>(
      `/datasets/${datasetId}/versions/${versionId}/score`,
    ),
  listRuns: (datasetId: string, page = 1, pageSize = 50) =>
    requestJson<QualityScoreListResponse>(
      withPage(`/datasets/${datasetId}/scores`, page, pageSize),
    ),
};

export const historyApi = {
  compare: (datasetId: string, payload: HistoryComparisonRequest) =>
    requestJson<HistoryComparisonResponse>(
      `/datasets/${datasetId}/comparisons`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  getComparison: (datasetId: string, comparisonId: string) =>
    requestJson<HistoryComparisonResponse>(
      `/datasets/${datasetId}/comparisons/${comparisonId}`,
    ),
  listComparisons: (datasetId: string, page = 1, pageSize = 50) =>
    requestJson<HistoryComparisonListResponse>(
      withPage(`/datasets/${datasetId}/comparisons`, page, pageSize),
    ),
  getLineage: (datasetId: string) =>
    requestJson<LineageResponse>(`/datasets/${datasetId}/lineage`),
};

export const aiApi = {
  run: (datasetId: string) =>
    requestJson<AIInterpretationResponse>(
      `/datasets/${datasetId}/interpretations`,
      { method: "POST" },
    ),
  get: (datasetId: string, interpretationId: string) =>
    requestJson<AIInterpretationResponse>(
      `/datasets/${datasetId}/interpretations/${interpretationId}`,
    ),
  list: (
    datasetId: string,
    page = 1,
    pageSize = 50,
    versionId?: string,
    profileId?: string,
  ) => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });
    if (versionId) {
      params.set("version_id", versionId);
    }
    if (profileId) {
      params.set("profile_id", profileId);
    }
    return requestJson<AIInterpretationListResponse>(
      `/datasets/${datasetId}/interpretations?${params.toString()}`,
    );
  },
};

export const recommendationsApi = {
  run: (datasetId: string) =>
    requestJson<RecommendationResponse[]>(
      `/datasets/${datasetId}/recommendations`,
      { method: "POST" },
    ),
  get: (datasetId: string, recommendationId: string) =>
    requestJson<RecommendationResponse>(
      `/datasets/${datasetId}/recommendations/${recommendationId}`,
    ),
  list: (
    datasetId: string,
    page = 1,
    pageSize = 50,
    versionId?: string,
    profileId?: string,
  ) => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });
    if (versionId) {
      params.set("version_id", versionId);
    }
    if (profileId) {
      params.set("profile_id", profileId);
    }
    return requestJson<RecommendationListResponse>(
      `/datasets/${datasetId}/recommendations?${params.toString()}`,
    );
  },
  validate: (datasetId: string, recommendationId: string) =>
    requestJson<ValidationResponse>(
      `/datasets/${datasetId}/recommendations/${recommendationId}/validate`,
      { method: "POST" },
    ),
  apply: (
    datasetId: string,
    recommendationId: string,
    expectedVersionId?: string,
  ) =>
    requestJson<ApplyRecommendationResponse>(
      `/datasets/${datasetId}/recommendations/${recommendationId}/apply`,
      {
        method: "POST",
        body: expectedVersionId
          ? JSON.stringify({ expected_version_id: expectedVersionId })
          : undefined,
      },
    ),
  listValidations: (
    datasetId: string,
    recommendationId: string,
    page = 1,
    pageSize = 50,
  ) =>
    requestJson<ValidationListResponse>(
      withPage(
        `/datasets/${datasetId}/recommendations/${recommendationId}/validations`,
        page,
        pageSize,
      ),
    ),
};

export const jobsApi = {
  create: (datasetId: string, payload: JobCreateRequest) =>
    requestJson<JobResponse>(`/datasets/${datasetId}/jobs`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listForDataset: (datasetId: string, page = 1, pageSize = 50) =>
    requestJson<JobListResponse>(
      withPage(`/datasets/${datasetId}/jobs`, page, pageSize),
    ),
  get: (jobId: string) => requestJson<JobResponse>(`/datasets/jobs/${jobId}`),
};

export const agentApi = {
  createThread: (payload: {
    dataset_id?: string | null;
    dataset_version_id?: string | null;
    focus_recommendation_id?: string | null;
    title?: string | null;
  }) =>
    requestJson<AgentThreadResponse>("/agent/threads", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listThreads: (datasetId?: string) => {
    const query = datasetId ? `?dataset_id=${encodeURIComponent(datasetId)}` : "";
    return requestJson<AgentThreadSummaryResponse[]>(`/agent/threads${query}`);
  },
  getThread: (threadId: string) =>
    requestJson<AgentThreadResponse>(`/agent/threads/${threadId}`),
  sendMessage: (
    threadId: string,
    payload: {
      content: string;
      dataset_id?: string | null;
      dataset_version_id?: string | null;
      focus_recommendation_id?: string | null;
    },
  ) =>
    requestJson<AgentTurnResponse>(`/agent/threads/${threadId}/messages`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
