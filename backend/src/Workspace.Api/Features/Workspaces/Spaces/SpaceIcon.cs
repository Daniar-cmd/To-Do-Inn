using System.Globalization;
using System.Xml;
using System.Xml.Linq;
using System.Text.RegularExpressions;

namespace Workspace.Api.Features.Workspaces.Spaces;

internal static partial class SpaceIcon
{
    internal const int MaxBytes = 4096;
    private static readonly XNamespace Svg = "http://www.w3.org/2000/svg";
    private static readonly HashSet<string> Elements = ["svg", "g", "path", "circle", "ellipse", "rect", "line", "polygon", "polyline"];
    private static readonly HashSet<string> Geometry = [
        "viewBox", "width", "height", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "d", "points",
        "opacity", "fill-opacity", "stroke-opacity", "stroke-width", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset"
    ];

    internal static string? Read(string encoded)
    {
        if (encoded.Length > ((MaxBytes + 2) / 3) * 4) return null;
        try
        {
            var bytes = Convert.FromBase64String(encoded);
            if (bytes.Length is 0 or > MaxBytes) return null;
            using var stream = new MemoryStream(bytes);
            using var reader = XmlReader.Create(stream, new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersInDocument = MaxBytes,
                IgnoreComments = true,
                IgnoreWhitespace = true
            });
            var document = XDocument.Load(reader);
            var root = document.Root;
            if (root?.Name != Svg + "svg" || document.Nodes().Any(node => node != root)
                || root.Attribute("viewBox") is not { Value: var viewBox }
                || !HasViewport(viewBox)) return null;

            var nodes = root.DescendantsAndSelf().ToArray();
            if (nodes.Length > 96 || !nodes.Any(node => node.Name.LocalName is not ("svg" or "g"))) return null;
            foreach (var node in nodes)
            {
                if (node.Name.Namespace != Svg || !Elements.Contains(node.Name.LocalName)
                    || node != root && node.Name.LocalName == "svg"
                    || node.Nodes().Any(child => child is not XElement)) return null;
                if (node.Attributes().Any(attribute => !IsAllowed(node, root, attribute))) return null;
            }

            return Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(root.ToString(SaveOptions.DisableFormatting)));
        }
        catch (Exception exception) when (exception is FormatException or XmlException)
        {
            return null;
        }
    }

    private static bool HasViewport(string value)
    {
        if (!ViewBox().IsMatch(value)) return false;
        var numbers = Regex.Split(value.Trim(), @"[\s,]+");
        return numbers.Length == 4 && numbers.All(number => double.TryParse(number, NumberStyles.Float,
            CultureInfo.InvariantCulture, out var result) && double.IsFinite(result))
            && double.Parse(numbers[2], CultureInfo.InvariantCulture) > 0
            && double.Parse(numbers[3], CultureInfo.InvariantCulture) > 0;
    }

    private static bool IsAllowed(XElement node, XElement root, XAttribute attribute)
    {
        if (attribute.IsNamespaceDeclaration)
            return node == root && attribute.Name.LocalName == "xmlns" && attribute.Value == Svg.NamespaceName;
        if (attribute.Name.Namespace != XNamespace.None) return false;

        var value = attribute.Value;
        var name = attribute.Name.LocalName;
        if (Geometry.Contains(name)) return GeometryValue().IsMatch(value);
        return name switch
        {
            "fill" or "stroke" => value is "none" or "currentColor" or "transparent" || Color().IsMatch(value),
            "fill-rule" or "clip-rule" => value is "evenodd" or "nonzero",
            "stroke-linecap" => value is "butt" or "round" or "square",
            "stroke-linejoin" => value is "round" or "bevel" or "miter",
            "transform" => Transform().IsMatch(value),
            _ => false,
        };
    }

    [GeneratedRegex(@"\A[\d.,+\-\s%aAcCeEhHlLmMqQsStTvVzZ]+\z", RegexOptions.CultureInvariant | RegexOptions.NonBacktracking)]
    private static partial Regex GeometryValue();

    [GeneratedRegex(@"\A\s*[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)[\s,]+[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)[\s,]+(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)[\s,]+(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)\s*\z", RegexOptions.CultureInvariant | RegexOptions.NonBacktracking)]
    private static partial Regex ViewBox();

    [GeneratedRegex(@"\A(?:#[a-fA-F0-9]{3,8}|[a-zA-Z]{3,24})\z", RegexOptions.CultureInvariant | RegexOptions.NonBacktracking)]
    private static partial Regex Color();

    [GeneratedRegex(@"\A(?:\s*(?:translate|scale|rotate|skewX|skewY|matrix)\([0-9+\-.,\s]+\)\s*)+\z", RegexOptions.CultureInvariant | RegexOptions.NonBacktracking)]
    private static partial Regex Transform();
}
