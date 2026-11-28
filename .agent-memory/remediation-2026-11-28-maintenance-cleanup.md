# FAD-218 – maintenance upload cleanup

The scheduled worker runs maintenance staging cleanup without portal traffic. Each invocation now drains up to five batches of 100 objects, oldest first, and reports the number the storage provider confirmed. The three-hour cutoff and staging-bucket boundary are preserved. Regression tests cover a 215-object backlog, preservation of an unexpired upload, and retry after a removal error. Provider-level acceptance with disposable objects in an isolated Storage project remains open.

FAD-240 was reverified against isolated PostgreSQL with rollback. Reopening a maintenance request clears its current closure timestamp, completing a reopened work order sets a completion timestamp again, and the second closure preserves both closure events.
