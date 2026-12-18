# Changelog

## 0.1.2

- Added an opt-in, typed renderer slot to `FilePreviewPure` so host applications
  can reuse native PDF, DOCX, TXT, ZIP and other viewers without adding parsers
  to this package. The built-in Markdown and download fallback remain unchanged
  for callers that do not opt in.
- Slot read/download callbacks are bound to one authoritative record and its
  current access. Close, replacement and cancellation stop pending reads; bytes
  completed after withdrawal of access are not returned to the viewer.
- No changes to transport, file metadata schema, defaults, parser dependencies,
  standalone `fileAccess` export or MIT licensing.
