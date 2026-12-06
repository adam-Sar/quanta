"""Durable analysis job resource.

The jobs layer wraps the analysis operations (profile,
detect, score, history, AI interpretation, recommendations,
validation) as a durable, queryable resource. Each ``Job`` row
records the requested operation, the persisted parameters, the
operation status, and the result (or error). Job execution is
**synchronous** in this task: the request handler runs the pipeline
inline and persists the outcome. The hardening task may
introduce a real worker, but keeps the
implementation boring and deterministic.
"""