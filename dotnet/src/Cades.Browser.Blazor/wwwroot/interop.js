// Мост между Cades.Browser.Blazor и JS-библиотекой cades-browser.
// Каждая функция возвращает конверт { ok, value } или { ok: false, code, message, hresult },
// чтобы код и HRESULT ошибки доходили до C# без разбора текста исключения.

import { CadesClient } from './index.js';

const client = new CadesClient({
    // Шим лежит рядом с модулем: адрес страницы и <base href> на него не влияют.
    shimUrl: new URL('./cadesplugin_api.js', import.meta.url).href,
});

async function wrap(action) {
    try {
        return { ok: true, value: await action() };
    } catch (e) {
        return {
            ok: false,
            code: e?.code ?? 'PLUGIN_ERROR',
            message: String(e?.message ?? e),
            hresult: e?.hresult ?? null,
        };
    }
}

const source = (data, url) => data ?? { url };

export const probe = () => wrap(() => client.probe());

export const listCertificates = (options) => wrap(() => client.listCertificates(options ?? {}));

export const sign = (thumbprint, data, url, options) => wrap(async () => {
    const result = await client.sign({ thumbprint, data: source(data, url), ...(options ?? {}) });

    return result.base64;
});

export const coSign = (thumbprint, data, url, existingSignature, signatureUrl) => wrap(async () => {
    const result = await client.coSign({
        thumbprint,
        data: source(data, url),
        existingSignature: existingSignature ?? { url: signatureUrl },
    });

    return result.base64;
});

export const verify = (data, signature) => wrap(() => client.verify({ data, signature }));

export const diagnose = (thumbprint) => wrap(async () => {
    const report = await client.diagnose(thumbprint ?? undefined);

    return { steps: report.steps };
});
