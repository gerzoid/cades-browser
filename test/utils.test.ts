import { describe, expect, it } from 'vitest';
import {
    base64ToBytes, bytesToBase64, describeCertificate, describeError, parseDistinguishedName,
} from '../src/index';

describe('describeError', () => {
    it('добавляет расшифровку известного кода', () => {
        expect(describeError('Ошибка (0x80090019)')).toContain('контейнер закрытого ключа');
    });

    it('неизвестный код и текст без кода возвращает как есть', () => {
        expect(describeError('Ошибка (0x12345678)')).toBe('Ошибка (0x12345678)');
        expect(describeError(new Error(' просто '))).toBe('просто');
        expect(describeError(undefined)).toBe('Неизвестная ошибка плагина.');
    });

    it('extraHints приоритетнее встроенных', () => {
        expect(describeError('x 0x80090010', [[0x80090010, 'своё']])).toBe('x 0x80090010 — своё');
    });
});

describe('base64', () => {
    it('туда и обратно, включая большие буферы', () => {
        const big = new Uint8Array(100_000).map((_, i) => i % 256);
        expect(base64ToBytes(bytesToBase64(big))).toEqual(big);
    });

    it('игнорирует переносы строк', () => {
        expect(new TextDecoder().decode(base64ToBytes('aGVs\r\nbG8='))).toBe('hello');
    });

    it('учитывает смещение у представления буфера', () => {
        const view = new Uint8Array([9, 104, 105, 9]).subarray(1, 3);
        expect(bytesToBase64(view)).toBe(btoa('hi'));
    });
});

describe('DN', () => {
    it('разбирает кавычки и запятые внутри значения', () => {
        const dn = parseDistinguishedName('CN=Иванов И.И., O="ООО ""Ромашка"", Москва", SN=Иванов');
        expect(dn.get('cn')).toBe('Иванов И.И.');
        expect(dn.get('O')).toBe('ООО "Ромашка", Москва');
        expect(dn.get('SN')).toBe('Иванов');
    });

    it('подпись сертификата для списка', () => {
        const text = describeCertificate({ subject: 'CN=Иванов И.И., O=ООО Ромашка', validTo: '2027-09-05T10:00:00Z' });
        expect(text).toMatch(/^Иванов И\.И\. · ООО Ромашка · до 05\.09\.2027$/);
    });
});
