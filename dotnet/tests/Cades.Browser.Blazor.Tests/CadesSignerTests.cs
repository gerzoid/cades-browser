using System.Text.Json;
using Microsoft.JSInterop;
using Xunit;

namespace Cades.Browser.Blazor.Tests;

public sealed class CadesSignerTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task Probe_returns_result_and_loads_module_once()
    {
        var js = new FakeJs().Returns("probe", new { ok = true, value = new { available = true, version = "2.0.15" } });
        await using var signer = new CadesSigner(js);

        var first = await signer.ProbeAsync();
        await signer.ProbeAsync();

        Assert.True(first.Available);
        Assert.Equal("2.0.15", first.Version);
        Assert.Equal(1, js.ImportCount);
    }

    [Fact]
    public async Task Probe_does_not_throw_on_plugin_error()
    {
        var js = new FakeJs().Returns("probe", new { ok = false, code = "PLUGIN_UNAVAILABLE", message = "Плагин недоступен" });
        await using var signer = new CadesSigner(js);

        var result = await signer.ProbeAsync();

        Assert.False(result.Available);
        Assert.Equal("Плагин недоступен", result.Error);
    }

    [Fact]
    public async Task ListCertificates_maps_fields_and_describes()
    {
        var js = new FakeJs().Returns("listCertificates", new
        {
            ok = true,
            value = new[]
            {
                new
                {
                    thumbprint = "AAAA",
                    subject = "CN=Иванов И.И., O=\"ООО \"\"Ромашка\"\", Москва\"",
                    issuer = "CN=УЦ",
                    validTo = "2027-09-05T10:00:00Z",
                    hasPrivateKey = true,
                },
            },
        });
        await using var signer = new CadesSigner(js);

        var list = await signer.ListCertificatesAsync();

        var cert = Assert.Single(list);
        Assert.Equal("AAAA", cert.Thumbprint);
        Assert.Equal("Иванов И.И.", cert.CommonName);
        Assert.Equal("ООО \"Ромашка\", Москва", cert.Organization);
        Assert.StartsWith("Иванов И.И. · ООО \"Ромашка\", Москва · до ", cert.Describe());
    }

    [Fact]
    public async Task Sign_passes_bytes_and_returns_decoded_signature()
    {
        var js = new FakeJs().Returns("sign", new { ok = true, value = Convert.ToBase64String("SIG"u8.ToArray()) });
        await using var signer = new CadesSigner(js);

        var result = await signer.SignAsync("AAAA", [1, 2, 3], new SignOptions(Detached: false));

        Assert.Equal("SIG"u8.ToArray(), result.Bytes);
        var call = js.Calls.Single(c => c.Function == "sign");
        Assert.Equal("AAAA", call.Args[0]);
        Assert.Equal(new byte[] { 1, 2, 3 }, call.Args[1]);
        Assert.Null(call.Args[2]);
        Assert.False(((SignOptions)call.Args[3]!).Detached);
    }

    [Fact]
    public async Task SignFromUrl_sends_url_without_data()
    {
        var js = new FakeJs().Returns("sign", new { ok = true, value = "U0lH" });
        await using var signer = new CadesSigner(js);

        await signer.SignFromUrlAsync("AAAA", "/api/files/1/inline");

        var call = js.Calls.Single(c => c.Function == "sign");
        Assert.Null(call.Args[1]);
        Assert.Equal("/api/files/1/inline", call.Args[2]);
    }

    [Fact]
    public async Task CoSignFromUrl_sends_both_urls()
    {
        var js = new FakeJs().Returns("coSign", new { ok = true, value = "Q09T" });
        await using var signer = new CadesSigner(js);

        await signer.CoSignFromUrlAsync("AAAA", "/f", "/s");

        var args = js.Calls.Single(c => c.Function == "coSign").Args;
        Assert.Equal(new object?[] { "AAAA", null, "/f", null, "/s" }, args);
    }

    [Fact]
    public async Task Plugin_error_becomes_CadesException_with_code_and_hresult()
    {
        var js = new FakeJs().Returns("sign", new
        {
            ok = false,
            code = "SIGN_FAILED",
            message = "Ошибка (0x8007065B) — истёк срок действия лицензии",
            hresult = 0x8007065B, // JS отдаёт код беззнаковым: 2147944027
        });
        await using var signer = new CadesSigner(js);

        var ex = await Assert.ThrowsAsync<CadesException>(
            async () => await signer.SignAsync("AAAA", [1]));

        Assert.Equal(CadesErrorCode.SignFailed, ex.Code);
        Assert.Equal(unchecked((int)0x8007065B), ex.PluginHResult);
        Assert.Contains("лицензии", ex.Message);
    }

    [Fact]
    public async Task Verify_reports_invalid_without_exception()
    {
        var js = new FakeJs().Returns("verify", new { ok = true, value = new { valid = false, error = "не совпадает" } });
        await using var signer = new CadesSigner(js);

        var result = await signer.VerifyAsync([1], [2]);

        Assert.False(result.Valid);
        Assert.Equal("не совпадает", result.Error);
        Assert.Empty(result.Signers);
    }

    [Fact]
    public async Task Verify_maps_signers()
    {
        var js = new FakeJs().Returns("verify", new
        {
            ok = true,
            value = new
            {
                valid = true,
                signers = new object[]
                {
                    new
                    {
                        thumbprint = "AAAA",
                        subject = "CN=Иванов И.И., ИНН=123456789012",
                        signingTime = "2026-12-01T10:00:00.000Z",
                        signatureValid = true,
                    },
                    new { },
                },
            },
        });
        await using var signer = new CadesSigner(js);

        var result = await signer.VerifyAsync([1], [2]);

        Assert.True(result.Valid);
        Assert.Equal(2, result.Signers.Count);
        Assert.Equal("123456789012", result.Signers[0].SubjectDetails.Inn);
        Assert.Equal(new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero), result.Signers[0].SigningTime);
        Assert.True(result.Signers[0].SignatureValid);
        Assert.Null(result.Signers[0].TimestampTime);
        Assert.Null(result.Signers[1].SignatureValid);
        Assert.Null(result.Signers[1].SubjectDetails.FullName);
    }

    [Fact]
    public async Task ListCertificates_passes_containers_flag_and_maps_source()
    {
        var js = new FakeJs().Returns("listCertificates", new
        {
            ok = true,
            value = new[]
            {
                new { thumbprint = "DDDD", subject = "CN=Токен", issuer = "CN=УЦ", validTo = "2027-09-05T10:00:00Z", hasPrivateKey = true, fromContainer = true },
            },
        });
        await using var signer = new CadesSigner(js);

        var list = await signer.ListCertificatesAsync(new ListCertificatesOptions(IncludeContainers: true));

        Assert.True(Assert.Single(list).FromContainer);
        var options = js.Calls.Single(c => c.Function == "listCertificates").Args[0];
        Assert.Contains("\"includeContainers\":true", JsonSerializer.Serialize(options, Json));
    }

    [Fact]
    public void SubjectDetails_reads_employee_certificate()
    {
        var s = SubjectDetails.Parse(
            "CN=\"ООО \"\"Ромашка\"\"\", SN=Иванов, G=Иван Иванович, T=Директор, O=\"ООО \"\"Ромашка\"\"\", "
            + "E=ivanov@example.test, ИНН=123456789012, ИНН ЮЛ=7712345678, ОГРН=1027700000001, СНИЛС=123-456-789 01");

        Assert.Equal("Иванов Иван Иванович", s.FullName);
        Assert.Equal("ООО \"Ромашка\"", s.Organization);
        Assert.Equal("Директор", s.Title);
        Assert.Equal("ivanov@example.test", s.Email);
        Assert.Equal("123456789012", s.Inn);
        Assert.Equal("7712345678", s.OrganizationInn);
        Assert.Equal("1027700000001", s.Ogrn);
        Assert.Equal("12345678901", s.Snils);
        Assert.Null(s.Ogrnip);
    }

    [Theory]
    [InlineData("INN=123456789012, INNLE=7712345678", "123456789012", "7712345678")]
    [InlineData("OID.1.2.643.3.131.1.1=123456789012", "123456789012", null)]
    [InlineData("CN=ООО Ромашка, O=ООО Ромашка, ИНН=007712345678", null, "7712345678")]
    [InlineData("ИНН=#120C313233", null, null)]
    public void SubjectDetails_reads_inn_variants(string subject, string? inn, string? organizationInn)
    {
        var s = SubjectDetails.Parse(subject);

        Assert.Equal(inn, s.Inn);
        Assert.Equal(organizationInn, s.OrganizationInn);
    }

    [Theory]
    [InlineData("2027-12-01T12:00:00Z", ExpiryState.Valid, 365, null)]
    [InlineData("2026-12-31T12:00:00Z", ExpiryState.Expiring, 30, "через 30 дн.")]
    [InlineData("2026-12-02T11:00:00Z", ExpiryState.Expiring, 0, "менее чем через сутки")]
    [InlineData("2026-11-30T12:00:00Z", ExpiryState.Expired, 0, "истёк")]
    public void CheckExpiry_reports_state(string validTo, ExpiryState state, int daysLeft, string? message)
    {
        var cert = new CertificateInfo("AAAA", "CN=Иванов", "CN=УЦ", DateTimeOffset.Parse(validTo));

        var status = cert.CheckExpiry(now: DateTimeOffset.Parse("2026-12-01T12:00:00Z"));

        Assert.Equal((state, daysLeft), (status.State, status.DaysLeft));
        if (message is null)
        {
            Assert.Null(status.Message);
        }
        else
        {
            Assert.Contains(message, status.Message);
        }
    }

    [Fact]
    public void CheckExpiry_reports_not_yet_valid()
    {
        var now = DateTimeOffset.Parse("2026-12-01T12:00:00Z");
        var cert = new CertificateInfo("AAAA", "CN=Иванов", "CN=УЦ", now.AddYears(1), ValidFrom: now.AddDays(4));

        Assert.Equal(ExpiryState.NotYetValid, cert.CheckExpiry(now: now).State);
    }

    [Fact]
    public async Task Diagnose_builds_report_and_text()
    {
        var js = new FakeJs().Returns("diagnose", new
        {
            ok = true,
            value = new
            {
                steps = new object[]
                {
                    new { name = "Плагин", ok = true, detail = "ответил" },
                    new { name = "Провайдеры", ok = false, detail = "нет" },
                },
            },
        });
        await using var signer = new CadesSigner(js);

        var report = await signer.DiagnoseAsync();

        Assert.False(report.Ok);
        Assert.Contains("[FAIL] Провайдеры: нет", report.ToText());
    }

    [Fact]
    public async Task Interop_failure_is_wrapped()
    {
        var js = new FakeJs { Throw = new JSException("import failed") };
        await using var signer = new CadesSigner(js);

        var ex = await Assert.ThrowsAsync<CadesException>(async () => await signer.ListCertificatesAsync());

        Assert.Equal(CadesErrorCode.PluginError, ex.Code);
    }

    [Fact]
    public void DistinguishedName_handles_escapes_and_case()
    {
        var dn = DistinguishedName.Parse(@"cn=Иванов\, Иван, O=Ромашка; SN=Иванов");

        Assert.Equal("Иванов, Иван", dn.Get("CN"));
        Assert.Equal("Ромашка", dn.Get("o"));
        Assert.Null(dn.Get("T"));
    }

    // ---- подделка IJSRuntime ----

    private sealed record Call(string Function, object?[] Args);

    private sealed class FakeJs : IJSRuntime
    {
        private readonly Dictionary<string, string> _responses = [];

        public List<Call> Calls { get; } = [];

        public int ImportCount { get; private set; }

        public Exception? Throw { get; init; }

        public FakeJs Returns(string function, object envelope)
        {
            _responses[function] = JsonSerializer.Serialize(envelope, Json);
            return this;
        }

        public ValueTask<TValue> InvokeAsync<TValue>(string identifier, object?[]? args) =>
            InvokeAsync<TValue>(identifier, CancellationToken.None, args);

        public ValueTask<TValue> InvokeAsync<TValue>(string identifier, CancellationToken cancellationToken, object?[]? args)
        {
            if (identifier == "import")
            {
                ImportCount++;

                if (Throw is not null)
                {
                    throw Throw;
                }

                return ValueTask.FromResult((TValue)(object)new FakeModule(this));
            }

            throw new InvalidOperationException(identifier);
        }

        private sealed class FakeModule(FakeJs owner) : IJSObjectReference
        {
            public ValueTask<TValue> InvokeAsync<TValue>(string identifier, object?[]? args) =>
                InvokeAsync<TValue>(identifier, CancellationToken.None, args);

            public ValueTask<TValue> InvokeAsync<TValue>(string identifier, CancellationToken cancellationToken, object?[]? args)
            {
                owner.Calls.Add(new Call(identifier, args ?? []));

                var json = owner._responses[identifier];
                return ValueTask.FromResult(JsonSerializer.Deserialize<TValue>(json, Json)!);
            }

            public ValueTask DisposeAsync() => ValueTask.CompletedTask;
        }
    }
}
