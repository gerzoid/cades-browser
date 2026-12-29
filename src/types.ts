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
    /** true — сертификат найден в контейнере ключа (токен, реестр), в личное хранилище он не установлен. */
    fromContainer?: boolean;
}

/** Реквизиты владельца сертификата, см. parseSubject. Чего нет в сертификате, то undefined. */
export interface SubjectDetails {
    commonName?: string;
    surname?: string;
    /** Имя и отчество. */
    givenName?: string;
    /** Фамилия, имя и отчество. */
    fullName?: string;
    organization?: string;
    /** Должность. */
    title?: string;
    email?: string;
    /** ИНН физического лица, 12 цифр. */
    inn?: string;
    /** ИНН организации, 10 цифр. */
    organizationInn?: string;
    ogrn?: string;
    ogrnip?: string;
    /** СНИЛС, 11 цифр без разделителей. */
    snils?: string;
}

export interface ExpiryOptions {
    /** За сколько дней до окончания предупреждать. По умолчанию 30. */
    warnDays?: number;
    /** Момент, на который проверяется срок. По умолчанию — сейчас. */
    now?: Date;
}

export type ExpiryState = 'valid' | 'expiring' | 'expired' | 'notYetValid';

export interface ExpiryStatus {
    state: ExpiryState;
    /** Полных дней до окончания срока; 0, если он истёк. */
    daysLeft: number;
    /** Текст для пользователя; нет, если сертификат действует и скоро не истекает. */
    message?: string;
}

export interface ListCertificatesOptions {
    /** Включать сертификаты с истёкшим сроком. По умолчанию false. */
    includeExpired?: boolean;
    /** Включать сертификаты без закрытого ключа. По умолчанию false. */
    includeWithoutPrivateKey?: boolean;
    /**
     * Искать ещё и в контейнерах ключей: сертификаты с токенов, не установленные в личное хранилище.
     * Нужен плагин 2.0.13292 или новее; старый вернёт только личное хранилище. Опрос токенов
     * занимает время, поэтому по умолчанию false.
     */
    includeContainers?: boolean;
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
    /**
     * Кто подписал, в порядке следования в контейнере. Пусто, если плагин не смог прочитать подписантов.
     * При valid = false это лишь то, что записано в файле подписи, — доверять этому нельзя.
     */
    signers: SignerInfo[];
}

/** Подписант. Любого поля может не быть: плагин отдаёт только то, что есть в подписи. */
export interface SignerInfo {
    /** Отпечаток сертификата подписанта. */
    thumbprint?: string;
    /** Владелец сертификата; реквизиты разбирает parseSubject. */
    subject?: string;
    issuer?: string;
    serialNumber?: string;
    /** Срок действия сертификата подписанта, ISO 8601 (UTC). */
    validFrom?: string;
    validTo?: string;
    /** Время подписания по часам подписанта, ISO 8601 (UTC). Доверенным не является. */
    signingTime?: string;
    /** Время из штампа TSA, ISO 8601 (UTC). Есть только у подписей CAdES-T и выше. */
    timestampTime?: string;
    /** Статус этой подписи по данным плагина; нет, если сборка его не отдаёт. */
    signatureValid?: boolean;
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
