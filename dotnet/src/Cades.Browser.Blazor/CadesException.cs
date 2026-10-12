namespace Cades.Browser.Blazor;

/// <summary>Код ошибки библиотеки (совпадает с <c>CadesErrorCode</c> в JS).</summary>
public enum CadesErrorCode
{
    Unknown = 0,
    PluginUnavailable,
    UntrustedSite,
    PluginError,
    CertificateNotFound,
    FetchFailed,
    SignFailed,
    VerifyFailed,
    InvalidArgument,
}

/// <summary>
/// Ошибка работы с плагином. <see cref="Exception.Message"/> уже содержит расшифровку кода КриптоПро.
/// Отмена в окне КриптоПро (пользователь закрыл ввод PIN) приходит как <see cref="CadesErrorCode.SignFailed"/>.
/// </summary>
public sealed class CadesException : Exception
{
    public CadesException(CadesErrorCode code, string message, int? hresult = null, Exception? inner = null)
        : base(message, inner)
    {
        Code = code;
        HResult = hresult ?? base.HResult;
        PluginHResult = hresult;
    }

    public CadesErrorCode Code { get; }

    /// <summary>Числовой код ошибки плагина (например, 0x8007065B), если он был в тексте.</summary>
    public int? PluginHResult { get; }

    internal static CadesErrorCode ParseCode(string? code) => code switch
    {
        "PLUGIN_UNAVAILABLE" => CadesErrorCode.PluginUnavailable,
        "UNTRUSTED_SITE" => CadesErrorCode.UntrustedSite,
        "PLUGIN_ERROR" => CadesErrorCode.PluginError,
        "CERTIFICATE_NOT_FOUND" => CadesErrorCode.CertificateNotFound,
        "FETCH_FAILED" => CadesErrorCode.FetchFailed,
        "SIGN_FAILED" => CadesErrorCode.SignFailed,
        "VERIFY_FAILED" => CadesErrorCode.VerifyFailed,
        "INVALID_ARGUMENT" => CadesErrorCode.InvalidArgument,
        _ => CadesErrorCode.Unknown,
    };
}
