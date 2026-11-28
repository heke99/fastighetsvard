# FAD-218 – maintenance upload cleanup

The scheduled worker runs maintenance staging cleanup without portal traffic. Each invocation now drains up to five batches of 100 objects, oldest first, and reports the number the storage provider confirmed. The three-hour cutoff and staging-bucket boundary are preserved. Regression tests cover a 215-object backlog, preservation of an unexpired upload, and retry after a removal error. Provider-level acceptance with disposable objects in an isolated Storage project remains open.
