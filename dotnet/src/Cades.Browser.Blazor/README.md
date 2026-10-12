# Cades.Browser.Blazor

Электронная подпись CAdES-BES в Blazor через **КриптоПро ЭЦП Browser plug-in**.
Типизированная обёртка над JS-библиотекой [cades-browser](../../../README.md): JS-файлы и шим
КриптоПро поставляются внутри пакета как static web assets, копировать ничего не нужно.

Ключ пользователя не покидает его компьютер: приложение получает только готовую подпись.

## Подключение

```csharp
// Program.cs (Blazor WebAssembly или Blazor Server)
builder.Services.AddCadesBrowser();
```

```razor
@inject ICadesSigner Cades

@code {
    private async Task SignAsync()
    {
        var probe = await Cades.ProbeAsync();                 // не бросает
        if (!probe.Available) { /* probe.Error */ return; }

        var certs = await Cades.ListCertificatesAsync();      // certs[0].Describe() для списка
        var signature = await Cades.SignFromUrlAsync(certs[0].Thumbprint, $"/api/files/{id}/inline");

        await Upload(signature.Bytes);                        // .sig, отсоединённая CAdES-BES
    }
}
```

## API

| Метод | Назначение |
|---|---|
| `ProbeAsync()` | доступность плагина и версия, не бросает исключений |
| `ListCertificatesAsync(options?)` | сертификаты личного хранилища |
| `SignAsync(thumbprint, byte[], options?)` / `SignFromUrlAsync(thumbprint, url, options?)` | подпись; по ссылке файл забирает браузер, через .NET он не проходит |
| `CoSignAsync(...)` / `CoSignFromUrlAsync(...)` | соподпись: добавляет подписанта в существующий контейнер |
| `VerifyAsync(data, signature)` | проверка подписи плагином: `Valid` / `Error` |
| `DiagnoseAsync(thumbprint?)` | отчёт по шагам, `report.ToText()` — для обращения в поддержку |

Ошибки — `CadesException` с `Code` (`CadesErrorCode`), `PluginHResult` и расшифрованным сообщением
(например, `0x8007065B` → «истёк срок действия лицензии КриптоПро CSP»).

Требования на рабочем месте: КриптоПро CSP, КриптоПро ЭЦП Browser plug-in, расширение браузера
«CryptoPro Extension for CAdES Browser Plug-in», страница по https (или localhost).

## Сборка пакета

`scripts/sync-dotnet-assets.ps1` в корне репозитория пересобирает JS и обновляет `wwwroot/`,
затем `dotnet pack -c Release`.
