import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CadesClient, CadesError, formatDiagnosticReport } from '../src/index';
import { installFakePlugin } from './fakePlugin';

const FUTURE = new Date(Date.now() + 365 * 86400_000).toISOString();
const PAST = new Date(Date.now() - 86400_000).toISOString();

const CERTS = [
    { thumbprint: 'AAAA', subject: 'CN=Иванов И.И., O=ООО Ромашка', validTo: FUTURE },
    { thumbprint: 'BBBB', subject: 'CN=Просрочен', validTo: PAST },
    { thumbprint: 'CCCC', subject: 'CN=Без ключа', validTo: FUTURE, hasKey: false },
];

const bytes = (s: string) => new TextEncoder().encode(s);

beforeEach(() => {
    vi.stubGlobal('navigator', { userAgent: 'test-agent' });
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('location', { protocol: 'https:', host: 'example.test' });
    vi.stubGlobal('document', { querySelectorAll: () => [] });
    (globalThis as any).isSecureContext = true;
});

afterEach(() => {
    delete (globalThis as any).cadesplugin;
    vi.unstubAllGlobals();
});

describe('probe', () => {
    it('возвращает версию плагина', async () => {
        installFakePlugin(CERTS);
        expect(await new CadesClient().probe()).toEqual({ available: true, version: '2.0.15000' });
    });
});

describe('listCertificates', () => {
    it('по умолчанию отбрасывает просроченные и без ключа, закрывает хранилище', async () => {
        const fake = installFakePlugin(CERTS);
        const list = await new CadesClient().listCertificates();

        expect(list.map(c => c.thumbprint)).toEqual(['AAAA']);
        expect(list[0].hasPrivateKey).toBe(true);
        expect(fake.closed.count).toBe(1);
    });

    it('флаги включают остальные', async () => {
        installFakePlugin(CERTS);
        const list = await new CadesClient().listCertificates({ includeExpired: true, includeWithoutPrivateKey: true });

        expect(list.map(c => c.thumbprint)).toEqual(['AAAA', 'BBBB', 'CCCC']);
    });
});

describe('контейнеры ключей', () => {
    const TOKEN = { thumbprint: 'DDDD', subject: 'CN=Токен', validTo: FUTURE };

    it('без includeContainers токены не опрашиваются', async () => {
        const fake = installFakePlugin(CERTS, { containers: [TOKEN] });
        const list = await new CadesClient().listCertificates();

        expect(list.map(c => c.thumbprint)).toEqual(['AAAA']);
        expect(fake.calls).not.toContain('store.Open:100');
    });

    it('добавляет сертификаты с токена без повторов и закрывает оба хранилища', async () => {
        const fake = installFakePlugin(CERTS, { containers: [CERTS[0], TOKEN, { ...TOKEN, thumbprint: 'EEEE', validTo: PAST }] });
        const list = await new CadesClient().listCertificates({ includeContainers: true });

        expect(list.map(c => [c.thumbprint, c.fromContainer])).toEqual([['AAAA', undefined], ['DDDD', true]]);
        expect(fake.opened.count).toBe(2);
        expect(fake.closed.count).toBe(2);
    });

    it('запись без ключа заменяется найденной в контейнере', async () => {
        installFakePlugin(CERTS, { containers: [CERTS[2]] });
        const list = await new CadesClient().listCertificates({ includeContainers: true, includeWithoutPrivateKey: true });

        expect(list.filter(c => c.thumbprint === 'CCCC')).toEqual([expect.objectContaining({ hasPrivateKey: true, fromContainer: true })]);
    });

    it('старый плагин: возвращается личное хранилище', async () => {
        installFakePlugin(CERTS);
        const list = await new CadesClient().listCertificates({ includeContainers: true });

        expect(list.map(c => c.thumbprint)).toEqual(['AAAA']);
    });

    it('подписывает сертификатом с токена и закрывает оба хранилища', async () => {
        const fake = installFakePlugin(CERTS, { containers: [TOKEN] });
        const result = await new CadesClient().sign({ thumbprint: 'DDDD', data: bytes('hello') });

        expect(result.base64).toBe('U0lHTkFU');
        expect(await fake.signer.propset_Certificate.mock.calls[0][0].Thumbprint).toBe('DDDD');
        expect(fake.calls.indexOf('SignCades:true')).toBeLessThan(fake.calls.indexOf('store.Close'));
        expect(fake.closed.count).toBe(2);
    });

    it('ошибка подписи с токена закрывает оба хранилища', async () => {
        const fake = installFakePlugin(CERTS, { containers: [TOKEN], signError: 'нет носителя (0x8010002E)' });
        const error = await new CadesClient().sign({ thumbprint: 'DDDD', data: bytes('x') }).catch(e => e);

        expect(error.code).toBe('SIGN_FAILED');
        expect(error.hresult).toBe(0x8010002e);
        expect(fake.closed.count).toBe(2);
    });

    it('для сертификата из личного хранилища контейнеры не опрашиваются', async () => {
        const fake = installFakePlugin(CERTS, { containers: [TOKEN] });
        await new CadesClient().sign({ thumbprint: 'AAAA', data: bytes('x') });

        expect(fake.calls).not.toContain('store.Open:100');
    });

    it('диагностика проверяет сертификат с токена, а не первый попавшийся', async () => {
        installFakePlugin(CERTS, { containers: [TOKEN] });
        const report = await new CadesClient().diagnose('DDDD');

        expect(report.ok).toBe(true);
        expect(report.steps.find(s => s.name === 'Проверяемый сертификат')?.detail).toContain('CN=Токен');
        expect(report.steps.find(s => s.name === 'Контейнеры ключей')?.detail).toMatch(/: 1$/);
    });
});

