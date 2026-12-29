import { formatDate, parseDistinguishedName } from './dn.js';
import type { CertificateInfo, ExpiryOptions, ExpiryStatus, SubjectDetails } from './types.js';

const DAY_MS = 86_400_000;

// Один и тот же реквизит плагин называет по-разному: по-русски, латиницей или голым OID —
// зависит от версии CSP и от того, зарегистрирован ли OID в системе.
const PERSON_INN = ['ИНН', 'INN', '1.2.643.3.131.1.1'];
const ORGANIZATION_INN = ['ИНН ЮЛ', 'INNLE', 'ИНН организации', '1.2.643.100.4'];
const OGRN = ['ОГРН', 'OGRN', '1.2.643.100.1'];
const OGRNIP = ['ОГРНИП', 'OGRNIP', '1.2.643.100.5'];
const SNILS = ['СНИЛС', 'SNILS', '1.2.643.100.3'];

/**
 * Реквизиты владельца из DN сертификата: ФИО, организация, должность, ИНН, ОГРН, СНИЛС.
 * Номера возвращаются только цифрами; значение неподходящей длины отбрасывается.
 */
export function parseSubject(subject: string): SubjectDetails {
    const { attributes } = parseDistinguishedName(subject);

    const all = (names: readonly string[]): string[] => {
        const wanted = names.map(n => n.toLowerCase());

        return attributes
            .filter(a => a.value && wanted.includes(a.key.toLowerCase().replace(/^oid\./, '')))
            .map(a => a.value);
    };
    const text = (...names: string[]): string | undefined => all(names)[0];
    const number = (names: readonly string[], length: number): string | undefined =>
        all(names).map(onlyDigits).find(v => v.length === length);

    const commonName = text('CN');
    const surname = text('SN');
    const givenName = text('G', 'GN');
    const organization = text('O');

    // До появления отдельного поля «ИНН ЮЛ» ИНН организации писали в общее поле ИНН,
    // дополняя его двумя нулями до 12 знаков: 007712345678.
    const inns = all(PERSON_INN).map(onlyDigits);
    const legacyOrganizationInn = inns
        .map(v => (v.length === 12 && v.startsWith('00') ? v.slice(2) : v))
        .find(v => v.length === 10);

    return {
        commonName,
        surname,
        givenName,
        // В сертификате организации CN — её название, поэтому ФИО берётся из SN и G.
        fullName: surname && givenName
            ? `${surname} ${givenName}`
            : commonName !== organization ? commonName : undefined,
        organization,
        title: text('T', 'TITLE'),
        email: text('E', 'EMAIL', 'EMAILADDRESS'),
        inn: inns.find(v => v.length === 12 && !v.startsWith('00')),
        organizationInn: number(ORGANIZATION_INN, 10) ?? legacyOrganizationInn,
        ogrn: number(OGRN, 13),
        ogrnip: number(OGRNIP, 15),
        snils: number(SNILS, 11),
    };
}

/** Срок действия сертификата: действует, скоро истекает, истёк или ещё не начался. */
export function checkExpiry(
    certificate: Pick<CertificateInfo, 'validTo' | 'validFrom'>,
    options: ExpiryOptions = {},
): ExpiryStatus {
    const { warnDays = 30, now = new Date() } = options;
    const validTo = new Date(certificate.validTo);
    const left = validTo.getTime() - now.getTime();
    const daysLeft = Math.max(0, Math.floor(left / DAY_MS));

    if (left < 0) {
        return { state: 'expired', daysLeft, message: `Срок действия сертификата истёк ${formatDate(validTo)}` };
    }

    if (certificate.validFrom && new Date(certificate.validFrom) > now) {
        return {
            state: 'notYetValid',
            daysLeft,
            message: `Сертификат начнёт действовать ${formatDate(new Date(certificate.validFrom))}`,
        };
    }

    if (left <= warnDays * DAY_MS) {
        const when = daysLeft === 0 ? 'менее чем через сутки' : `через ${daysLeft} дн.`;

        return { state: 'expiring', daysLeft, message: `Сертификат истекает ${when} (${formatDate(validTo)})` };
    }

    return { state: 'valid', daysLeft };
}

/** «123-456-789 01» → «12345678901»; если есть что-то кроме цифр и разделителей — пустая строка. */
function onlyDigits(value: string): string {
    const compact = value.replace(/[\s-]/g, '');

    return /^\d+$/.test(compact) ? compact : '';
}
