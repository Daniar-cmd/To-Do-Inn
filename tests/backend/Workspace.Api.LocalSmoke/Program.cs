using System.Net.Mail;
using System.Text.Json;
using System.Reflection;
using Workspace.Api.Infrastructure.Mail;

[assembly: HostingStartup(typeof(LocalMailStartup))]

if (Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT") != "Development")
    throw new InvalidOperationException("The smoke-test host requires Development.");

Environment.SetEnvironmentVariable("ASPNETCORE_HOSTINGSTARTUPASSEMBLIES", typeof(LocalMailStartup).Assembly.GetName().Name);
var entry = Assembly.Load("Workspace.Api").EntryPoint ?? throw new InvalidOperationException("Missing API entry point.");
return entry.Invoke(null, [args]) switch
{
    int exitCode => exitCode,
    Task<int> completion => await completion,
    _ => throw new InvalidOperationException("Unexpected API entry point return type."),
};

public sealed class LocalMailStartup : IHostingStartup
{
    public void Configure(IWebHostBuilder builder)
    {
        builder.ConfigureServices(services => services.AddSingleton<ISmtpTransport, LocalMailHandler>());
    }
}

internal sealed class LocalMailHandler : ISmtpTransport
{
    public async Task SendAsync(SmtpClient client, MailMessage message, CancellationToken cancellation)
    {
        if (client.Host != "127.0.0.1" || !client.EnableSsl)
            throw new InvalidOperationException("Unexpected SMTP configuration.");
        var capture = Environment.GetEnvironmentVariable("TODO_INN_SMOKE_MAIL")
            ?? throw new InvalidOperationException("Set TODO_INN_SMOKE_MAIL.");
        async Task<string> ReadView(string type)
        {
            var view = message.AlternateViews.Single(item => item.ContentType.MediaType == type);
            using var reader = new StreamReader(view.ContentStream, leaveOpen: true);
            return await reader.ReadToEndAsync(cancellation);
        }
        var payload = JsonSerializer.Serialize(new
        {
            to = message.To.Select(address => address.Address),
            subject = message.Subject,
            from = message.From?.Address,
            text = await ReadView("text/plain"),
            html = await ReadView("text/html"),
        });
        await File.AppendAllTextAsync(capture, payload + "\n", cancellation);
        if (File.Exists(capture + ".fail"))
            throw new SmtpException("Simulated delivery failure.");
    }
}
