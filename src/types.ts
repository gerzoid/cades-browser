/** Объект плагина КриптоПро (window.cadesplugin после загрузки). Типизируется минимально: API у него динамический. */
export interface CadesPlugin {
    async_spawn<T>(generator: () => Generator<any, T, any>): Promise<T>;
    CreateObjectAsync(progId: string): Promise<any>;
    [key: string]: any;
}

/** Источник двоичных данных: готовые байты, Blob/File или ссылка, по которой файл забирается через fetch. */
export type DataSource =
    | ArrayBuffer
    | ArrayBufferView
    | Blob
    | { url: string; init?: RequestInit };

export interface CadesClientOptions {
    /**
     * Адрес cadesplugin_api.js. По умолчанию — файл, поставляемый с библиотекой (vendor/cadesplugin_api.js).
     * Игнорируется, если шим уже подключён на странице.
     */
    shimUrl?: string;

    /** Сколько ждать ответа плагина, мс. Для смарт-карт 4 секунд не хватает; штатное значение шима — 20 с. По умолчанию 15000. */
    loadTimeoutMs?: number;

    /** Дополнительные расшифровки кодов ошибок (HRESULT → текст); имеют приоритет над встроенными. */
    extraHints?: ReadonlyArray<readonly [code: number, text: string]>;

    /** Реализация fetch для загрузки файлов по ссылке. По умолчанию globalThis.fetch. */
    fetch?: typeof fetch;
}

export interface ProbeResult {
    available: boolean;
    /** Версия плагина, если сборка её отдаёт. */
    version?: string | null;
    /** Человекочитаемая причина недоступности. */
    error?: string;
}

export interface CertificateInfo {
    /** SHA-1 отпечаток сертификата, как его отдаёт плагин. */
    thumbprint: string;
    subject: string;
    issuer: string;
    /** Конец срока действия, ISO 8601 (UTC). */
    validTo: string;
    /** Начало срока действия, ISO 8601 (UTC), если плагин его отдал. */
    validFrom?: string;
    serialNumber?: string;
    hasPrivateKey: boolean;
}

export interface ListCertificatesOptions {
    /** Включать сертификаты с истёкшим сроком. По умолчанию false. */
    includeExpired?: boolean;
    /** Включать сертификаты без закрытого ключа. По умолчанию false. */
    includeWithoutPrivateKey?: boolean;
}

export interface SignOptions {
    /** Отпечаток сертификата из {@link CertificateInfo.thumbprint}. */
    thumbprint: string;
    /** Подписываемые данные. */
    data: DataSource;
    /** Отсоединённая подпись (по умолчанию true). false — данные включаются в контейнер. */
    detached?: boolean;
    /** Проверять сертификат (цепочку и отзыв) при подписании. По умолчанию true. */
    checkCertificate?: boolean;
    /** Добавлять атрибут «время подписания». По умолчанию true. */
    includeSigningTime?: boolean;
    /** Отмена загрузки файла по ссылке. Окно ввода PIN отменить нельзя — это делает пользователь в КриптоПро. */
    signal?: AbortSignal;
}

export interface CoSignOptions extends SignOptions {
    /** Существующая подпись: байты, ссылка либо строка base64. Новый подписант добавится в тот же контейнер. */
    existingSignature: DataSource | string;
}

export interface SignResult {
    /** CMS-контейнер в base64 (без переносов строк). */
    base64: string;
    /** Тот же контейнер в виде байтов. */
    bytes: Uint8Array;
    thumbprint: string;
}

export interface VerifyOptions {
    data: DataSource;
    /** Подпись: байты, ссылка либо строка base64. */
    signature: DataSource | string;
    /** Подпись отсоединённая (по умолчанию true). */
    detached?: boolean;
    signal?: AbortSignal;
}

export interface VerifyResult {
    valid: boolean;
    /** Причина, если valid = false. */
    error?: string;
}

export interface DiagnosticStep {
    name: string;
    ok: boolean;
    detail: string;
}

export interface DiagnosticReport {
    steps: DiagnosticStep[];
    /** Все шаги пройдены. */
    ok: boolean;
}

export interface DistinguishedName {
    /** Атрибуты в порядке следования; повторяющиеся ключи сохраняются. */
    attributes: Array<{ key: string; value: string }>;
    /** Первое значение по ключу (без учёта регистра). */
    get(key: string): string | undefined;
}
