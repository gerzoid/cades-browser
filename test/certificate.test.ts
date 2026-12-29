import { describe, expect, it } from 'vitest';
import { checkExpiry, parseSubject } from '../src/index';

describe('parseSubject', () => {
    it('сотрудник организации: русские имена полей', () => {
        const s = parseSubject('CN="ООО ""Ромашка""", SN=Иванов, G=Иван Иванович, T=Директор, O="ООО ""Ромашка""", '
            + 'E=ivanov@example.test, ИНН=123456789012, ИНН ЮЛ=7712345678, ОГРН=1027700000001, СНИЛС=123-456-789 01');

        expect(s).toEqual({
            commonName: 'ООО "Ромашка"',
            surname: 'Иванов',
            givenName: 'Иван Иванович',
            fullName: 'Иванов Иван Иванович',
            organization: 'ООО "Ромашка"',
            title: 'Директор',
            email: 'ivanov@example.test',
            inn: '123456789012',
            organizationInn: '7712345678',
            ogrn: '1027700000001',
            snils: '12345678901',
        });
    });

    it('латинские имена и OID', () => {
        expect(parseSubject('INN=123456789012, INNLE=7712345678, OGRNIP=304500116000157'))
            .toMatchObject({ inn: '123456789012', organizationInn: '7712345678', ogrnip: '304500116000157' });
        expect(parseSubject('OID.1.2.643.3.131.1.1=123456789012, 1.2.643.100.3=12345678901'))
            .toMatchObject({ inn: '123456789012', snils: '12345678901' });
    });

    it('ИНН организации с двумя нулями — старый формат', () => {
        const s = parseSubject('CN=ООО Ромашка, O=ООО Ромашка, ИНН=007712345678');

        expect(s.organizationInn).toBe('7712345678');
        expect(s.inn).toBeUndefined();
        expect(s.fullName).toBeUndefined();
    });

    it('физическое лицо без SN и G: ФИО из CN; мусор в номере отбрасывается', () => {
        const s = parseSubject('CN=Петров Пётр Петрович, ИНН=#120C313233');

        expect(s.fullName).toBe('Петров Пётр Петрович');
        expect(s.inn).toBeUndefined();
    });
});

describe('checkExpiry', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const check = (validTo: string, extra = {}) => checkExpiry({ validTo, ...extra }, { now });

    it('действует — без сообщения', () => {
        expect(check('2027-12-01T12:00:00Z')).toEqual({ state: 'valid', daysLeft: 365 });
    });

    it('скоро истекает: граница включительно, порог настраивается', () => {
        expect(check('2026-12-31T12:00:00Z')).toMatchObject({ state: 'expiring', daysLeft: 30 });
        expect(check('2026-12-31T12:00:01Z').state).toBe('valid');
        expect(check('2026-12-06T12:00:00Z').message).toBe('Сертификат истекает через 5 дн. (06.12.2026)');
        expect(check('2026-12-02T11:00:00Z').message).toContain('менее чем через сутки');
        expect(checkExpiry({ validTo: '2026-12-06T12:00:00Z' }, { now, warnDays: 3 }).state).toBe('valid');
    });

    it('истёк и ещё не начал действовать', () => {
        expect(check('2026-11-30T12:00:00Z')).toMatchObject({ state: 'expired', daysLeft: 0 });
        expect(check('2027-12-05T12:00:00Z', { validFrom: '2026-12-05T12:00:00Z' }))
            .toMatchObject({ state: 'notYetValid', message: 'Сертификат начнёт действовать 05.12.2026' });
    });
});