describe('sign', () => {
    it('подписывает отсоединённо и возвращает base64 без переносов', async () => {
        const fake = installFakePlugin(CERTS);
        const result = await new CadesClient().sign({ thumbprint: 'AAAA', data: bytes('hello') });

        expect(result.base64).toBe('U0lHTkFU');
        expect(new TextDecoder().decode(result.bytes)).toBe('SIGNAT');
        expect(fake.calls).toContain('content:aGVsbG8=');
        expect(fake.calls).toContain('SignCades:true');
        expect(fake.calls).toContain('check:true');
        expect(fake.closed.count).toBe(1);
    });

    it('принимает Blob и ссылку', async () => {
        const fake = installFakePlugin(CERTS);
        const fetchMock = vi.fn(async () => new Response(bytes('hello')));
        const client = new CadesClient({ fetch: fetchMock as unknown as typeof fetch });

        await client.sign({ thumbprint: 'AAAA', data: new Blob(['hello']) });
        await client.sign({ thumbprint: 'AAAA', data: { url: '/api/files/1' } });

        expect(fetchMock).toHaveBeenCalledWith('/api/files/1', expect.objectContaining({ credentials: 'same-origin' }));
        expect(fake.calls.filter(c => c === 'content:aGVsbG8=')).toHaveLength(2);
    });

    it('сертификата нет — CERTIFICATE_NOT_FOUND и хранилище закрыто', async () => {
        const fake = installFakePlugin(CERTS);
        const error = await new CadesClient().sign({ thumbprint: 'ZZZZ', data: bytes('x') }).catch(e => e);

        expect(error).toBeInstanceOf(CadesError);
        expect(error.code).toBe('CERTIFICATE_NOT_FOUND');
        expect(fake.closed.count).toBe(1);
    });

    it('расшифровывает код ошибки плагина и закрывает хранилище', async () => {
        const fake = installFakePlugin(CERTS, { signError: 'Ошибка (0x8007065B)' });
        const error = await new CadesClient().sign({ thumbprint: 'AAAA', data: bytes('x') }).catch(e => e);

        expect(error.code).toBe('SIGN_FAILED');
        expect(error.hresult).toBe(0x8007065b);
        expect(error.message).toContain('лицензии КриптоПро');
        expect(fake.closed.count).toBe(1);
    });

    it('ошибка загрузки файла — FETCH_FAILED', async () => {
        installFakePlugin(CERTS);
        const client = new CadesClient({ fetch: (async () => new Response('', { status: 404 })) as unknown as typeof fetch });
        const error = await client.sign({ thumbprint: 'AAAA', data: { url: '/x' } }).catch(e => e);

        expect(error.code).toBe('FETCH_FAILED');
        expect(error.message).toContain('HTTP 404');
    });
});

