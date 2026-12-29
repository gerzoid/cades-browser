import { base64ToBytes, bytesToBase64, stripWhitespace } from './base64.js';
import { checkExpiry } from './certificate.js';
import { CadesError, extractHresult } from './errors.js';
import { PluginLoader } from './loader.js';
import type {
    CadesClientOptions,
    CadesPlugin,
    CertificateInfo,
    CoSignOptions,
    DataSource,
    DiagnosticReport,
    DiagnosticStep,
    ListCertificatesOptions,
    ProbeResult,
    SignerInfo,
    SignOptions,
    SignResult,
    VerifyOptions,
    VerifyResult,
} from './types.js';

type Gen<T> = Generator<any, T, any>;

/** Номера типов провайдеров КриптоПро: 80 и 81 — ГОСТ 2012, 75 и 71 — прежние ГОСТы. */
const PROVIDER_TYPES: ReadonlyArray<readonly [number, string]> = [
    [80, 'ГОСТ Р 34.10-2012 (256 бит)'],
    [81, 'ГОСТ Р 34.10-2012 (512 бит)'],
    [75, 'ГОСТ Р 34.10-2001'],
    [71, 'ГОСТ Р 34.10-94'],
];

/**
 * Клиент электронной подписи в браузере (КриптоПро ЭЦП Browser plug-in, CAdES-BES).
 * Ключ пользователя не покидает его компьютер: страница получает только готовую подпись.
 */
export class CadesClient {
    private readonly loader: PluginLoader;
    private readonly fetchImpl: typeof fetch | undefined;

    constructor(options: CadesClientOptions = {}) {
        this.loader = new PluginLoader(options);
        this.fetchImpl = options.fetch;
    }

    /** Есть ли плагин. Ошибку не бросает — подходит, чтобы решить, показывать ли кнопку подписи. */
    async probe(): Promise<ProbeResult> {
        try {
            await this.loader.ready();

            return { available: true, version: await this.pluginVersion(this.loader.plugin()) };
        } catch (e) {
            return { available: false, error: this.loader.describe(e) };
        }
    }

    /** Сертификаты личного хранилища текущего пользователя (по умолчанию — действующие и с закрытым ключом). */
    async listCertificates(options: ListCertificatesOptions = {}): Promise<CertificateInfo[]> {
        await this.loader.ready();
        const plugin = this.loader.plugin();

        try {
            return await plugin.async_spawn(function* (): Gen<CertificateInfo[]> {
                const store = yield* openStore(plugin);
                let stored: CertificateInfo[];

                try {
                    stored = yield* readCertificates(store, options);
                } finally {
                    yield* closeStore(store);
                }

                if (!options.includeContainers) {
                    return stored;
                }

                try {
                    return mergeCertificates(stored, yield* readContainerCertificates(plugin, options));
                } catch {
                    // Старый плагин не знает хранилища контейнеров. Причину показывает diagnose().
                    return stored;
                }
            });
        } catch (e) {
            throw new CadesError('PLUGIN_ERROR', this.loader.describe(e), { cause: e });
        }
    }

    /** Подпись CAdES-BES (по умолчанию отсоединённая). */
    async sign(options: SignOptions): Promise<SignResult> {
        return this.run(options, null);
    }

    /**
     * Соподпись: к существующему контейнеру добавляется ещё один подписант.
     * Результат — тот же контейнер CMS со всеми прежними подписями плюс новая.
     */
    async coSign(options: CoSignOptions): Promise<SignResult> {
        if (options.detached === false) {
            throw new CadesError('INVALID_ARGUMENT', 'Соподпись поддерживается только для отсоединённой подписи.');
        }

        const existing = await this.toBase64(options.existingSignature, options.signal,
            'Не удалось получить существующую подпись');

        return this.run(options, existing);
    }

