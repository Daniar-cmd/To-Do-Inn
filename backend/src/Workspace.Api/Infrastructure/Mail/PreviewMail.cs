using System.Net;
using System.Net.Mail;
using System.Net.Mime;
using System.Text.RegularExpressions;
using Workspace.Api.Features.Accounts.Auth.Login;

namespace Workspace.Api.Infrastructure.Mail;

public interface ISmtpTransport
{
    Task SendAsync(SmtpClient client, MailMessage message, CancellationToken cancellation);
}

internal sealed class SmtpTransport : ISmtpTransport
{
    public Task SendAsync(SmtpClient client, MailMessage message, CancellationToken cancellation) =>
        client.SendMailAsync(message, cancellation);
}

internal sealed class PreviewMail(IConfiguration configuration, ILogger<PreviewMail> logger, ISmtpTransport transport)
{
    private static readonly Lazy<string> Logo = new(() =>
    {
        using var logo = Open("logo.png");
        using var bytes = new MemoryStream();
        logo.CopyTo(bytes);
        return Convert.ToBase64String(bytes.ToArray());
    });
    private static readonly Lazy<(string Html, string Text)> Verification = new(() => ReadTemplate("verification-code"));
    private static readonly Lazy<(string Html, string Text)> Invitation = new(() => ReadTemplate("corporate-invitation"));
    private static readonly Lazy<(string Html, string Text)> PasswordReset = new(() => ReadTemplate("password-reset"));

    internal Task<bool> SendVerification(string email, string code, string greeting, CancellationToken cancellation) =>
        Send(email, "Код подтверждения — To Do Inn!", Verification, new()
        {
            ["CODE"] = code,
            ["GREETING_SUFFIX"] = GreetingSuffix(greeting),
        }, cancellation);

    internal Task<bool> SendInvitation(string email, string greeting, string type, string name, string role, string token,
        CancellationToken cancellation)
    {
        return Send(email, "Приглашение в корпоративный аккаунт — To Do Inn!", Invitation, new()
        {
            ["GREETING_SUFFIX"] = GreetingSuffix(greeting),
            ["ORGANIZATION"] = $"{type} «{name}»",
            ["URL"] = FrontendLink("/pages/corporate-invitation.html?token=" + token),
            ["ROLE"] = role switch
            {
                "owner" => "Владелец",
                "admin" => "Администратор",
                "manager" => "Менеджер",
                "support" => "Поддержка",
                _ => role,
            },
        }, cancellation);
    }

    internal Task<bool> SendPasswordReset(string email, string token, string greeting, CancellationToken cancellation) =>
        Send(email, "Восстановление пароля — To Do Inn!", PasswordReset, new()
        {
            ["GREETING_SUFFIX"] = GreetingSuffix(greeting),
            ["URL"] = FrontendLink("/pages/forgot-password.html#token=" + token),
        }, cancellation);

    private string FrontendLink(string path)
    {
        var frontend = configuration["Mail:FrontendUrl"];
        return (string.IsNullOrWhiteSpace(frontend) ? "http://localhost:5173" : frontend.TrimEnd('/')) + path;
    }

    private async Task<bool> Send(string email, string subject, Lazy<(string Html, string Text)> template,
        Dictionary<string, string> values, CancellationToken cancellation)
    {
        var address = configuration["Mail:FromAddress"];
        var name = configuration["Mail:FromName"] ?? "To Do Inn";
        if (!LoginEmailEndpoint.IsEmailAddress(address ?? ""))
            return false;

        try
        {
            var from = new MailAddress(address!, name);
            var (html, text) = template.Value;
            return await SendWithSmtp(email, subject, from, html, text, values, cancellation);
        }
        catch (Exception exception) when (exception is IOException or FormatException or ArgumentException
            or SmtpException or InvalidOperationException
            || exception is OperationCanceledException && !cancellation.IsCancellationRequested)
        {
            logger.LogWarning("Email delivery failed: {ErrorType}", exception.GetType().Name);
            return false;
        }
    }

    private async Task<bool> SendWithSmtp(string email, string subject, MailAddress from, string html, string text,
        Dictionary<string, string> values, CancellationToken cancellation)
    {
        var host = configuration["Mail:Smtp:Host"] ?? "postbox.cloud.yandex.net";
        var port = configuration.GetValue("Mail:Smtp:Port", 587);
        var username = configuration["Mail:Smtp:Username"];
        var password = configuration["Mail:Smtp:Password"];
        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password)
            || string.IsNullOrWhiteSpace(host) || port is < 1 or > 65535)
            return false;

        var message = new MailMessage
        {
            From = from,
            Subject = subject,
            SubjectEncoding = System.Text.Encoding.UTF8,
            BodyEncoding = System.Text.Encoding.UTF8,
        };
        message.To.Add(email);
        var htmlView = AlternateView.CreateAlternateViewFromString(Render(html, values, html: true),
            System.Text.Encoding.UTF8, MediaTypeNames.Text.Html);
        using var logoStream = new MemoryStream(Convert.FromBase64String(Logo.Value));
        var logo = new LinkedResource(logoStream, MediaTypeNames.Image.Png)
        {
            ContentId = "todo-inn-logo",
            TransferEncoding = TransferEncoding.Base64,
        };
        htmlView.LinkedResources.Add(logo);
        message.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(Render(text, values, html: false),
            System.Text.Encoding.UTF8, MediaTypeNames.Text.Plain));
        message.AlternateViews.Add(htmlView);

        using (message)
        using (var smtp = new SmtpClient(host, port)
        {
            EnableSsl = true,
            DeliveryMethod = SmtpDeliveryMethod.Network,
            UseDefaultCredentials = false,
            Credentials = new NetworkCredential(username, password),
            Timeout = 15000,
        })
        {
            cancellation.ThrowIfCancellationRequested();
            await transport.SendAsync(smtp, message, cancellation);
        }
        return true;
    }

    private static string GreetingSuffix(string name) => name.Length == 0 ? "" : " " + name;

    private static string Render(string template, Dictionary<string, string> values, bool html) =>
        Regex.Replace(template, @"\{([A-Z_]+)\}", match =>
        {
            var value = values[match.Groups[1].Value];
            return html ? WebUtility.HtmlEncode(value) : value;
        });

    private static (string Html, string Text) ReadTemplate(string name) => (Read(name + ".html"), Read(name + ".txt"));

    private static Stream Open(string name) => typeof(PreviewMail).Assembly.GetManifestResourceStream("Mail." + name)
        ?? throw new IOException("Missing email resource");

    private static string Read(string name)
    {
        using var reader = new StreamReader(Open(name));
        return reader.ReadToEnd();
    }
}
