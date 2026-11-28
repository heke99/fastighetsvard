# FAD-208 – confirm customer contact writes

Inbound customer contact updates now require confirmation from the organization-scoped Person update before refreshing the external reference. Missing mapped rows go back to review. A successful provider response with no updated row previously looked like a completed update. Unit tests cover the unknown customer, missing mapped row and successful update. Version ordering, concurrency across the entire review process and a live provider round trip still require acceptance.
