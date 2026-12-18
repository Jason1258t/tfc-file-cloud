import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  FilePreviewPure,
  type FileRecord,
  type PreviewFile,
  type PreviewRenderer,
} from "tfc-file-cloud";

const records = Object.fromEntries(
  ["pdf", "docx", "txt", "zip", "md", "unsupported"].map((kind) => [
    kind,
    {
      id: kind,
      name: "synthetic." + kind,
      size: 14,
      type: "application/octet-stream",
      createdAt: 1,
      revision: 1,
    },
  ]),
);
type Row = FileRecord & { revision: number };
let current: Row | null = null;
let allowed = true;
let blockRead = false;
let pending: (() => void)[] = [];
const finish = () => {
  const released = pending;
  pending = [];
  released.forEach((accept) => accept());
};
const calls = {
  legacyUrls: 0,
  scopedReads: 0,
  downloads: [] as string[],
  rejections: [] as string[],
};
Object.assign(window, { calls });

const adapter = {
  canRead: () => allowed,
  async url() {
    calls.legacyUrls++;
    return URL.createObjectURL(new Blob(["# Legacy Markdown"]));
  },
  async download() {},
};

function NativeFixture({
  file,
  record,
  close,
}: {
  file: PreviewFile;
  record: Row;
  close: () => void;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void file
      .read(controller.signal)
      .then((blob) => blob.text())
      .then((value) => {
        if (!controller.signal.aborted) setText(value);
      })
      .catch((error: Error) => {
        calls.rejections.push(error.name);
        if (!controller.signal.aborted) setText(error.name);
      });
    return () => controller.abort();
  }, [file]);
  return (
    <section role="dialog" aria-label={"Native " + record.id}>
      <p>{text}</p>
      <button onClick={() => void file.download()}>Download scoped</button>
      <button onClick={close}>Close native</button>
    </section>
  );
}

const renderer: PreviewRenderer<Row> = {
  access: {
    isCurrent: (record) => allowed && current === record,
    async read(record) {
      calls.scopedReads++;
      if (blockRead)
        await new Promise<void>((resolve) => pending.push(resolve));
      return new Blob([
        record.id === "md" ? "# Scoped Markdown" : "Host bytes: " + record.id,
      ]);
    },
    async download(record, signal) {
      signal.throwIfAborted();
      if (current !== record || !allowed)
        throw new DOMException("Denied", "NotAllowedError");
      calls.downloads.push(record.id);
    },
  },
  render: ({ file, record, close }) =>
    ["pdf", "docx", "txt", "zip"].includes(record.id)
      ? {
          handled: true,
          node: <NativeFixture file={file} record={record} close={close} />,
        }
      : { handled: false },
};

function App() {
  const [record, setRecord] = useState<Row | null>(null);
  const [legacy, setLegacy] = useState(false);
  const open = (next: Row, legacyMode = false, delayed = false) => {
    allowed = true;
    blockRead = delayed;
    current = next;
    setLegacy(legacyMode);
    setRecord(next);
  };
  const close = () => {
    current = null;
    setRecord(null);
  };
  return (
    <>
      {Object.entries(records).map(([kind, row]) => (
        <button key={kind} onClick={() => open(row)}>
          {kind}
        </button>
      ))}
      <button onClick={() => open(records.md, true)}>Legacy</button>
      <button onClick={() => open(records.pdf, false, true)}>Delayed</button>
      <button
        onClick={() => {
          allowed = false;
          finish();
        }}
      >
        Revoke and finish
      </button>
      <button
        onClick={() => {
          current = { ...records.pdf, revision: 2 };
          finish();
        }}
      >
        Replace same ID and finish
      </button>
      <button onClick={finish}>Finish</button>
      {record && (
        <FilePreviewPure
          adapter={adapter}
          record={record}
          onClose={close}
          renderer={legacy ? undefined : renderer}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
