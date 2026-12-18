import type { FileRecord, StorageAdapter } from "../../fileCloud";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Copy, Download } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  bindPreviewFile,
  type PreviewAccess,
  type PreviewFile,
} from "./previewAccess";
import { formatSize } from "../../lib/formatSize";
import styles from "./FilePreviewPure.module.css";

/** Предел текстового превью, Б. Больше — только скачивание. */
const PREVIEW_TEXT_LIMIT = 2 * 1024 * 1024;

const MD_EXT = /\.(md|markdown)$/i;

function cx(...classes: Array<string | false | undefined | null>): string {
  return classes.filter(Boolean).join(" ");
}

type LegacyPreviewAccess = Pick<StorageAdapter, "canRead" | "url" | "download">;

export type PreviewResolution =
  { handled: true; node: ReactNode } | { handled: false };

export interface PreviewRenderer<RecordType extends FileRecord = FileRecord> {
  /** All operations must recheck the original authoritative record and respect cancellation. */
  access: PreviewAccess<RecordType>;
  /** A pure selection function. A handling component owns its UI, including its dialog if any. */
  render(context: {
    record: Readonly<RecordType>;
    file: PreviewFile;
    close: () => void;
  }): PreviewResolution;
}

export interface Props<RecordType extends FileRecord = FileRecord> {
  adapter: LegacyPreviewAccess;
  record: RecordType;
  onClose: () => void;
  renderer?: PreviewRenderer<RecordType>;
}

/** No slot: use the existing Markdown renderer and download fallback unchanged. */
export function FilePreviewPure<RecordType extends FileRecord>(
  props: Props<RecordType>,
) {
  return props.renderer ? (
    <ViewWithRenderer {...props} renderer={props.renderer} />
  ) : (
    <DefaultPreview {...props} />
  );
}

function ViewWithRenderer<RecordType extends FileRecord>({
  renderer,
  record,
  onClose,
  adapter,
}: Props<RecordType> & { renderer: PreviewRenderer<RecordType> }) {
  // The holder is specific to this exact record and host authority. Cleanup cannot abort another holder.
  const owner = useMemo(
    (): { controller?: AbortController } => ({}),
    [record, renderer.access, adapter],
  );
  const access: PreviewAccess<RecordType> = useMemo(
    () => ({
      isCurrent: (current) =>
        adapter.canRead() && renderer.access.isCurrent(current),
      read: (current, signal) => renderer.access.read(current, signal),
      download: (current, signal) => renderer.access.download(current, signal),
    }),
    [adapter, renderer.access],
  );
  const file = useMemo(
    () => bindPreviewFile(record, access, () => owner.controller?.signal),
    [record, access, owner],
  );
  useLayoutEffect(() => {
    const controller = new AbortController();
    owner.controller = controller;
    return () => {
      controller.abort();
      owner.controller = undefined;
    };
  }, [owner]);
  const close = () => {
    owner.controller?.abort();
    onClose();
  };

  const guarded: LegacyPreviewAccess = useMemo(
    () => ({
      canRead: () =>
        !owner.controller?.signal.aborted && access.isCurrent(record),
      async url(id) {
        if (id !== record.id)
          throw new DOMException("Another record", "NotAllowedError");
        const currentSignal = owner.controller?.signal;
        const check = () => {
          if (!currentSignal)
            throw new DOMException("Preview is closed", "AbortError");
          currentSignal.throwIfAborted();
          if (!access.isCurrent(record))
            throw new DOMException(
              "Preview record is not current",
              "NotAllowedError",
            );
        };
        check();
        const url = await adapter.url(id);
        check();
        return url;
      },
      async download(id) {
        if (id !== record.id)
          throw new DOMException("Another record", "NotAllowedError");
        return file.download();
      },
    }),
    [access, adapter, file, owner, record],
  );

  if (!adapter.canRead()) {
    return (
      <div role="alert">
        Файл недоступен.{" "}
        <button type="button" onClick={close}>
          Закрыть
        </button>
      </div>
    );
  }
  const resolved = renderer.render({ record, file, close });
  if (resolved.handled) return <>{resolved.node}</>;
  return (
    <DefaultPreview
      adapter={guarded}
      record={record}
      onClose={close}
      scopedFile={file}
    />
  );
}

