namespace Cades.Browser.Blazor;

/// <summary>Результат проверки доступности плагина.</summary>
/// <param name="Available">Плагин отвечает.</param>
/// <param name="Version">Версия плагина, если сборка её отдаёт.</param>
/// <param name="Error">Причина недоступности для показа пользователю.</param>
public sealed record ProbeResult(bool Available, string? Version = null, string? Error = null);

/// <summary>Сертификат из личного хранилища пользователя.</summary>
public sealed record CertificateInfo(
    string Thumbprint,
    string Subject,
    string Issuer,
    DateTimeOffset ValidTo,
    DateTimeOffset? ValidFrom = null,
    string? SerialNumber = null,
    bool HasPrivateKey = true)
{
    /// <summary>CN субъекта («Иванов И.И.»); null, если атрибута нет.</summary>
    public string? CommonName => DistinguishedName.Parse(Subject).Get("CN");

    /// <summary>O субъекта («ООО Ромашка»); null, если атрибута нет.</summary>
    public string? Organization => DistinguishedName.Parse(Subject).Get("O");

    /// <summary>«Иванов И.И. · ООО Ромашка · до 05.09.2027» — подпись для списка выбора.</summary>
    public string Describe()
    {
        var dn = DistinguishedName.Parse(Subject);
        var organization = dn.Get("O");

        return (dn.Get("CN") ?? Subject)
            + (string.IsNullOrEmpty(organization) ? string.Empty : $" · {organization}")
            + $" · до {ValidTo.LocalDateTime:dd.MM.yyyy}";
    }
}

/// <summary>Параметры получения списка сертификатов.</summary>
public sealed record ListCertificatesOptions(bool IncludeExpired = false, bool IncludeWithoutPrivateKey = false);

/// <summary>Параметры подписи.</summary>
/// <param name="Detached">Отсоединённая подпись (по умолчанию да).</param>
/// <param name="CheckCertificate">Проверять цепочку и отзыв сертификата при подписании.</param>
/// <param name="IncludeSigningTime">Добавлять атрибут «время подписания».</param>
public sealed record SignOptions(bool Detached = true, bool CheckCertificate = true, bool IncludeSigningTime = true);

/// <summary>Готовая подпись (CMS-контейнер).</summary>
public sealed record SignResult(string Base64)
{
    /// <summary>Контейнер в виде байтов — то, что записывается в .sig.</summary>
    public byte[] Bytes => Convert.FromBase64String(Base64);
}

/// <summary>Результат проверки подписи плагином.</summary>
public sealed record VerifyResult(bool Valid, string? Error = null);

/// <summary>Один шаг диагностики рабочего места.</summary>
public sealed record DiagnosticStep(string Name, bool Ok, string Detail);

/// <summary>Отчёт диагностики рабочего места.</summary>
public sealed record DiagnosticReport(IReadOnlyList<DiagnosticStep> Steps)
{
    /// <summary>Все шаги пройдены.</summary>
    public bool Ok => Steps.All(s => s.Ok);

    /// <summary>Текстовый вид — удобно копировать в обращение в поддержку.</summary>
    public string ToText()
    {
        var lines = Steps.Select(s => $"{(s.Ok ? "[ OK ]" : "[FAIL]")} {s.Name}: {s.Detail}").ToList();
        lines.Add(string.Empty);
        lines.Add(Ok ? "Итог: рабочее место готово к подписи." : "Итог: есть проблемы — см. шаги с [FAIL].");

        return string.Join(Environment.NewLine, lines);
    }
}
