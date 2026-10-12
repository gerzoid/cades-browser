export type CadesErrorCode =
    | 'PLUGIN_UNAVAILABLE'
    | 'UNTRUSTED_SITE'
    | 'CERTIFICATE_NOT_FOUND'
    | 'FETCH_FAILED'
    | 'PLUGIN_ERROR'
    | 'SIGN_FAILED'
    | 'VERIFY_FAILED'
    | 'INVALID_ARGUMENT';

/** Ошибка библиотеки. message уже содержит расшифровку кода КриптоПро, если он известен. */
export class CadesError extends Error {
    readonly code: CadesErrorCode;
    /** Числовой код ошибки плагина (HRESULT), если он был в тексте. */
    readonly hresult?: number;

    constructor(code: CadesErrorCode, message: string, options?: { cause?: unknown; hresult?: number }) {
        super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
        this.name = 'CadesError';
        this.code = code;
        this.hresult = options?.hresult;
    }
}

// Коды, которые КриптоПро возвращает чаще всего. Текст плагина сам по себе мало что говорит
// пользователю, поэтому к нему добавляется причина и способ проверки.
export const KNOWN_ERRORS: ReadonlyArray<readonly [number, string]> = [
    [0x8007065b, 'истёк срок действия лицензии КриптоПро CSP — откройте «КриптоПро CSP → Общие» и введите серийный номер'],
    [0x80090017, 'тип криптопровайдера не зарегистрирован: сертификату нужен провайдер, которого нет в системе'],
    [0x80090019, 'не найден контейнер закрытого ключа: вставьте носитель или переустановите сертификат по ссылке на контейнер'],
    [0x80090016, 'контейнер закрытого ключа не найден в этом профиле Windows'],
    [0x80090010, 'доступ к закрытому ключу запрещён'],
    [0x8010002e, 'не найден считыватель смарт-карт или носитель не вставлен'],
    [0x800b010a, 'не удалось построить цепочку до доверенного корневого центра — установите корневой сертификат УЦ'],
    [0x800b0109, 'корневой сертификат УЦ отсутствует в доверенных'],
    [0x800b0101, 'истёк срок действия сертификата'],
    [0x80092013, 'недоступен список отзыва сертификатов (нет доступа к CRL удостоверяющего центра)'],
    [0x80092012, 'не удалось проверить, отозван ли сертификат'],
    [0x8009200b, 'не удалось прочитать закрытый ключ'],
    [0x80070005, 'доступ запрещён: запустите браузер от того же пользователя Windows, под которым установлен сертификат'],
];

/** Извлекает HRESULT вида 0x8007065B из текста ошибки плагина. */
export function extractHresult(text: string): number | undefined {
    const match = text.match(/0x[0-9a-f]{8}/i);
    return match ? Number.parseInt(match[0], 16) : undefined;
}

/**
 * Превращает ошибку плагина (строку, Error или что угодно) в текст с причиной.
 * Плагин бросает строки вида «... (0x8007065B)»; к ним добавляется расшифровка.
 */
export function describeError(
    e: unknown,
    extra: ReadonlyArray<readonly [number, string]> = [],
): string {
    const raw = typeof e === 'string' ? e : ((e as { message?: string } | null)?.message ?? String(e ?? ''));
    const text = raw.trim();
    const code = extractHresult(text);

    if (code === undefined) {
        return text || 'Неизвестная ошибка плагина.';
    }

    const hint = [...extra, ...KNOWN_ERRORS].find(([c]) => c === code);

    return hint ? `${text} — ${hint[1]}` : text;
}