function DefaultPreview({
  adapter,
  record: currentFile,
  onClose,
  scopedFile,
}: Omit<Props, "renderer"> & { scopedFile?: PreviewFile }) {
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { id, name, size } = currentFile;
  useEffect(() => {
    const ctrl = new AbortController();
    setText(null);
    setError(null);
    setLoading(true);
    setCopied(false);
    async function load() {
      try {
        if (!MD_EXT.test(name) || size > PREVIEW_TEXT_LIMIT) return;
        if (scopedFile) {
          const contents = await (await scopedFile.read(ctrl.signal)).text();
          if (!ctrl.signal.aborted && adapter.canRead()) setText(contents);
        } else {
          // URL принадлежит адаптеру; его могут одновременно использовать другие просмотры.
          const url = await adapter.url(id);
          if (ctrl.signal.aborted) return;
          const resp = await fetch(url, { signal: ctrl.signal });
          if (!resp.ok) throw new Error(`Статус ${resp.status}`);
          const contents = await resp.text();
          if (!ctrl.signal.aborted) setText(contents);
        }
      } catch (e) {
        if (!ctrl.signal.aborted)
          setError(
            e instanceof Error ? e.message : "Не удалось прочитать файл.",
          );
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => ctrl.abort();
  }, [adapter, id, name, size, scopedFile]);

  const download = async () => {
    try {
      await adapter.download(currentFile.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось скачать файл.");
    }
  };

  const copyLink = async () => {
    try {
      const url = await adapter.url(currentFile.id);
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className={styles.overlay} onClick={onClose}>
        <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
          <div className={styles.loading}>
            <span role="status">Загрузка…</span>
          </div>
        </div>
      </div>
    );
  }

  const tooBig = currentFile.size > PREVIEW_TEXT_LIMIT;
  const notMarkdown = !MD_EXT.test(currentFile.name);

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        <header className={styles.header}>
          <h2 className={styles.title}>{currentFile.name}</h2>
          <span className={styles.meta}>{formatSize(currentFile.size)}</span>
          <div className={styles.actions}>
            {adapter.canRead() && (
              <button
                type="button"
                className={styles.iconButton}
                onClick={download}
                disabled={loading}
                aria-label="Скачать"
                title="Скачать"
              >
                <Download size={16} />
              </button>
            )}
            <button
              type="button"
              className={styles.iconButton}
              onClick={copyLink}
              disabled={loading}
              aria-label={copied ? "Скопировано" : "Скопировать ссылку"}
              title={
                copied ? "Скопировано в буфер обмена" : "Скопировать ссылку"
              }
            >
              <Copy size={16} />
            </button>
          </div>
        </header>
        <div
          className={styles.body}
          tabIndex={-1}
          role="region"
          aria-label="Содержимое файла"
        >
          {error && (
            <div className={cx(styles.notice, styles.error)}>
              {error}
              {notMarkdown || tooBig ? (
                <button
                  type="button"
                  className={styles.inlineButton}
                  onClick={download}
                >
                  Скачать «{currentFile.name}»
                </button>
              ) : null}
            </div>
          )}
          {!error && notMarkdown && (
            <div className={styles.notice}>
              Превью доступно для Markdown-файлов (.md, .markdown).{" "}
              <button
                type="button"
                className={styles.inlineButton}
                onClick={download}
              >
                Скачать «{currentFile.name}»
              </button>
            </div>
          )}
          {!error && tooBig && (
            <div className={styles.notice}>
              Файл слишком велик для просмотра ({formatSize(currentFile.size)}).{" "}
              <button
                type="button"
                className={styles.inlineButton}
                onClick={download}
              >
                Скачать «{currentFile.name}»
              </button>
            </div>
          )}
          {!error && !notMarkdown && !tooBig && text !== null && (
            <div className={styles.content}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
            </div>
          )}
          {!error && !notMarkdown && !tooBig && text === null && !loading && (
            <div className={styles.notice}>
              {"Не удалось прочитать содержимое файла."}
            </div>
          )}
        </div>
        <button
          type="button"
          className={styles.close}
          onClick={onClose}
          aria-label="Закрыть"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
