import assert from "node:assert/strict";
import test from "node:test";
import { bindPreviewFile } from "../src/components/FilePreviewPure/previewAccess.ts";

const row = {
  id: "opaque",
  name: "sample.pdf",
  type: "application/pdf",
  createdAt: 1,
  size: 3,
  taskId: "original",
  rev: 4,
};
const bytes = new Blob(["abc"]);
function fixture() {
  let current = row;
  let owner: AbortController | undefined = new AbortController();
  const seen: unknown[] = [];
  const access = {
    isCurrent: (record: typeof row) => current === record,
    read: async (record: typeof row, signal: AbortSignal) => {
      seen.push(record, signal);
      return bytes;
    },
    download: async (record: typeof row, signal: AbortSignal) => {
      seen.push(record, signal);
    },
  };
  const port = bindPreviewFile(row, access, () => owner?.signal);
  return {
    port,
    access,
    seen,
    set: (record: typeof row) => {
      current = record;
    },
    unmount: () => {
      owner?.abort();
      owner = undefined;
    },
  };
}

test("standalone slot never exposes lookup or mutating operations on another record", async () => {
  const { port, seen, set } = fixture();
  assert.deepEqual(Object.keys(port).sort(), ["download", "read"]);
  assert.equal(await port.read(), bytes);
  await port.download();
  assert.equal(seen[0], row);
  assert.equal(seen[2], row);
  set({ ...row, rev: 5 });
  await assert.rejects(port.read(), { name: "NotAllowedError" });
  await assert.rejects(port.download(), { name: "NotAllowedError" });
  assert.equal(seen.length, 4);
});

test("rejects late bytes after host authority changes even when ID is unchanged", async () => {
  const { access, port, set } = fixture();
  access.read = async () => {
    set({ ...row, taskId: "other" });
    return bytes;
  };
  await assert.rejects(port.read(), { name: "NotAllowedError" });
});

test("close/unmount aborts in-flight reads even when backend ignores AbortSignal", async () => {
  const { access, port, unmount } = fixture();
  let signal: AbortSignal | undefined;
  access.read = async (_record, boundSignal) => {
    signal = boundSignal;
    unmount();
    return bytes;
  };
  await assert.rejects(port.read(), { name: "AbortError" });
  assert.ok(signal?.aborted);
  await assert.rejects(port.download(), { name: "AbortError" });
});

test("consumer-requested aborted read makes no host call", async () => {
  const { port, seen } = fixture();
  await assert.rejects(port.read(AbortSignal.abort()), { name: "AbortError" });
  assert.deepEqual(seen, []);
});