    /**
     * Проверка подписи средствами плагина (цепочка доверия строится на компьютере пользователя).
     * Ошибку проверки возвращает как valid = false, а не бросает. Подписанты читаются и тогда,
     * когда проверка не прошла: например, по просроченному сертификату видно, кто подписал.
     */
    async verify(options: VerifyOptions): Promise<VerifyResult> {
        await this.loader.ready();
        const plugin = this.loader.plugin();
        const detached = options.detached !== false;

        const content = await this.toBase64(options.data, options.signal, 'Не удалось получить файл для проверки');
        const signature = await this.toBase64(options.signature, options.signal, 'Не удалось получить подпись');

        const describe = (e: unknown) => this.loader.describe(e);

        try {
            return await plugin.async_spawn(function* (): Gen<VerifyResult> {
                const signedData = yield plugin.CreateObjectAsync('CAdESCOM.CadesSignedData');

                if (detached) {
                    yield signedData.propset_ContentEncoding(plugin.CADESCOM_BASE64_TO_BINARY);
                    yield signedData.propset_Content(content);
                }

                let error: string | undefined;
                try {
                    yield signedData.VerifyCades(signature, plugin.CADESCOM_CADES_BES, detached);
                } catch (e) {
                    error = describe(e);
                }

                const signers = yield* readSigners(signedData);

                return error === undefined ? { valid: true, signers } : { valid: false, error, signers };
            });
        } catch (e) {
            return { valid: false, error: describe(e), signers: [] };
        }
    }

