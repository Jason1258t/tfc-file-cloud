/**
 * Общий доступ к файлам: контракт, кеш содержимого и сверка целостности. Модуль общий для сайта и Node
 * (dev #438, #448): сайт читает медиа через него, smoke-инструмент проверяет тот же код без браузера.
 */
/** Одинаковые метаданные содержимого для любого хранилища; связи с задачами и отчётами добавляет владелец. */
export interface FileRecord {
    id: string;
    name: string;
    size: number;
    type: string;
    /** мс с 1970 */
    createdAt: number;
    /** hex; по нему сверяется содержимое при чтении */
    sha256?: string;
}
export type StoredFile<M extends object> = FileRecord & M;
export interface UploadOptions<M extends object> {
    meta: M;
    name?: string;
    type?: string;
    onProgress?: (fraction: number) => void;
    signal?: AbortSignal;
}
/** Доступ к медиа; способ получения списка остаётся у задачи, отчёта или библиотеки. */
export interface FileAccess<M extends object> {
    readonly kind: 'firestore' | 'server';
    readonly maxFileSize: number;
    upload(data: Blob, opts: UploadOptions<M>): Promise<StoredFile<M>>;
    get(id: string): Promise<StoredFile<M> | null>;
    read(file: FileRecord | string): Promise<Blob>;
    objectUrl(file: FileRecord | string): Promise<string>;
    release(id: string): void;
    download(file: FileRecord | string): Promise<void>;
    remove(file: FileRecord | string, opts?: {
        by?: string;
    }): Promise<void>;
}
/** Библиотека файлов сайта дополнительно подписывается на список. */
export interface FileAdapter<M extends object> extends FileAccess<M> {
    subscribe(onNext: (files: StoredFile<M>[]) => void, onError?: (e: Error) => void): () => void;
}
export declare const sha256Hex: (blob: Blob) => Promise<string>;
/** Транспорт хранилища: знает только свой API, а кеш и сверка целостности — общие. */
export interface FileTransport<M extends object> {
    kind: 'firestore' | 'server';
    maxFileSize: number;
    get(id: string): Promise<StoredFile<M> | null>;
    upload(data: Blob, opts: UploadOptions<M>): Promise<StoredFile<M>>;
    remove(file: FileRecord | string, opts?: {
        by?: string;
    }): Promise<void>;
    read(file: FileRecord): Promise<Blob>;
    /** Куда положить скачанный файл; без обработчика download() ошибётся. */
    save?(blob: Blob, name: string): void | Promise<void>;
    /** Предел кеша содержимого, Б (по умолчанию 64 МиБ). */
    cacheBytes?: number;
}
/** Общие проверка целостности, кеш содержимого, object URL и скачивание; транспорт знает только своё API. */
export declare function createFileAccess<M extends object>(transport: FileTransport<M>): FileAccess<M>;
