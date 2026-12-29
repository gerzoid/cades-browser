namespace Cades.Browser.Blazor;

/// <summary>
/// Электронная подпись в браузере пользователя (КриптоПро ЭЦП Browser plug-in, CAdES-BES).
/// Ключ не покидает компьютер пользователя: приложение получает только готовую подпись.
/// Все методы, кроме <see cref="ProbeAsync"/>, бросают <see cref="CadesException"/>.
/// </summary>
public interface ICadesSigner : IAsyncDisposable
{
    /// <summary>Есть ли плагин. Не бросает исключений — подходит, чтобы решить, показывать ли кнопку подписи.</summary>
    ValueTask<ProbeResult> ProbeAsync(CancellationToken cancellationToken = default);

    /// <summary>Сертификаты личного хранилища (по умолчанию — действующие и с закрытым ключом).</summary>
    ValueTask<IReadOnlyList<CertificateInfo>> ListCertificatesAsync(
        ListCertificatesOptions? options = null, CancellationToken cancellationToken = default);

    /// <summary>Подписывает переданные байты.</summary>
    ValueTask<SignResult> SignAsync(
        string thumbprint, byte[] data, SignOptions? options = null, CancellationToken cancellationToken = default);

    /// <summary>
    /// Подписывает файл, который браузер забирает сам по ссылке (с cookie текущего сайта) —
    /// содержимое не проходит через .NET.
    /// </summary>
    ValueTask<SignResult> SignFromUrlAsync(
        string thumbprint, string fileUrl, SignOptions? options = null, CancellationToken cancellationToken = default);

    /// <summary>Соподпись: добавляет подписанта в существующий контейнер, прежние подписи остаются.</summary>
    ValueTask<SignResult> CoSignAsync(
        string thumbprint, byte[] data, byte[] existingSignature, CancellationToken cancellationToken = default);

    /// <summary>Соподпись для файла и подписи, которые браузер забирает по ссылкам.</summary>
    ValueTask<SignResult> CoSignFromUrlAsync(
        string thumbprint, string fileUrl, string signatureUrl, CancellationToken cancellationToken = default);

    /// <summary>
    /// Проверка отсоединённой подписи плагином на компьютере пользователя.
    /// Неверная подпись — это <c>Valid = false</c>, а не исключение. Кто подписал — в <see cref="VerifyResult.Signers"/>.
    /// </summary>
    ValueTask<VerifyResult> VerifyAsync(byte[] data, byte[] signature, CancellationToken cancellationToken = default);

    /// <summary>
    /// Полная проверка рабочего места: браузер, расширение, плагин, провайдеры, хранилище, ключи, пробная подпись.
    /// Пробная подпись может вызвать запрос PIN.
    /// </summary>
    ValueTask<DiagnosticReport> DiagnoseAsync(string? thumbprint = null, CancellationToken cancellationToken = default);
}