    /**
     * Полная проверка рабочего места: браузер, расширение, плагин, криптопровайдеры, хранилище,
     * закрытые ключи и пробное подписание. Ошибку не бросает — возвращает отчёт со всеми шагами,
     * чтобы было видно, какой именно шаг ломается. Пробная подпись может вызвать запрос PIN.
     */
    async diagnose(thumbprint?: string): Promise<DiagnosticReport> {
        const steps: DiagnosticStep[] = [];
        const add = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail: detail ?? '' });
        const done = (): DiagnosticReport => ({ steps, ok: steps.every(s => s.ok) });
        const describe = (e: unknown) => this.loader.describe(e);

        add('Адрес страницы', window.isSecureContext,
            `${location.protocol}//${location.host}`
            + (window.isSecureContext
                ? ' — защищённый контекст'
                : ' — НЕ защищённый контекст: по http плагин работает только на localhost'));

        add('Браузер', true, navigator.userAgent);

        let plugin: CadesPlugin;
        try {
            await this.loader.ready();
            plugin = this.loader.plugin();
            add('Расширение и плагин', true, 'плагин ответил');
        } catch (e) {
            add('Расширение и плагин', false, describe(e));
            add('Скрипт плагина', !!(globalThis as any).cadesplugin, this.loader.shimSummary());
            add('Расширение', !!(globalThis as any).cpcsp_chrome_nmcades, this.loader.extensionSummary());
            return done();
        }

        add('Скрипт плагина', true, this.loader.shimSummary());

        const state = this.loader.state;
        const extVersion = await this.loader.extensionVersion();
        add('Расширение', state.pluginObjectSet !== false,
            (extVersion ? 'версия ' + extVersion + '; ' : 'версия не отвечает; ')
            + (state.pluginObjectSet === true
                ? 'объект плагина передан шиму'
                : state.pluginObjectSet === false
                    ? 'объект плагина шиму НЕ передан'
                    : 'передача объекта плагина не отслеживалась (шим был на странице до библиотеки)')
            + '; ' + this.loader.extensionSummary());

        // Главная проверка плагина — создаётся ли его объект. Версия читается следом
        // и на работоспособность не влияет: у части сборок она просто не отдаётся наружу.
        let about: any;
        try {
            about = await plugin.CreateObjectAsync('CAdESCOM.About');
            add('Объекты CAdESCOM', true, 'создаются');
        } catch (e) {
            add('Объекты CAdESCOM', false, describe(e));
            return done();
        }

        let versionObject: unknown = null;
        try {
            versionObject = await about.PluginVersion;
        } catch { /* версия недоступна */ }

        const version = await versionText(versionObject);
        add('Версия плагина', true, version ?? 'версия не читается этой сборкой плагина — на подпись не влияет');

        // Тип провайдера задан в сертификате; если нужного типа нет, подпись падает
        // с «не найден криптопровайдер», хотя CSP формально установлен.
        const found: string[] = [];

        for (const [type, title] of PROVIDER_TYPES) {
            let name: string;
            try {
                name = await about.CSPName(type);
            } catch {
                continue; // провайдера такого типа нет — это нормально
            }

            if (!name) {
                continue;
            }

            // Версия необязательна: имя провайдера уже доказывает, что он установлен.
            let cspVersion: string | null = null;
            try {
                cspVersion = await versionText(await about.CSPVersion('', type));
            } catch { /* версия недоступна */ }

            found.push(`${title}: ${name}${cspVersion ? ' ' + cspVersion : ''}`);
        }

        add('Криптопровайдеры', found.length > 0,
            found.length > 0
                ? found.join('; ')
                : 'ни один провайдер ГОСТ не отвечает. КриптоПро CSP не установлен, установлен для другого '
                  + 'пользователя Windows или истёк срок его лицензии — проверьте «КриптоПро CSP → Общие → '
                  + 'Срок действия лицензии»');

        let certificates: CertificateInfo[];
        try {
            const stored = await this.listCertificates();
            const containers = await this.probeContainers(plugin, stored);
            certificates = [...stored, ...containers.found];

            add('Личное хранилище', certificates.length > 0,
                stored.length > 0
                    ? `сертификатов с закрытым ключом: ${stored.length}`
                    : containers.found.length > 0
                        ? 'действующих сертификатов нет, но они есть в контейнерах ключей — подписывать ими можно'
                        : 'нет действующих сертификатов с закрытым ключом. Возможно, браузер запущен от другой учётной записи Windows');
            add('Контейнеры ключей', true, containers.detail);
        } catch (e) {
            add('Личное хранилище', false, describe(e));
            return done();
        }

        const target = certificates.find(c => c.thumbprint === thumbprint) ?? certificates[0];
        if (!target) {
            return done();
        }

        const { message: expiryWarning } = checkExpiry(target);
        add('Проверяемый сертификат', true, target.subject + (expiryWarning ? '. ' + expiryWarning : ''));

        // Провайдер закрытого ключа — главный ответ на «не найден криптопровайдер».
        try {
            const key = await this.privateKeyInfo(plugin, target.thumbprint);
            add('Закрытый ключ', true,
                `провайдер «${key.provider}», тип ${key.providerType}, контейнер ${key.container}`);
        } catch (e) {
            add('Закрытый ключ', false, describe(e));
        }

        // Пробная подпись: сначала без проверки сертификата, затем с проверкой. Разница между
        // результатами отделяет проблему с ключом от проблемы с цепочкой.
        const probeContent = bytesToBase64(new TextEncoder().encode('cades-browser-diagnostics'));

        try {
            await this.signBase64(plugin, target.thumbprint, probeContent, null, {
                detached: true, checkCertificate: false, includeSigningTime: true,
            });
            add('Пробная подпись', true, 'ключ доступен, подпись создана');
        } catch (e) {
            add('Пробная подпись', false, describe(e));
            return done();
        }

        try {
            await this.signBase64(plugin, target.thumbprint, probeContent, null, {
                detached: true, checkCertificate: true, includeSigningTime: true,
            });
            add('Проверка цепочки сертификата', true, 'цепочка построена и принята');
        } catch (e) {
            add('Проверка цепочки сертификата', false, describe(e)
                + '. Установите корневой и промежуточные сертификаты вашего удостоверяющего центра '
                + 'и проверьте доступ к спискам отзыва');
        }

        return done();
    }

    // ---- внутреннее ----

    private async run(options: SignOptions, existing: string | null): Promise<SignResult> {
        if (!options.thumbprint) {
            throw new CadesError('INVALID_ARGUMENT', 'Не указан отпечаток сертификата.');
        }

        await this.loader.ready();
        const plugin = this.loader.plugin();

        const content = await this.toBase64(options.data, options.signal, 'Не удалось получить файл для подписи');

        let base64: string;
        try {
            base64 = await this.signBase64(plugin, options.thumbprint, content, existing, {
                detached: options.detached !== false,
                checkCertificate: options.checkCertificate !== false,
                includeSigningTime: options.includeSigningTime !== false,
            });
        } catch (e) {
            if (e instanceof CadesError) {
                throw e;
            }

            // Плагин бросает строки с кодом вида (0x8007065B) — превращаем их в текст с причиной.
            throw new CadesError('SIGN_FAILED', this.loader.describe(e), {
                cause: e,
                hresult: extractHresult(String((e as Error)?.message ?? e)),
            });
        }

        const clean = stripWhitespace(base64);

        return { base64: clean, bytes: base64ToBytes(clean), thumbprint: options.thumbprint };
    }

    private signBase64(
        plugin: CadesPlugin,
        thumbprint: string,
        content: string,
        existing: string | null,
        opts: { detached: boolean; checkCertificate: boolean; includeSigningTime: boolean },
    ): Promise<string> {
        const describe = (e: unknown) => this.loader.describe(e);

        return plugin.async_spawn(() => withCertificate(plugin, thumbprint, function* (certificate): Gen<string> {
            const signer = yield plugin.CreateObjectAsync('CAdESCOM.CPSigner');
            yield signer.propset_Certificate(certificate);
            yield signer.propset_CheckCertificate(opts.checkCertificate);

            // Время подписания — обычный атрибут; проверяющая сторона увидит его в подписи.
            if (opts.includeSigningTime) {
                const signingTime = yield plugin.CreateObjectAsync('CAdESCOM.CPAttribute');
                yield signingTime.propset_Name(plugin.CADESCOM_AUTHENTICATED_ATTRIBUTE_SIGNING_TIME);
                yield signingTime.propset_Value(new Date());
                const attributes = yield signer.AuthenticatedAttributes2;
                yield attributes.Add(signingTime);
            }

            const signedData = yield plugin.CreateObjectAsync('CAdESCOM.CadesSignedData');
            yield signedData.propset_ContentEncoding(plugin.CADESCOM_BASE64_TO_BINARY);
            yield signedData.propset_Content(content);

            if (existing) {
                // Соподпись возможна только после загрузки существующего контейнера через VerifyCades.
                try {
                    yield signedData.VerifyCades(existing, plugin.CADESCOM_CADES_BES, true);
                } catch (e) {
                    throw new CadesError('SIGN_FAILED',
                        'Существующая подпись не принята плагином: ' + describe(e), { cause: e });
                }

                return yield signedData.CoSignCades(signer, plugin.CADESCOM_CADES_BES, true);
            }

            return yield signedData.SignCades(signer, plugin.CADESCOM_CADES_BES, opts.detached);
        }));
    }

    private privateKeyInfo(plugin: CadesPlugin, thumbprint: string) {
        type KeyInfo = { provider: string; providerType: number; container: string };

        return plugin.async_spawn(() => withCertificate(plugin, thumbprint, function* (certificate): Gen<KeyInfo> {
            const key = yield certificate.PrivateKey;
            const provider: string = yield key.ProviderName;
            const providerType: number = yield key.ProviderType;
            const container: string = yield key.UniqueContainerName;

            return { provider, providerType, container };
        }));
    }

    /** Действующие сертификаты из контейнеров ключей, которых нет среди stored, и итог поиска для отчёта. */
    private async probeContainers(
        plugin: CadesPlugin, stored: CertificateInfo[],
    ): Promise<{ found: CertificateInfo[]; detail: string }> {
        try {
            const all = await plugin.async_spawn(() => readContainerCertificates(plugin, {}));
            const found = all.filter(c => !stored.some(s => s.thumbprint === c.thumbprint));

            return { found, detail: `сертификатов, не установленных в личное хранилище: ${found.length}` };
        } catch (e) {
            return {
                found: [],
                detail: 'поиск недоступен, нужен плагин 2.0.13292 или новее — на подпись сертификатами '
                    + 'из личного хранилища не влияет. ' + this.loader.describe(e),
            };
        }
    }

    private async pluginVersion(plugin: CadesPlugin): Promise<string | null> {
        try {
            const about = await plugin.CreateObjectAsync('CAdESCOM.About');

            return await versionText(await about.PluginVersion);
        } catch {
            return null;
        }
    }

    /** Источник данных → base64. Строка трактуется как уже готовый base64. */
    private async toBase64(source: DataSource | string, signal: AbortSignal | undefined, failure: string): Promise<string> {
        if (typeof source === 'string') {
            return stripWhitespace(source);
        }

        if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) {
            return bytesToBase64(source);
        }

        if (typeof Blob !== 'undefined' && source instanceof Blob) {
            return bytesToBase64(await source.arrayBuffer());
        }

        if (source && typeof (source as { url?: unknown }).url === 'string') {
            const { url, init } = source as { url: string; init?: RequestInit };
            const doFetch = this.fetchImpl ?? globalThis.fetch.bind(globalThis);
            let response: Response;

            try {
                response = await doFetch(url, { credentials: 'same-origin', ...init, signal: signal ?? init?.signal });
            } catch (e) {
                throw new CadesError('FETCH_FAILED', `${failure}: ${(e as Error)?.message ?? e}`, { cause: e });
            }

            if (!response.ok) {
                throw new CadesError('FETCH_FAILED', `${failure} (HTTP ${response.status}).`);
            }

            return bytesToBase64(await response.arrayBuffer());
        }

        throw new CadesError('INVALID_ARGUMENT', 'Неподдерживаемый источник данных.');
    }
}

