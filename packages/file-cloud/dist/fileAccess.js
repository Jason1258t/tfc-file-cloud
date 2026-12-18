/**
 * Общий доступ к файлам: контракт, кеш содержимого и сверка целостности. Модуль общий для сайта и Node
 * (dev #438, #448): сайт читает медиа через него, smoke-инструмент проверяет тот же код без браузера.
 */
export const sha256Hex = async (blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
/** Общие проверка целостности, кеш содержимого, object URL и скачивание; транспорт знает только своё API. */
export function createFileAccess(transport) {
    const blobs = new Map();
    const urls = new Map();
    const limit = transport.cacheBytes ?? 64 * 1024 * 1024;
    async function resolve(file) {
        if (typeof file !== 'string')
            return file;
        const record = await transport.get(file);
        if (!record)
            throw new Error(`Файл ${file} не найден`);
        return record;
    }
    function release(id) {
        urls.get(id)?.then((url) => URL.revokeObjectURL(url), () => { });
        urls.delete(id);
        blobs.delete(id);
    }
    function trim() {
        let total = [...blobs.values()].reduce((sum, entry) => sum + entry.size, 0);
        for (const [id, entry] of blobs) {
            if (total <= limit)
                break;
            // Незавершённые чтения сохраняем; URL живут до явного release, независимо от кеша Blob.
            if (!entry.size)
                continue;
            total -= entry.size;
            blobs.delete(id);
        }
    }
    function read(file) {
        const id = typeof file === 'string' ? file : file.id;
        const hit = blobs.get(id);
        if (hit) {
            blobs.delete(id);
            blobs.set(id, hit);
            return hit.promise;
        }
        const promise = (async () => {
            const record = await resolve(file);
            const blob = await transport.read(record);
            if (blob.size !== record.size)
                throw new Error(`Файл «${record.name}» повреждён: ${blob.size} байт вместо ${record.size}`);
            if (record.sha256 && (await sha256Hex(blob)) !== record.sha256)
                throw new Error(`Файл «${record.name}» повреждён: не совпала контрольная сумма`);
            return blob;
        })();
        blobs.set(id, { promise, size: 0 });
        void promise.then((blob) => {
            if (blobs.get(id)?.promise !== promise)
                return;
            blobs.set(id, { promise, size: blob.size });
            trim();
        }, () => {
            if (blobs.get(id)?.promise === promise)
                blobs.delete(id);
        });
        return promise;
    }
    function objectUrl(file) {
        const id = typeof file === 'string' ? file : file.id;
        let promise = urls.get(id);
        if (!promise) {
            promise = read(file).then((blob) => URL.createObjectURL(blob));
            urls.set(id, promise);
            const pending = promise;
            void promise.catch(() => {
                if (urls.get(id) === pending)
                    urls.delete(id);
            });
        }
        return promise;
    }
    async function upload(data, opts) {
        if (data.size > transport.maxFileSize)
            throw new Error('Файл больше допустимого размера');
        if (opts.signal?.aborted)
            throw new Error('Загрузка отменена');
        return transport.upload(data, opts);
    }
    return {
        kind: transport.kind,
        maxFileSize: transport.maxFileSize,
        get: (id) => transport.get(id),
        upload,
        read,
        objectUrl,
        release,
        async download(file) {
            const record = await resolve(file);
            const blob = await read(record);
            if (!transport.save)
                throw new Error('Сохранение файла недоступно');
            await transport.save(blob, record.name);
        },
        async remove(file, opts) {
            await transport.remove(file, opts);
            release(typeof file === 'string' ? file : file.id);
        },
    };
}
