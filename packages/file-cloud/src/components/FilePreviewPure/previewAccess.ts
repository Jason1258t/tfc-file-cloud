import type { FileRecord } from "../../fileCloud.ts";

/** The host authorizes the exact current row, not just an ID. The slot never receives this object. */
export interface PreviewAccess<RecordType extends FileRecord = FileRecord> {
  isCurrent(record: RecordType): boolean;
  read(record: RecordType, signal: AbortSignal): Promise<Blob>;
  download(record: RecordType, signal: AbortSignal): Promise<void>;
}

export interface PreviewFile {
  read(signal?: AbortSignal): Promise<Blob>;
  download(signal?: AbortSignal): Promise<void>;
}

/** Each operation uses the same authoritative row and is scoped to the current mounted preview. */
export function bindPreviewFile<RecordType extends FileRecord>(
  record: RecordType,
  access: PreviewAccess<RecordType>,
  lifetime: () => AbortSignal | undefined,
): PreviewFile {
  const authorize = (signal?: AbortSignal) => {
    const ownerSignal = lifetime();
    if (!ownerSignal) throw new DOMException("Preview is closed", "AbortError");
    const active = signal
      ? AbortSignal.any([ownerSignal, signal])
      : ownerSignal;
    active.throwIfAborted();
    if (!access.isCurrent(record))
      throw new DOMException(
        "Preview record is not current",
        "NotAllowedError",
      );
    return active;
  };
  return {
    async read(signal) {
      const active = authorize(signal);
      const data = await access.read(record, active);
      // Do not hand a late response to a revoked/replaced renderer, even if the host ignored cancellation.
      active.throwIfAborted();
      authorize(active);
      return data;
    },
    async download(signal) {
      const active = authorize(signal);
      // Hosts must honor this signal *before* saving or initiating a non-reversible download.
      await access.download(record, active);
      active.throwIfAborted();
    },
  };
}
