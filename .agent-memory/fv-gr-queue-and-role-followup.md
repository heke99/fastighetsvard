# FV-GR queue and staff access follow-up

## FV-GR-062 interest mail health

The maintenance and public intake email worker claims both interest mail event types, but the queue health query omitted those events. Operations saw zeros even when interest mail needed retry or had stopped. The existing six-queue shape remains stable and the shared mail worker now reports four maintenance and interest variants in its existing bucket. The SQL regression checks failed and dead-letter interest mail using the actual service role.
