# Cades.Browser.Blazor

Электронная подпись CAdES-BES в Blazor через КриптоПро ЭЦП Browser plug-in. Обёртка над [cades-browser](https://github.com/gerzoid/cades-browser), работает в WebAssembly и Server. Все нужные скрипты лежат внутри пакета.

Закрытый ключ остаётся на компьютере пользователя, приложение получает готовую подпись.

## Подключение

Соберите пакет командой `dotnet pack -c Release` или добавьте ссылку на проект, затем зарегистрируйте сервис:

```csharp
builder.Services.AddCadesBrowser();
```

## Подпись

```razor
@inject ICadesSigner Cades

@code {
    private async Task SignAsync(int id)
    {
        var probe = await Cades.ProbeAsync();
        if (!probe.Available) { /* показать probe.Error */ return; }

        var certs = await Cades.ListCertificatesAsync();   // certs[0].Describe() для списка
        var signature = await Cades.SignFromUrlAsync(certs[0].Thumbprint, $"/api/files/{id}");

        await Save(signature.Bytes);
    }
}
```

`SignFromUrlAsync` удобен для больших файлов: браузер скачивает файл сам, через .NET он не проходит.

Готовое приложение: [examples/blazor](https://github.com/gerzoid/cades-browser/tree/main/examples/blazor). Если не подписывает, загляните в [разбор ошибок](https://github.com/gerzoid/cades-browser/blob/main/docs/troubleshooting.md).

## Проверка

```csharp
var result = await Cades.VerifyAsync(data, signature);

foreach (var s in result.Signers)
{
    Console.WriteLine($"{s.SubjectDetails.FullName}, ИНН {s.SubjectDetails.Inn}, {s.SigningTime}");
}
```

## Методы

| Метод | Что делает |
|---|---|
| `ProbeAsync` | проверяет, доступен ли плагин, исключений не бросает |
| `ListCertificatesAsync` | список сертификатов, с `IncludeContainers: true` ищет и на токенах |
| `SignAsync`, `SignFromUrlAsync` | подпись |
| `CoSignAsync`, `CoSignFromUrlAsync` | добавляет подпись к существующей |
| `VerifyAsync` | проверка, в `Signers` список подписантов |
| `DiagnoseAsync` | проверка рабочего места, `report.ToText()` для поддержки |
| `cert.SubjectDetails` | ФИО, должность, ИНН, ОГРН, СНИЛС |
| `cert.CheckExpiry(warnDays)` | предупреждение об окончании срока |

Ошибки приходят как `CadesException`: код в `Code`, код КриптоПро в `PluginHResult`, понятный текст в `Message`.
