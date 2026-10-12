using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Cades.Browser.Blazor;

public static class ServiceCollectionExtensions
{
    /// <summary>
    /// Регистрирует <see cref="ICadesSigner"/>. Время жизни — Scoped: в Blazor WebAssembly это один экземпляр
    /// на приложение, в Blazor Server — по одному на цепь (плагин живёт в браузере каждого пользователя).
    /// </summary>
    public static IServiceCollection AddCadesBrowser(this IServiceCollection services)
    {
        services.TryAddScoped<ICadesSigner, CadesSigner>();

        return services;
    }
}
