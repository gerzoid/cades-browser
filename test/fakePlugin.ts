import { vi } from 'vitest';

export interface FakeCert {
    thumbprint: string;
    subject: string;
    issuer?: string;
    validTo: string;
    hasKey?: boolean;
}

/** Запускает генератор так же, как async_spawn шима: промисы ожидаются, отказы бросаются внутрь. */
function spawn<T>(gen: () => Generator<any, T, any>): Promise<T> {
    const it = gen();
    const step = (verb: 'next' | 'throw', arg?: unknown): Promise<T> => {
        let r: IteratorResult<any, T>;
        try {
            r = it[verb](arg);
        } catch (e) {
            return Promise.reject(e);
        }
        if (r.done) {
            return Promise.resolve(r.value);
        }
        return Promise.resolve(r.value).then(v => step('next', v), e => step('throw', e));
    };

    return step('next');
}

/** Поддельный window.cadesplugin: промис с методами, как в Chromium-ветке шима. */
export function installFakePlugin(certs: FakeCert[], hooks: {
    signError?: string;
    verifyError?: string;
    calls?: string[];
} = {}) {
    const calls = hooks.calls ?? [];
    const closed = { count: 0 };

    const certObject = (c: FakeCert) => ({
        Thumbprint: Promise.resolve(c.thumbprint),
        SubjectName: Promise.resolve(c.subject),
        IssuerName: Promise.resolve(c.issuer ?? 'CN=Test CA'),
        ValidToDate: Promise.resolve(c.validTo),
        HasPrivateKey: () => Promise.resolve(c.hasKey ?? true),
        PrivateKey: Promise.resolve({
            ProviderName: Promise.resolve('Crypto-Pro GOST R 34.10-2012 CSP'),
            ProviderType: Promise.resolve(80),
            UniqueContainerName: Promise.resolve('\.\REGISTRY\test'),
        }),
    });

    const store = {
        Open: vi.fn(async () => { calls.push('store.Open'); }),
        Close: vi.fn(async () => { closed.count++; calls.push('store.Close'); }),
        get Certificates() {
            return Promise.resolve({
                Count: Promise.resolve(certs.length),
                Item: (i: number) => Promise.resolve(certObject(certs[i - 1])),
                Find: (_type: number, thumbprint: string) => {
                    const hit = certs.filter(c => c.thumbprint === thumbprint);
                    return Promise.resolve({
                        Count: Promise.resolve(hit.length),
                        Item: (i: number) => Promise.resolve(certObject(hit[i - 1])),
                    });
                },
            });
        },
    };

    const signedData = {
        propset_ContentEncoding: vi.fn(async () => {}),
        propset_Content: vi.fn(async (c: string) => { calls.push('content:' + c); }),
        VerifyCades: vi.fn(async (sig: string, _t: number, detached: boolean) => {
            calls.push(`VerifyCades:${sig}:${detached}`);
            if (hooks.verifyError) {
                throw new Error(hooks.verifyError);
            }
        }),
        SignCades: vi.fn(async (_s: unknown, _t: number, detached: boolean) => {
            calls.push(`SignCades:${detached}`);
            if (hooks.signError) {
                throw new Error(hooks.signError);
            }
            return 'U0lH\nTkFU\n';
        }),
        CoSignCades: vi.fn(async () => { calls.push('CoSignCades'); return 'Q09T\nSUc=\n'; }),
    };

    const signer = {
        propset_Certificate: vi.fn(async () => {}),
        propset_CheckCertificate: vi.fn(async (v: boolean) => { calls.push('check:' + v); }),
        AuthenticatedAttributes2: Promise.resolve({ Add: vi.fn(async () => { calls.push('attr.Add'); }) }),
    };

    const attribute = {
        propset_Name: vi.fn(async () => {}),
        propset_Value: vi.fn(async () => {}),
    };

    const about = {
        PluginVersion: Promise.resolve({ toString: async () => '2.0.15000' }),
        CSPName: async (t: number) => {
            if (t === 80) { return 'Crypto-Pro GOST R 34.10-2012 CSP'; }
            throw new Error('нет провайдера');
        },
        CSPVersion: async () => ({ toString: async () => '5.0.12000' }),
    };

    const objects: Record<string, unknown> = {
        'CAdESCOM.Store': store,
        'CAdESCOM.CPSigner': signer,
        'CAdESCOM.CPAttribute': attribute,
        'CAdESCOM.CadesSignedData': signedData,
        'CAdESCOM.About': about,
    };

    const plugin: any = Object.assign(Promise.resolve(), {
        async_spawn: spawn,
        CreateObjectAsync: async (id: string) => objects[id],
        CAPICOM_CURRENT_USER_STORE: 2,
        CAPICOM_MY_STORE: 'My',
        CAPICOM_STORE_OPEN_MAXIMUM_ALLOWED: 2,
        CAPICOM_CERTIFICATE_FIND_SHA1_HASH: 0,
        CADESCOM_AUTHENTICATED_ATTRIBUTE_SIGNING_TIME: 0,
        CADESCOM_BASE64_TO_BINARY: 1,
        CADESCOM_CADES_BES: 1,
    });

    (globalThis as any).cadesplugin = plugin;

    return { plugin, store, signedData, signer, calls, closed };
}
