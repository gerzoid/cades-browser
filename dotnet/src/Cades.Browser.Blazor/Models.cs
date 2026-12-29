namespace Cades.Browser.Blazor;

/// <summary>Результат проверки доступности плагина.</summary>
/// <param name="Available">Плагин отвечает.</param>
/// <param name="Version">Версия плагина, если сборка её отдаёт.</param>
/// <param name="Error">Причина недоступности для показа пользователю.</param>
public sealed record ProbeResult(bool Available, string? Version = null, string? Error = null);

/// <summary>Сертификат пользователя.</summary>
/// <param name="Thumbprint">SHA-1 отпечаток, как его отдаёт плагин.</param>
/// <param name="Subject">Владелец (DN); разобранные реквизиты — в <see cref="SubjectDetails"/>.</param>
/// <param name="Issuer">Издатель (DN).</param>
/// <param name="ValidTo">Конец срока действия.</param>
/// <param name="ValidFrom">Начало срока действия, если плагин его отдал.</param>
/// <param name="SerialNumber">Серийный номер, если плагин его отдал.</param>
/// <param name="HasPrivateKey">Есть закрытый ключ — сертификатом можно подписывать.</param>
/// <param name="FromContainer">Найден в контейнере ключа (токен, реестр), в личное хранилище не установлен.</param>
public sealed record CertificateInfo(
    string Thumbprint,
    string Subject,
    string Issuer,
    DateTimeOffset ValidTo,
    DateTimeOffset? ValidFrom = null,
    string? SerialNumber = null,
    bool HasPrivateKey = true,
    bool FromContainer = false)
{
    /// <summary>CN субъекта («Иванов И.И.»); null, если атрибута нет.</summary>
    public string? CommonName => DistinguishedName.Parse(Subject).Get("CN");

    /// <summary>O субъекта («ООО Ромашка»); null, если атрибута нет.</summary>
    public string? Organization => DistinguishedName.Parse(Subject).Get("O");

    /// <summary>Реквизиты владельца: ФИО, должность, ИНН, ОГРН, СНИЛС.</summary>
    public SubjectDetails SubjectDetails => SubjectDetails.Parse(Subject);

    /// <summary>Срок действия: действует, скоро истекает, истёк или ещё не начался.</summary>
    /// <param name="warnDays">За сколько дней до окончания предупреждать.</param>
    /// <param name="now">Момент, на который проверяется срок; по умолчанию — сейчас.</param>
    public ExpiryStatus CheckExpiry(int warnDays = 30, DateTimeOffset? now = null)
    {
        var moment = now ?? DateTimeOffset.UtcNow;
        var left = ValidTo - moment;
        var daysLeft = Math.Max(0, (int)Math.Floor(left.TotalDays));

        if (left < TimeSpan.Zero)
        {
            return new ExpiryStatus(ExpiryState.Expired, daysLeft,
                $"Срок действия сертификата истёк {ValidTo.LocalDateTime:dd.MM.yyyy}");
        }

        if (ValidFrom > moment)
        {
            return new ExpiryStatus(ExpiryState.NotYetValid, daysLeft,
                $"Сертификат начнёт действовать {ValidFrom.Value.LocalDateTime:dd.MM.yyyy}");
        }

        if (left <= TimeSpan.FromDays(warnDays))
        {
            var when = daysLeft == 0 ? "менее чем через сутки" : $"через {daysLeft} дн.";

            return new ExpiryStatus(ExpiryState.Expiring, daysLeft,
                $"Сертификат истекает {when} ({ValidTo.LocalDateTime:dd.MM.yyyy})");
        }

        return new ExpiryStatus(ExpiryState.Valid, daysLeft);
    }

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

public enum ExpiryState
{
    Valid,
    Expiring,
    Expired,
    NotYetValid,
}

/// <summary>Состояние срока действия сертификата.</summary>
/// <param name="State">Действует, скоро истекает, истёк или ещё не начался.</param>
/// <param name="DaysLeft">Полных дней до окончания срока; 0, если он истёк.</param>
/// <param name="Message">Текст для пользователя; null, если сертификат действует и скоро не истекает.</param>
public sealed record ExpiryStatus(ExpiryState State, int DaysLeft, string? Message = null);

/// <summary>Параметры получения списка сертификатов.</summary>
/// <param name="IncludeExpired">Включать сертификаты с истёкшим сроком.</param>
/// <param name="IncludeWithoutPrivateKey">Включать сертификаты без закрытого ключа.</param>
/// <param name="IncludeContainers">
/// Искать ещё и в контейнерах ключей: сертификаты с токенов, не установленные в личное хранилище.
/// Нужен плагин 2.0.13292 или новее; старый вернёт только личное хранилище. Опрос токенов занимает время.
/// </param>
public sealed record ListCertificatesOptions(
    bool IncludeExpired = false, bool IncludeWithoutPrivateKey = false, bool IncludeContainers = false);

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
public sealed record VerifyResult(bool Valid, string? Error = null)
{
    /// <summary>
    /// Кто подписал, в порядке следования в контейнере. Пусто, если плагин не смог прочитать подписантов.
    /// При <c>Valid = false</c> это лишь то, что записано в файле подписи, — доверять этому нельзя.
    /// </summary>
    public IReadOnlyList<SignerInfo> Signers { get; init; } = [];
}

/// <summary>Подписант. Любого поля может не быть: плагин отдаёт только то, что есть в подписи.</summary>
/// <param name="Thumbprint">Отпечаток сертификата подписанта.</param>
/// <param name="Subject">Владелец сертификата; разобранные реквизиты — в <see cref="SubjectDetails"/>.</param>
/// <param name="Issuer">Издатель сертификата.</param>
/// <param name="SerialNumber">Серийный номер сертификата.</param>
/// <param name="ValidFrom">Начало срока действия сертификата.</param>
/// <param name="ValidTo">Конец срока действия сертификата.</param>
/// <param name="SigningTime">Время подписания по часам подписанта. Доверенным не является.</param>
/// <param name="TimestampTime">Время из штампа TSA. Есть только у подписей CAdES-T и выше.</param>
/// <param name="SignatureValid">Статус этой подписи по данным плагина; null, если сборка его не отдаёт.</param>
public sealed record SignerInfo(
    string? Thumbprint = null,
    string? Subject = null,
    string? Issuer = null,
    string? SerialNumber = null,
    DateTimeOffset? ValidFrom = null,
    DateTimeOffset? ValidTo = null,
    DateTimeOffset? SigningTime = null,
    DateTimeOffset? TimestampTime = null,
    bool? SignatureValid = null)
{
    /// <summary>Реквизиты подписанта: ФИО, организация, должность, ИНН, ОГРН, СНИЛС.</summary>
    public SubjectDetails SubjectDetails => SubjectDetails.Parse(Subject);
}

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
