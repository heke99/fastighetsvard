# Mixed listing file selections — FV-GR-115

The listing picker prepares each newly selected file independently and retains
good files in picker order. Existing files and their upload tickets stay with
their original file objects. The single limit of 12 covers images and the
individual PNG pages generated from floor plan PDFs. The picker names each
rejected file and gives its reason before any upload starts. An unreadable PDF
gets Swedish feedback whether document loading, page lookup or rendering
failed. File limits and invalid page dimensions retain their own messages.

## Local verification on 2026-12-03

- Chromium did not support native decoding of the two independently generated
  HEVC-based HEIC/HEIF originals. It showed the JPG fallback, named the
  rejected file and kept the genuine PNG picked before or after it along with
  the earlier selection. This exercises the fallback, not native HEIC decode.
- A two-page PDF produced two rendered PNG previews. A 13-page PDF and a
  thirteenth file were rejected without clearing accepted files. The
  development browser uploaded the good images and converted plan pages to
  real local Storage, left a corrupt PNG identified in the draft and allowed
  replacement before publication. Anonymous mobile rendering and image
  variants passed after publication.
- Tests exercise failures in PDF page lookup and rendering, including cleanup,
  and preserve the specific page count and dimension feedback. The existing
  authenticated browser journey exercises a mixed selection and verifies the
  accepted images through PostgreSQL and Storage. Fifty focused unit tests,
  typecheck, lint and function-grant checks passed locally.

Resume on exact revision CI. This entry records local evidence. No database
migration or production change is needed for the picker correction.
