using Microsoft.JSInterop;

namespace Cades.Browser.Blazor;

/// <summary>Реализация <see cref="ICadesSigner"/> поверх JS-библиотеки cades-browser через <see cref="IJSRuntime"/>.</summary>
public sealed class CadesSigner : ICadesSigner
{
    private const string ModulePath = "./_content/Cades.Browser.Blazor/interop.js";

    private readonly IJSRuntime _js;
    private readonly SemaphoreSlim _moduleLock = new(1, 1);
    private IJSObjectReference? _module;

    public CadesSigner(IJSRuntime js) => _js = js;

    public async ValueTask<ProbeResult> ProbeAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            return await CallAsync<ProbeResult>("probe", cancellationToken);
        }
        catch (CadesException ex)
        {
            return new ProbeResult(false, Error: ex.Message);
        }
        catch (JSException ex)
        {
            return new ProbeResult(false, Error: ex.Message);
        }
    }

    public async ValueTask<IReadOnlyList<CertificateInfo>> ListCertificatesAsync(
        ListCertificatesOptions? options = null, CancellationToken cancellationToken = default)
    {
        options ??= new ListCertificatesOptions();
        var list = await CallAsync<List<CertificateInfo>>("listCertificates", cancellationToken, options);

        return list;
    }

    public async ValueTask<SignResult> SignAsync(
        string thumbprint, byte[] data, SignOptions? options = null, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrEmpty(thumbprint);
        ArgumentNullException.ThrowIfNull(data);

        var base64 = await CallAsync<string>("sign", cancellationToken, thumbprint, data, null, options ?? new SignOptions());

        return new SignResult(base64);
    }

    public async ValueTask<SignResult> SignFromUrlAsync(
        string thumbprint, string fileUrl, SignOptions? options = null, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrEmpty(thumbprint);
        ArgumentException.ThrowIfNullOrEmpty(fileUrl);

        var base64 = await CallAsync<string>("sign", cancellationToken, thumbprint, null, fileUrl, options ?? new SignOptions());

        return new SignResult(base64);
    }

    public async ValueTask<SignResult> CoSignAsync(
        string thumbprint, byte[] data, byte[] existingSignature, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrEmpty(thumbprint);
        ArgumentNullException.ThrowIfNull(data);
        ArgumentNullException.ThrowIfNull(existingSignature);

        var base64 = await CallAsync<string>(
            "coSign", cancellationToken, thumbprint, data, null, existingSignature, null);

        return new SignResult(base64);
    }

    public async ValueTask<SignResult> CoSignFromUrlAsync(
        string thumbprint, string fileUrl, string signatureUrl, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrEmpty(thumbprint);
        ArgumentException.ThrowIfNullOrEmpty(fileUrl);
        ArgumentException.ThrowIfNullOrEmpty(signatureUrl);

        var base64 = await CallAsync<string>(
            "coSign", cancellationToken, thumbprint, null, fileUrl, null, signatureUrl);

        return new SignResult(base64);
    }

    public ValueTask<VerifyResult> VerifyAsync(byte[] data, byte[] signature, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(data);
        ArgumentNullException.ThrowIfNull(signature);

        return CallAsync<VerifyResult>("verify", cancellationToken, data, signature);
    }

    public ValueTask<DiagnosticReport> DiagnoseAsync(string? thumbprint = null, CancellationToken cancellationToken = default) =>
        CallAsync<DiagnosticReport>("diagnose", cancellationToken, thumbprint);

    public async ValueTask DisposeAsync()
    {
        if (_module is { } module)
        {
            _module = null;

            try
            {
                await module.DisposeAsync();
            }
            catch (JSDisconnectedException)
            {
                // цепь Blazor уже закрыта
            }
        }

        _moduleLock.Dispose();
    }

    private async ValueTask<T> CallAsync<T>(string function, CancellationToken cancellationToken, params object?[] args)
    {
        Envelope<T> envelope;
        try
        {
            var module = await GetModuleAsync(cancellationToken);
            envelope = await module.InvokeAsync<Envelope<T>>(function, cancellationToken, args);
        }
        catch (JSException ex)
        {
            // Сюда попадает только сбой самого интероп-слоя: ошибки плагина приходят в конверте.
            throw new CadesException(CadesErrorCode.PluginError, ex.Message, inner: ex);
        }

        if (!envelope.Ok)
        {
            throw new CadesException(
                CadesException.ParseCode(envelope.Code),
                envelope.Message ?? "Неизвестная ошибка плагина.",
                unchecked((int?)envelope.HResult));
        }

        return envelope.Value!;
    }

    private async ValueTask<IJSObjectReference> GetModuleAsync(CancellationToken cancellationToken)
    {
        if (_module is { } ready)
        {
            return ready;
        }

        await _moduleLock.WaitAsync(cancellationToken);
        try
        {
            return _module ??= await _js.InvokeAsync<IJSObjectReference>("import", cancellationToken, ModulePath);
        }
        finally
        {
            _moduleLock.Release();
        }
    }

    // JS отдаёт HRESULT беззнаковым: 0x8007065B — это 2147944027, в int такое число не помещается.
    private sealed record Envelope<T>(bool Ok, T? Value, string? Code, string? Message, long? HResult);
}
