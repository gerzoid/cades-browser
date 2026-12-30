// Имитация cadesplugin_api.js: показывает, как страница ведёт себя при ошибках плагина.
// КриптоПро для неё не нужен, подпись получается ненастоящей. Только для разработки.
//
// Сценарий задаётся в адресе скрипта: fake-cadesplugin.js?scenario=license
// Список сценариев: docs/troubleshooting.md
// Коды ошибок настоящие, тексты примерные.
(function () {
    const scenario = new URL(document.currentScript.src).searchParams.get('scenario') || 'ok';

    const DAY = 86400000;
    const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();
    const fail = (text) => Promise.reject(new Error(text));

    const person = {
        Thumbprint: '1111111111111111111111111111111111111111',
        SubjectName: 'CN=Иванов Иван Иванович, SN=Иванов, G=Иван Иванович, O="ООО ""Ромашка""", T=Директор, '
            + 'ИНН=123456789012, ИНН ЮЛ=7712345678, ОГРН=1027700000001, СНИЛС=12345678901',
        IssuerName: 'CN=Тестовый УЦ',
        SerialNumber: '01AB',
        ValidFromDate: inDays(-200),
        ValidToDate: inDays(165),
    };
    const accountant = {
        ...person,
        Thumbprint: '2222222222222222222222222222222222222222',
        SubjectName: 'CN=Петрова Анна Сергеевна, SN=Петрова, G=Анна Сергеевна, O="ООО ""Ромашка""", T=Бухгалтер, ИНН=210987654321',
        ValidToDate: inDays(5.5),
    };

    const certificate = (data) => ({
        ...data,
        HasPrivateKey: async () => true,
        get PrivateKey() {
            return scenario === 'token'
                ? fail('Не найден считыватель смарт-карт (0x8010002E)')
                : Promise.resolve({
                    ProviderName: 'Crypto-Pro GOST R 34.10-2012 Cryptographic Service Provider',
                    ProviderType: 80,
                    UniqueContainerName: 'REGISTRY\\test',
                });
        },
    });

    const collection = (items) => ({
        Count: items.length,
        Item: async (i) => certificate(items[i - 1]),
        Find: async (_type, thumbprint) => collection(items.filter((c) => c.Thumbprint === thumbprint)),
    });

    let checkCertificate = true;
    let signedBy = certificate(person);
    let signedAt = inDays(-1);

    const signError = () => ({
        license: 'Ошибка при создании подписи (0x8007065B)',
        token: 'Не найден считыватель смарт-карт (0x8010002E)',
        nocsp: 'Тип поставщика не зарегистрирован (0x80090017)',
        cancel: 'Действие было отменено пользователем (0x8010006E)',
        chain: checkCertificate ? 'Не удаётся построить цепочку сертификатов (0x800B010A)' : null,
    })[scenario];

    const sign = async () => {
        const error = signError();
        if (error) {
            throw new Error(error);
        }

        signedAt = inDays(0);

        return btoa('fake signature, not a real one');
    };

    const objects = {
        'CAdESCOM.Store': () => ({
            Open: async () => {},
            Close: async () => {},
            Certificates: collection(scenario === 'nocerts' ? [] : [person, accountant]),
        }),
        'CAdESCOM.CPSigner': () => ({
            propset_Certificate: async (value) => { signedBy = value; },
            propset_CheckCertificate: async (value) => { checkCertificate = value; },
            AuthenticatedAttributes2: { Add: async () => {} },
        }),
        'CAdESCOM.CPAttribute': () => ({ propset_Name: async () => {}, propset_Value: async () => {} }),
        'CAdESCOM.CadesSignedData': () => ({
            propset_ContentEncoding: async () => {},
            propset_Content: async () => {},
            SignCades: sign,
            CoSignCades: sign,
            VerifyCades: () => (scenario === 'badsign' ? fail('Неправильная подпись (0x80091007)') : Promise.resolve()),
            Signers: {
                Count: 1,
                Item: async () => ({
                    Certificate: signedBy,
                    SigningTime: signedAt,
                    SignatureStatus: { IsValid: scenario !== 'badsign' },
                    get SignatureTimeStampTime() { return fail('Объект или свойство не найдено (0x80092004)'); },
                }),
            },
        }),
        'CAdESCOM.About': () => ({
            PluginVersion: { toString: async () => '2.0.15400' },
            CSPName: (type) => (type === 80 && scenario !== 'nocsp'
                ? Promise.resolve('Crypto-Pro GOST R 34.10-2012 Cryptographic Service Provider')
                : fail('Тип поставщика не зарегистрирован (0x80090017)')),
            CSPVersion: async () => ({ toString: async () => '5.0.13000' }),
        }),
    };

    let resolvePlugin;
    let rejectPlugin;
    const plugin = new Promise((resolve, reject) => {
        resolvePlugin = resolve;
        rejectPlugin = reject;
    });
    plugin.catch(() => {}); // ошибку покажет библиотека

    window.cadesplugin = Object.assign(plugin, {
        JSModuleVersion: 'имитация',
        LOG_LEVEL_DEBUG: 4,
        CAPICOM_CURRENT_USER_STORE: 2,
        CAPICOM_MY_STORE: 'My',
        CAPICOM_STORE_OPEN_MAXIMUM_ALLOWED: 2,
        CAPICOM_CERTIFICATE_FIND_SHA1_HASH: 0,
        CADESCOM_CONTAINER_STORE: 100,
        CADESCOM_AUTHENTICATED_ATTRIBUTE_SIGNING_TIME: 0,
        CADESCOM_BASE64_TO_BINARY: 1,
        CADESCOM_CADES_BES: 1,
        set: () => {},
        get_extension_version: (callback) => callback('имитация'),
        CreateObjectAsync: async (name) => objects[name](),
        async_spawn(generator) {
            const it = generator();
            const step = (verb, value) => {
                let result;
                try {
                    result = it[verb](value);
                } catch (e) {
                    return Promise.reject(e);
                }

                return result.done
                    ? Promise.resolve(result.value)
                    : Promise.resolve(result.value).then((v) => step('next', v), (e) => step('throw', e));
            };

            return step('next');
        },
    });

    // Настоящее расширение отвечает не сразу, поэтому и здесь ответ приходит чуть позже загрузки скрипта.
    setTimeout(() => {
        if (scenario === 'noplugin') {
            rejectPlugin(new Error('Плагин недоступен'));
        } else if (scenario === 'untrusted') {
            const message = 'Сайт отсутствует в списке доверенных узлов КриптоПро ЭЦП Browser plug-in.';
            window.cadesplugin_untrusted_sites_disabled_callback?.(message);
            rejectPlugin(new Error(message));
        } else {
            if (scenario !== 'noobject') {
                window.cadesplugin.set({});
            }
            resolvePlugin();
        }
    }, 50);
})();