function* openStore(plugin: CadesPlugin): Gen<any> {
    const store = yield plugin.CreateObjectAsync('CAdESCOM.Store');
    yield store.Open(plugin.CAPICOM_CURRENT_USER_STORE, plugin.CAPICOM_MY_STORE, plugin.CAPICOM_STORE_OPEN_MAXIMUM_ALLOWED);

    return store;
}

/** Хранилище контейнеров: сертификаты с токенов и из реестра, в том числе не установленные в личное хранилище. */
function* openContainerStore(plugin: CadesPlugin): Gen<any> {
    const store = yield plugin.CreateObjectAsync('CAdESCOM.Store');
    // Шим старой версии, уже подключённый на странице, может не знать этой константы.
    yield store.Open(plugin.CADESCOM_CONTAINER_STORE ?? 100);

    return store;
}

function* closeStore(store: any): Gen<void> {
    try {
        yield store.Close();
    } catch {
        // хранилище уже закрыто или плагин недоступен — исходная ошибка важнее
    }
}

/** Сертификаты открытого хранилища с учётом фильтров. */
function* readCertificates(
    store: any, options: ListCertificatesOptions, fromContainer = false,
): Gen<CertificateInfo[]> {
    const { includeExpired = false, includeWithoutPrivateKey = false } = options;
    const certificates = yield store.Certificates;
    const count: number = yield certificates.Count;
    const result: CertificateInfo[] = [];
    const now = new Date();

    for (let i = 1; i <= count; i++) {
        const cert = yield certificates.Item(i);

        // В контейнере закрытый ключ есть по определению.
        const hasPrivateKey = fromContainer || Boolean(yield cert.HasPrivateKey());
        if (!hasPrivateKey && !includeWithoutPrivateKey) {
            continue;
        }

        const validTo = new Date(yield cert.ValidToDate);
        if (validTo < now && !includeExpired) {
            continue;
        }

        const info: CertificateInfo = {
            thumbprint: yield cert.Thumbprint,
            subject: yield cert.SubjectName,
            issuer: yield cert.IssuerName,
            validTo: validTo.toISOString(),
            hasPrivateKey,
        };

        // Необязательные поля: у части сборок плагина они не отдаются.
        const validFrom = toIsoDate(yield* optional(() => cert.ValidFromDate));
        if (validFrom) {
            info.validFrom = validFrom;
        }

        const serial = yield* optional(() => cert.SerialNumber);
        if (typeof serial === 'string' && serial) {
            info.serialNumber = serial;
        }

        if (fromContainer) {
            info.fromContainer = true;
        }

        result.push(info);
    }

    return result;
}

