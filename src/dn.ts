import type { CertificateInfo, DistinguishedName } from './types.js';

/**
 * Разбирает DN сертификата («CN=Иванов И.И., O="ООО ""Ромашка""", SN=Иванов»).
 * Учитывает кавычки и экранирование, поэтому запятая внутри значения не ломает разбор.
 */
export function parseDistinguishedName(dn: string): DistinguishedName {
    const attributes: Array<{ key: string; value: string }> = [];
    let current = '';
    let inQuotes = false;

    const flush = () => {
        const part = current.trim();
        current = '';
        if (!part) {
            return;
        }

        const eq = part.indexOf('=');
        if (eq <= 0) {
            return;
        }

        let value = part.slice(eq + 1).trim();
        if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
            value = value.slice(1, -1).replace(/""/g, '"');
        }

        attributes.push({ key: part.slice(0, eq).trim(), value: value.replace(/\\(.)/g, '$1') });
    };

    for (let i = 0; i < dn.length; i++) {
        const ch = dn[i];

        if (ch === '\\' && i + 1 < dn.length) {
            current += ch + dn[++i];
        } else if (ch === '"') {
            inQuotes = !inQuotes;
            current += ch;
        } else if ((ch === ',' || ch === ';') && !inQuotes) {
            flush();
        } else {
            current += ch;
        }
    }

    flush();

    return {
        attributes,
        get: (key) => attributes.find(a => a.key.toLowerCase() === key.toLowerCase())?.value,
    };
}

/** «05.09.2027» */
export function formatDate(date: Date, locale = 'ru-RU'): string {
    return date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** «Иванов И.И. · ООО Ромашка · до 05.09.2027» — подпись для списка выбора сертификата. */
export function describeCertificate(
    certificate: Pick<CertificateInfo, 'subject' | 'validTo'>,
    locale = 'ru-RU',
): string {
    const dn = parseDistinguishedName(certificate.subject);
    const cn = dn.get('CN');
    const org = dn.get('O');
    const until = new Date(certificate.validTo);
    const untilText = Number.isNaN(until.getTime())
        ? ''
        : ` · до ${formatDate(until, locale)}`;

    return (cn ?? certificate.subject) + (org ? ` · ${org}` : '') + untilText;
}
