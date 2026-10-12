using System.Text;

namespace Cades.Browser.Blazor;

/// <summary>
/// Разобранный DN сертификата («CN=Иванов И.И., O="ООО ""Ромашка""", SN=Иванов»).
/// Учитывает кавычки и экранирование, поэтому запятая внутри значения не ломает разбор.
/// </summary>
public sealed class DistinguishedName
{
    private DistinguishedName(IReadOnlyList<KeyValuePair<string, string>> attributes) => Attributes = attributes;

    /// <summary>Атрибуты в порядке следования; повторяющиеся ключи сохраняются.</summary>
    public IReadOnlyList<KeyValuePair<string, string>> Attributes { get; }

    /// <summary>Первое значение по ключу без учёта регистра.</summary>
    public string? Get(string key) =>
        Attributes.FirstOrDefault(a => string.Equals(a.Key, key, StringComparison.OrdinalIgnoreCase)).Value;

    public static DistinguishedName Parse(string? dn)
    {
        var attributes = new List<KeyValuePair<string, string>>();
        if (string.IsNullOrWhiteSpace(dn))
        {
            return new DistinguishedName(attributes);
        }

        var current = new StringBuilder();
        var inQuotes = false;

        for (var i = 0; i < dn.Length; i++)
        {
            var ch = dn[i];

            if (ch == '\\' && i + 1 < dn.Length)
            {
                current.Append(ch).Append(dn[++i]);
            }
            else if (ch == '"')
            {
                inQuotes = !inQuotes;
                current.Append(ch);
            }
            else if ((ch == ',' || ch == ';') && !inQuotes)
            {
                Flush(current, attributes);
            }
            else
            {
                current.Append(ch);
            }
        }

        Flush(current, attributes);

        return new DistinguishedName(attributes);
    }

    private static void Flush(StringBuilder current, List<KeyValuePair<string, string>> attributes)
    {
        var part = current.ToString().Trim();
        current.Clear();

        var eq = part.IndexOf('=');
        if (eq <= 0)
        {
            return;
        }

        var value = part[(eq + 1)..].Trim();
        if (value.Length >= 2 && value[0] == '"' && value[^1] == '"')
        {
            value = value[1..^1].Replace("\"\"", "\"");
        }

        // Экранированный символ: «\,» → «,».
        var unescaped = new StringBuilder(value.Length);
        for (var i = 0; i < value.Length; i++)
        {
            if (value[i] == '\\' && i + 1 < value.Length)
            {
                i++;
            }

            unescaped.Append(value[i]);
        }

        attributes.Add(new KeyValuePair<string, string>(part[..eq].Trim(), unescaped.ToString()));
    }
}