function* readContainerCertificates(plugin: CadesPlugin, options: ListCertificatesOptions): Gen<CertificateInfo[]> {
    const store = yield* openContainerStore(plugin);

    try {
        return yield* readCertificates(store, options, true);
    } finally {
        yield* closeStore(store);
    }
}

/** Дополняет личное хранилище контейнерами. Запись без ключа заменяется найденной в контейнере: ею можно подписать. */
function mergeCertificates(stored: CertificateInfo[], containers: CertificateInfo[]): CertificateInfo[] {
    const result = [...stored];

    for (const cert of containers) {
        const index = result.findIndex(c => c.thumbprint === cert.thumbprint);
        if (index < 0) {
            result.push(cert);
        } else if (!result[index].hasPrivateKey) {
            result[index] = cert;
        }
    }

    return result;
}

function* findCertificate(plugin: CadesPlugin, store: any, thumbprint: string): Gen<any> {
    const certificates = yield store.Certificates;
    const found = yield certificates.Find(plugin.CAPICOM_CERTIFICATE_FIND_SHA1_HASH, thumbprint);
    const count: number = yield found.Count;

    return count > 0 ? yield found.Item(1) : null;
}

/**
 * Находит сертификат и выполняет с ним действие, пока его хранилище открыто. Сначала личное хранилище,
 * затем контейнеры ключей — если там его нет или он установлен без привязки к закрытому ключу.
 */
