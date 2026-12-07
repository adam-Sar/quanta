"""Deterministic validation layer.

The validation layer consumes the recommendation rows (bound
to a profile and therefore to a dataset version) and runs a bounded,
deterministic preview against the persisted source file. The
preview never mutates the source file and never executes arbitrary
code; it reads the file through ``FileStorage.path_for`` and
``polars.scan_csv`` / ``polars.scan_parquet``, then computes the projected impact
of the recommendation's constrained operation.

A validation is persisted as an immutable ``Validation`` row with a
deterministic ``status`` (``valid`` / ``invalid`` / ``warning``) and a
JSONB ``impact`` payload that summarises the projected effect (for
example, "1 column would be dropped, 12 remaining" or "~847 nulls
would be imputed with mean"). The actual apply call, which would


"""