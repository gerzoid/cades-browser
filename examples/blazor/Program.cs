using BlazorDemo;
using Cades.Browser.Blazor;
using Microsoft.AspNetCore.Components.WebAssembly.Hosting;

var builder = WebAssemblyHostBuilder.CreateDefault(args);
builder.RootComponents.Add<App>("#app");
builder.Services.AddCadesBrowser();

await builder.Build().RunAsync();
