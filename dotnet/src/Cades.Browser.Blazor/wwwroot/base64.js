/** ArrayBuffer/Uint8Array → base64. Кусками, чтобы не упереться в лимит аргументов String.fromCharCode. */
export function bytesToBase64(input) {
    const bytes = input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}
/** base64 (допускаются пробелы и переносы строк) → байты. */
export function base64ToBytes(base64) {
    const binary = atob(stripWhitespace(base64));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}
/** Убирает пробелы и переносы строк из base64, которые плагин вставляет в подпись. */
export function stripWhitespace(base64) {
    return base64.replace(/\s+/g, '');
}
//# sourceMappingURL=base64.js.map