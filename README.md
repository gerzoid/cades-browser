# cades-browser

Электронная подпись CAdES-BES в браузере через **КриптоПро ЭЦП Browser plug-in**.
Библиотека вынесена из проекта Delovik, где работает в боевом режиме: подпись файла,
соподпись, список сертификатов, диагностика рабочего места.

Ключ пользователя не покидает его компьютер — страница получает только готовую подпись.
Без зависимостей, ESM, типы TypeScript в комплекте. Библиотека «безголовая»: UI вы делаете сами.

## Требования на рабочем месте

- КриптоПро CSP и **КриптоПро ЭЦП Browser plug-in**;
- расширение браузера «CryptoPro Extension for CAdES Browser Plug-in»;
- страница по **https** (по http плагин работает только на localhost);
- сайт в списке доверенных узлов плагина, если список включён администратором.

## Установка

```bash
npm install cades-browser
```

Шим `cadesplugin_api.js` от КриптоПро лежит в пакете (`vendor/`) и подключается автоматически
относительно модуля, поэтому адрес страницы и `<base href>` на него не влияют. Если ваш сборщик
переносит модуль в другое место, укажите путь явно: `new CadesClient({ shimUrl: '/lib/cadesplugin_api.js' })`.
Файл доступен также как `cades-browser/cadesplugin_api.js`.

## Быстрый старт

```ts
import { CadesClient, describeCertificate } from 'cades-browser';

const cades = new CadesClient();

const probe = await cades.probe();             // { available, version?, error? } — не бросает
if (!probe.available) { /* показать probe.error */ }

const certs = await cades.listCertificates();  // действующие, с закрытым ключом
const label = describeCertificate(certs[0]);   // «Иванов И.И. · ООО Ромашка · до 05.09.2027»

const { base64, bytes } = await cades.sign({
  thumbprint: certs[0].thumbprint,
  data: fileInput.files[0],                    // File | Blob | ArrayBuffer | Uint8Array | { url }
});
```

### Соподпись

К существующему файлу подписи добавляется ещё один подписант, прежние подписи остаются:

```ts
const result = await cades.coSign({
  thumbprint,
  data: { url: '/api/files/42/inline' },
  existingSignature: { url: '/api/signatures/7/download' }, // либо байты, либо base64-строка
});
```

### Проверка подписи

```ts
const { valid, error } = await cades.verify({ data: file, signature: sigBytes });
```

Проверка выполняется плагином на компьютере пользователя. Ошибка проверки — это `valid: false`, а не исключение.

### Диагностика рабочего места

```ts
const report = await cades.diagnose(thumbprint);   // { ok, steps: [{ name, ok, detail }] }
console.log(formatDiagnosticReport(report));
```

Шаги: защищённый контекст → браузер → расширение и плагин → объекты CAdESCOM → версия →
криптопровайдеры ГОСТ → личное хранилище → закрытый ключ → пробная подпись → цепочка сертификата.
Пробная подпись может вызвать запрос PIN.

## API

| Метод | Назначение |
|---|---|
| `new CadesClient(options?)` | `shimUrl`, `loadTimeoutMs` (15000), `extraHints`, `fetch` |
| `probe()` | доступность плагина и версия; не бросает |
| `listCertificates({ includeExpired?, includeWithoutPrivateKey? })` | сертификаты личного хранилища |
| `sign({ thumbprint, data, detached = true, checkCertificate = true, includeSigningTime = true, signal? })` | подпись CAdES-BES → `{ base64, bytes, thumbprint }` |
| `coSign({ ...sign, existingSignature })` | добавить подписанта в существующий контейнер |
| `verify({ data, signature, detached = true })` | проверка → `{ valid, error? }` |
| `diagnose(thumbprint?)` | пошаговый отчёт |
| `describeCertificate`, `parseDistinguishedName` | подпись для списка выбора, разбор DN |
| `describeError`, `KNOWN_ERRORS` | расшифровка кодов КриптоПро (HRESULT) |
| `formatDiagnosticReport` | отчёт в виде текста |
| `bytesToBase64`, `base64ToBytes` | помощники |

### Ошибки

Методы подписи бросают `CadesError` с полями `code`, `message` (с расшифровкой кода КриптоПро),
`hresult?`, `cause`:

`PLUGIN_UNAVAILABLE` · `UNTRUSTED_SITE` · `PLUGIN_ERROR` · `CERTIFICATE_NOT_FOUND` ·
`FETCH_FAILED` · `SIGN_FAILED` · `VERIFY_FAILED` · `INVALID_ARGUMENT`.

Отмена в окне КриптоПро (пользователь закрыл ввод PIN) приходит как `SIGN_FAILED` с текстом плагина.

## Особенности, учтённые в реализации

- **Сайт не в доверенных узлах.** Шим по умолчанию показывает `alert`, блокирующий страницу, —
  библиотека перехватывает его и отдаёт ошибку `UNTRUSTED_SITE`.
- **`window.cadesplugin` — промис.** Объект плагина не возвращается из async-функций, иначе он
  «разворачивается» в `undefined`; внутри всегда берётся напрямую с `window`.
- **SPA и Blazor.** Скрипт шима помечается `data-permanent`, чтобы расширенная навигация не удаляла его.
- **Хранилище всегда закрывается**, в том числе при ошибке подписи (`try/finally` в генераторе).
- **Таймаут 15 с** вместо 4: ключ на смарт-карте отвечает медленно.
- **Расшифровка кодов.** Например `0x8007065B` → истёк срок лицензии КриптоПро CSP.
- **Файл целиком в памяти** (плагин принимает base64): для файлов в сотни мегабайт подпись не подходит.

## Разработка

```bash
npm install
npm test        # vitest, подделка плагина в test/fakePlugin.ts
npm run build   # dist/
```

`examples/index.html` — страница для ручной проверки с реальным плагином (после `npm run build`).

Юнит-тесты работают на поддельном плагине и проверяют логику библиотеки (порядок вызовов CAdESCOM,
закрытие хранилища, обработку ошибок); сама криптография проверяется только на рабочем месте с КриптоПро.

## Лицензия

Код библиотеки — MIT. `vendor/cadesplugin_api.js` — файл ООО «КРИПТО-ПРО», распространяется на
условиях правообладателя; при публикации сверьтесь с лицензией на сайте КриптоПро.