function* withCertificate<T>(plugin: CadesPlugin, thumbprint: string, use: (certificate: any) => Gen<T>): Gen<T> {
    let containerError: unknown;
    const store = yield* openStore(plugin);

    try {
        const stored = yield* findCertificate(plugin, store, thumbprint);
        if (stored && (yield stored.HasPrivateKey())) {
            return yield* use(stored);
        }

        let containers: any = null;
        try {
            containers = yield* openContainerStore(plugin);
        } catch (e) {
            containerError = e; // старый плагин: хранилища контейнеров нет
        }

        if (containers) {
            try {
                const contained = yield* findCertificate(plugin, containers, thumbprint);
                if (contained) {
                    return yield* use(contained);
                }
            } finally {
                yield* closeStore(containers);
            }
        }

        if (stored) {
            return yield* use(stored); // ключа нет: пусть причину назовёт сам плагин
        }
    } finally {
        yield* closeStore(store);
    }

    throw new CadesError('CERTIFICATE_NOT_FOUND',
        'Сертификат не найден в хранилище. Обновите список и выберите снова.', { cause: containerError });
}

/** Подписанты проверенного контейнера. На итог проверки не влияет, поэтому ошибок не бросает. */
function* readSigners(signedData: any): Gen<SignerInfo[]> {
    const signers = yield* optional(() => signedData.Signers);
    const count = Number((yield* optional(() => signers.Count)) ?? 0);
    const result: SignerInfo[] = [];

    for (let i = 1; i <= count; i++) {
        // Нечитаемый подписант остаётся в списке пустым: иначе число подписей было бы неверным.
        const signer = yield* optional(() => signers.Item(i));
        const cert = yield* optional(() => signer.Certificate);
        const status = yield* optional(() => signer.SignatureStatus);
        const signatureValid = yield* optional(() => status.IsValid);

        const info: SignerInfo = {
            thumbprint: yield* optional(() => cert.Thumbprint),
            subject: yield* optional(() => cert.SubjectName),
            issuer: yield* optional(() => cert.IssuerName),
            serialNumber: yield* optional(() => cert.SerialNumber),
            validFrom: toIsoDate(yield* optional(() => cert.ValidFromDate)),
            validTo: toIsoDate(yield* optional(() => cert.ValidToDate)),
            // Если в подписи нет времени, плагин не возвращает пустое значение, а бросает 0x80092004.
            signingTime: toIsoDate(yield* optional(() => signer.SigningTime)),
            timestampTime: toIsoDate(yield* optional(() => signer.SignatureTimeStampTime)),
            signatureValid: typeof signatureValid === 'boolean' ? signatureValid : undefined,
        };
        result.push(info);
    }

    return result;
}

/** Значение свойства, которого может не быть у этой сборки плагина или в этой подписи. */
function* optional(read: () => any): Gen<any> {
    try {
        return (yield read()) ?? undefined;
    } catch {
        return undefined;
    }
}

/** Дата плагина → ISO 8601. Пустые и нулевые даты означают «значения нет». */
function toIsoDate(value: unknown): string | undefined {
    if (value === undefined || value === null || value === '') {
        return undefined;
    }

    const time = new Date(value as string | Date).getTime();

    return time > 0 ? new Date(time).toISOString() : undefined;
}

/**
 * Приводит объект версии CAdESCOM к строке. Разные сборки плагина отдают его по-разному:
 * у одних работает строковое представление, у других — только составные свойства.
 */
async function versionText(version: any): Promise<string | null> {
    if (version === undefined || version === null) {
        return null;
    }

    try {
        const text = await version.toString();

        // Прокси плагина может вернуть «[object Object]» — такую строку показывать нечего.
        if (typeof text === 'string' && /\d/.test(text)) {
            return text;
        }
    } catch { /* пробуем разобрать по частям */ }

    try {
        const major = await version.MajorVersion;
        if (major !== undefined && major !== null) {
            const minor = await version.MinorVersion;
            const build = await version.BuildVersion;

            return `${major}.${minor ?? 0}.${build ?? 0}`;
        }
    } catch { /* версия недоступна */ }

    return null;
}
