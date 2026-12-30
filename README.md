# cades-browser

Электронная подпись файлов в браузере через КриптоПро ЭЦП Browser plug-in.

Библиотека берёт на себя возню с плагином: находит сертификаты, подписывает, добавляет вторую подпись, проверяет и объясняет, почему у пользователя ничего не работает. Закрытый ключ остаётся на его компьютере, страница получает готовую подпись CAdES-BES. Интерфейса внутри нет, кнопки и списки вы рисуете сами.

В репозитории два пакета:

- `cades-browser` для JavaScript и TypeScript, без зависимостей
- `Cades.Browser.Blazor` для Blazor WebAssembly и Server на .NET 10

## Что нужно пользователю

- КриптоПро CSP и КриптоПро ЭЦП Browser plug-in
- расширение КриптоПро в браузере. Для Chrome это «Extension for CAdES Browser Plug-in», в Яндекс.Браузере и Chromium-Gost работает и старое «CryptoPro Extension for CAdES Browser Plug-in»
- страница по https (или localhost)

## Установка

```bash
npm install github:gerzoid/cades-browser
```

Скрипт `cadesplugin_api.js` уже лежит в пакете и подключается сам. Если сборщик переносит файлы, укажите путь: `new CadesClient({ shimUrl: '/lib/cadesplugin_api.js' })`.

## Подписать файл

```ts
import { CadesClient, describeCertificate } from 'cades-browser';

const cades = new CadesClient();

const probe = await cades.probe();
if (!probe.available) throw new Error(probe.error);

const certs = await cades.listCertificates();
console.log(describeCertificate(certs[0])); // Иванов И.И. · ООО Ромашка · до 05.09.2027

const { bytes, base64 } = await cades.sign({
  thumbprint: certs[0].thumbprint,
  data: file, // File, Blob, ArrayBuffer, Uint8Array или { url }
});
```

Сертификаты, которые лежат только на токене, ищутся по запросу, потому что опрос токенов бывает долгим:

```ts
const certs = await cades.listCertificates({ includeContainers: true });
```

## Добавить вторую подпись

```ts
const signed = await cades.coSign({
  thumbprint,
  data: { url: '/api/files/42' },
  existingSignature: { url: '/api/signatures/7' },
});
```

Прежние подписи остаются в файле.

## Проверить подпись

```ts
import { parseSubject } from 'cades-browser';

const { valid, error, signers } = await cades.verify({ data: file, signature: sig });

for (const s of signers) {
  const who = parseSubject(s.subject ?? '');
  console.log(who.fullName, who.organization, who.inn, s.signingTime);
}
```

Если подпись неверна, вернётся `valid: false` и причина в `error`. Подписантов в этом случае можно показать, но верить им нельзя. Время `signingTime` берётся с часов подписанта.

## Реквизиты и срок сертификата

```ts
import { checkExpiry, parseSubject } from 'cades-browser';

const { fullName, title, inn, organizationInn, ogrn, snils } = parseSubject(cert.subject);

const { state, message } = checkExpiry(cert, { warnDays: 30 });
if (state !== 'valid') console.warn(message); // Сертификат истекает через 5 дн. (06.12.2026)
```

## Если у пользователя не подписывается

```ts
import { formatDiagnosticReport } from 'cades-browser';

console.log(formatDiagnosticReport(await cades.diagnose()));
```

Диагностика проходит весь путь от расширения до пробной подписи и показывает, на каком шаге сломалось. Отчёт удобно приложить к обращению в поддержку. КриптоПро может спросить PIN.

![Отчёт диагностики: истекла лицензия](docs/images/error-license.png)

Разбор ошибок и способ проверить свой интерфейс без КриптоПро: [Почему не подписывает](docs/troubleshooting.md).

## Blazor

```csharp
builder.Services.AddCadesBrowser();
```

```razor
@inject ICadesSigner Cades

@code {
    private async Task SignAsync(int id)
    {
        var certs = await Cades.ListCertificatesAsync();
        var signature = await Cades.SignFromUrlAsync(certs[0].Thumbprint, $"/api/files/{id}");
        // signature.Bytes готов к сохранению в .sig
    }
}
```

Готовое приложение лежит в [examples/blazor](examples/blazor/App.razor): выбор сертификата, подпись, скачивание .sig, проверка и диагностика.

```bash
dotnet run --project examples/blazor
```

Откройте http://localhost:5280. Если КриптоПро под рукой нет, добавьте к адресу `?scenario=ok`, и вместо плагина включится имитация.

![Пример на Blazor](docs/images/blazor-sign.png)

Методы и типы описаны в [README пакета](dotnet/src/Cades.Browser.Blazor/README.md).

## Ошибки

Методы подписи бросают `CadesError`. В `message` уже есть понятная расшифровка, например «истёк срок действия лицензии КриптоПро CSP» для кода `0x8007065B`. В `code` одно из значений:

`PLUGIN_UNAVAILABLE`, `UNTRUSTED_SITE`, `PLUGIN_ERROR`, `CERTIFICATE_NOT_FOUND`, `FETCH_FAILED`, `SIGN_FAILED`, `INVALID_ARGUMENT`

Если пользователь закрыл окно с PIN, придёт `SIGN_FAILED`.

## Ограничения

- Файл целиком загружается в память, для сотен мегабайт библиотека не подходит.
- Поддерживается только CAdES-BES. Штампов времени и подписи XML пока нет.
- Для поиска на токенах нужен плагин 2.0.13292 или новее.

## Разработка

```bash
npm install
npm test
npm run build
npx serve .   # страница для проверки с настоящим плагином: /examples/
```

Тесты работают на поддельном плагине. Саму криптографию можно проверить только на компьютере с КриптоПро.

После правок в `src/` запустите `scripts/sync-dotnet-assets.ps1`, он обновит JS внутри Blazor-пакета.

## Лицензия

MIT. Файл `cadesplugin_api.js` принадлежит ООО «КРИПТО-ПРО» и распространяется на условиях правообладателя.
