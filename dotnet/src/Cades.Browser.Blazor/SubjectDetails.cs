namespace Cades.Browser.Blazor;

/// <summary>
/// Реквизиты владельца сертификата. Чего нет в сертификате, то null.
/// Номера — только цифры; значение неподходящей длины отбрасывается.
/// </summary>
public sealed record SubjectDetails
{
    // Один и тот же реквизит плагин называет по-разному: по-русски, латиницей или голым OID —
    // зависит от версии CSP и от того, зарегистрирован ли OID в системе.
    private static readonly string[] PersonInnNames = ["ИНН", "INN", "1.2.643.3.131.1.1"];
    private static readonly string[] OrganizationInnNames = ["ИНН ЮЛ", "INNLE", "ИНН организации", "1.2.643.100.4"];
    private static readonly string[] OgrnNames = ["ОГРН", "OGRN", "1.2.643.100.1"];
    private static readonly string[] OgrnipNames = ["ОГРНИП", "OGRNIP", "1.2.643.100.5"];
    private static readonly string[] SnilsNames = ["СНИЛС", "SNILS", "1.2.643.100.3"];

    public string? CommonName { get; init; }

    public string? Surname { get; init; }

    /// <summary>Имя и отчество.</summary>
    public string? GivenName { get; init; }

    /// <summary>Фамилия, имя и отчество.</summary>
    public string? FullName { get; init; }

    public string? Organization { get; init; }

    /// <summary>Должность.</summary>
    public string? Title { get; init; }

    public string? Email { get; init; }

    /// <summary>ИНН физического лица, 12 цифр.</summary>
    public string? Inn { get; init; }

    /// <summary>ИНН организации, 10 цифр.</summary>
    public string? OrganizationInn { get; init; }

    public string? Ogrn { get; init; }

    public string? Ogrnip { get; init; }

    /// <summary>СНИЛС, 11 цифр без разделителей.</summary>
    public string? Snils { get; init; }

    /// <summary>Разбирает DN сертификата.</summary>
    public static SubjectDetails Parse(string? subject)
    {
        var attributes = DistinguishedName.Parse(subject).Attributes;

        var commonName = Text("CN");
        var surname = Text("SN");
        var givenName = Text("G", "GN");
        var organization = Text("O");

        // До появления отдельного поля «ИНН ЮЛ» ИНН организации писали в общее поле ИНН,
        // дополняя его двумя нулями до 12 знаков: 007712345678.
        var inns = All(PersonInnNames).Select(OnlyDigits).ToList();
        var legacyOrganizationInn = inns
            .Select(v => v.Length == 12 && v.StartsWith("00", StringComparison.Ordinal) ? v[2..] : v)
            .FirstOrDefault(v => v.Length == 10);

        return new SubjectDetails
        {
            CommonName = commonName,
            Surname = surname,
            GivenName = givenName,
            // В сертификате организации CN — её название, поэтому ФИО берётся из SN и G.
            FullName = surname is not null && givenName is not null
                ? $"{surname} {givenName}"
                : commonName != organization ? commonName : null,
            Organization = organization,
            Title = Text("T", "TITLE"),
            Email = Text("E", "EMAIL", "EMAILADDRESS"),
            Inn = inns.FirstOrDefault(v => v.Length == 12 && !v.StartsWith("00", StringComparison.Ordinal)),
            OrganizationInn = Number(OrganizationInnNames, 10) ?? legacyOrganizationInn,
            Ogrn = Number(OgrnNames, 13),
            Ogrnip = Number(OgrnipNames, 15),
            Snils = Number(SnilsNames, 11),
        };

        IEnumerable<string> All(string[] names) => attributes
            .Where(a => a.Value.Length > 0 && names.Contains(WithoutOidPrefix(a.Key), StringComparer.OrdinalIgnoreCase))
            .Select(a => a.Value);

        string? Text(params string[] names) => All(names).FirstOrDefault();

        string? Number(string[] names, int length) => All(names).Select(OnlyDigits).FirstOrDefault(v => v.Length == length);
    }

    private static string WithoutOidPrefix(string key) =>
        key.StartsWith("OID.", StringComparison.OrdinalIgnoreCase) ? key[4..] : key;

    // «123-456-789 01» → «12345678901»; если есть что-то кроме цифр и разделителей — пустая строка.
    private static string OnlyDigits(string value)
    {
        var compact = string.Concat(value.Where(c => c != '-' && !char.IsWhiteSpace(c)));

        return compact.All(char.IsAsciiDigit) ? compact : string.Empty;
    }
}