describe('coSign', () => {
    it('сначала загружает контейнер через VerifyCades, затем CoSignCades', async () => {
        const fake = installFakePlugin(CERTS);
        const result = await new CadesClient().coSign({
            thumbprint: 'AAAA',
            data: bytes('hello'),
            existingSignature: bytes('old'),
        });

        const verifyIndex = fake.calls.findIndex(c => c.startsWith('VerifyCades:'));
        const coSignIndex = fake.calls.indexOf('CoSignCades');
        expect(verifyIndex).toBeGreaterThan(-1);
        expect(coSignIndex).toBeGreaterThan(verifyIndex);
        expect(result.base64).toBe('Q09TSUc=');
    });

    it('отклонённый контейнер даёт понятную ошибку', async () => {
        installFakePlugin(CERTS, { verifyError: 'bad cms' });
        const error = await new CadesClient()
            .coSign({ thumbprint: 'AAAA', data: bytes('a'), existingSignature: 'b2xk' })
            .catch(e => e);

        expect(error.message).toContain('Существующая подпись не принята плагином');
    });

    it('не поддерживает присоединённую подпись', async () => {
        installFakePlugin(CERTS);
        const error = await new CadesClient()
            .coSign({ thumbprint: 'AAAA', data: bytes('a'), existingSignature: 'b2xk', detached: false })
            .catch(e => e);

        expect(error.code).toBe('INVALID_ARGUMENT');
    });
});

describe('verify', () => {
    it('valid / invalid', async () => {
        installFakePlugin(CERTS);
        expect(await new CadesClient().verify({ data: bytes('a'), signature: 'c2ln' })).toEqual({ valid: true, signers: [] });

        installFakePlugin(CERTS, { verifyError: 'не совпадает (0x80091008)' });
        const bad = await new CadesClient().verify({ data: bytes('a'), signature: 'c2ln' });
        expect(bad.valid).toBe(false);
        expect(bad.error).toContain('0x80091008');
    });

    it('возвращает всех подписантов; чего нет в подписи, то undefined', async () => {
        installFakePlugin(CERTS, {
            signers: [
                { cert: CERTS[0], signingTime: '2026-12-01T10:00:00Z', timestampTime: '2026-12-01T10:00:05Z', valid: true },
                { cert: CERTS[2] },
                {},
            ],
        });
        const { valid, signers } = await new CadesClient().verify({ data: bytes('a'), signature: 'c2ln' });

        expect(valid).toBe(true);
        expect(signers).toHaveLength(3);
        expect(signers[0]).toMatchObject({
            thumbprint: 'AAAA',
            subject: 'CN=Иванов И.И., O=ООО Ромашка',
            validTo: FUTURE,
            signingTime: '2026-12-01T10:00:00.000Z',
            timestampTime: '2026-12-01T10:00:05.000Z',
            signatureValid: true,
        });
        expect(signers[1].thumbprint).toBe('CCCC');
        expect(signers[1].signingTime).toBeUndefined();
        expect(signers[1].signatureValid).toBeUndefined();
        expect(signers[2].subject).toBeUndefined();
    });

    it('показывает подписантов и при неудачной проверке', async () => {
        installFakePlugin(CERTS, { verifyError: 'истёк (0x800B0101)', signers: [{ cert: CERTS[1], valid: false }] });
        const { valid, error, signers } = await new CadesClient().verify({ data: bytes('a'), signature: 'c2ln' });

        expect(valid).toBe(false);
        expect(error).toContain('0x800B0101');
        expect(signers).toEqual([expect.objectContaining({ thumbprint: 'BBBB', signatureValid: false })]);
    });
});

describe('diagnose', () => {
    it('проходит все шаги на исправном рабочем месте', async () => {
        installFakePlugin(CERTS);
        const report = await new CadesClient().diagnose('AAAA');

        expect(report.ok).toBe(true);
        expect(report.steps.map(s => s.name)).toEqual(expect.arrayContaining([
            'Расширение и плагин', 'Криптопровайдеры', 'Личное хранилище', 'Пробная подпись', 'Проверка цепочки сертификата',
        ]));
        expect(formatDiagnosticReport(report)).toContain('[ OK ] Пробная подпись');
    });

    it('падение пробной подписи останавливает отчёт с ok = false', async () => {
        installFakePlugin(CERTS, { signError: 'нет ключа (0x80090016)' });
        const report = await new CadesClient().diagnose();

        expect(report.ok).toBe(false);
        expect(report.steps.at(-1)).toMatchObject({ name: 'Пробная подпись', ok: false });
    });
});
