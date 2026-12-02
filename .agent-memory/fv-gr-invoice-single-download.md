# FV-GR-076 single invoice PDF downloads

The shared ownership-checked download loader applied the four MiB ZIP budget
to an individual download. The old invoice detail could open the provider's
larger PDF. The single-PDF Node route now returns a private ReadableStream
with validated chunks, and the same provider or pinned HTTPS loader uses a
separate 50 MiB ceiling. ZIP retains its four MiB ceiling. A single file
exceeding the ZIP limit yields a 413 with the invoice number and the
individual download route remains available.

The targeted route test injects a five MiB synthetic PDF and verifies that
all individual stream bytes match, while ZIP refuses it and identifies the
invoice. The pinned fallback call is also checked for the correct limit.
Hosted Vercel and a real accounting provider are separate verification targets.
