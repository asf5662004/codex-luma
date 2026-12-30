using System.Diagnostics;
using System.Net;
using System.Net.Security;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;

internal static class Mock
{
    public const string Url="https://127.0.0.1:18765/v1", Key="local-test-only-invalid", Model="demo-local-test";
    public static string Folder {get; private set;} = "";
    public static void Initialize()
    {
        string? session=Environment.GetEnvironmentVariable("LUMA_MOCK_SESSION");
        if(!Guid.TryParseExact(session,"N",out _))throw new InvalidDataException();
        Folder=Path.Combine(AppContext.BaseDirectory,"mock-data",session);
        if(!File.Exists(Path.Combine(Folder,"leaf.pem"))||!File.Exists(Path.Combine(Folder,"ca.pem")))throw new InvalidDataException();
        Environment.SetEnvironmentVariable("CODEX_HOME",Path.Combine(Folder,"codex"));
        Environment.SetEnvironmentVariable("CODEX_ELECTRON_USER_DATA_PATH",Path.Combine(Folder,"desktop"));
    }
    public static int Issue()
    {
        if(!Console.IsOutputRedirected)return 64;
        var now=DateTimeOffset.UtcNow;
        using var rootKey=RSA.Create(2048);
        using var leafKey=RSA.Create(2048);
        var root=new CertificateRequest("CN=Luma Mock Session",rootKey,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
        root.CertificateExtensions.Add(new X509BasicConstraintsExtension(true,true,0,true));
        root.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.KeyCertSign,true));
        using var ca=root.CreateSelfSigned(now.AddMinutes(-5),now.AddHours(9));
        var request=new CertificateRequest("CN=127.0.0.1",leafKey,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
        var san=new SubjectAlternativeNameBuilder();san.AddIpAddress(IPAddress.Loopback);
        request.CertificateExtensions.Add(san.Build());
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(false,false,0,true));
        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(new OidCollection{new Oid("1.3.6.1.5.5.7.3.1")},false));
        using var cert=request.Create(ca,now.AddMinutes(-2),now.AddHours(8),RandomNumberGenerator.GetBytes(16));
        Console.WriteLine(JsonSerializer.Serialize(new {ca=ca.ExportCertificatePem(),cert=cert.ExportCertificatePem(),key=leafKey.ExportPkcs8PrivateKeyPem()}));
        return 0;
    }
    public static HttpClientHandler Handler()
    {
        using var leaf=X509Certificate2.CreateFromPem(File.ReadAllText(Path.Combine(Folder,"leaf.pem")));
        var pin=leaf.RawData;
        return new HttpClientHandler {
            AllowAutoRedirect=false,UseProxy=false,UseCookies=false,
            ServerCertificateCustomValidationCallback=(req,cert,_,errors)=>
                req.RequestUri?.AbsoluteUri==Url+"/models" && cert!=null &&
                (errors & ~SslPolicyErrors.RemoteCertificateChainErrors)==0 &&
                cert.NotBefore<=DateTime.Now && DateTime.Now<=cert.NotAfter && cert.RawData.SequenceEqual(pin)
        };
    }
    public static void ConfigureServer(ProcessStartInfo info)
    {
        info.Environment["CODEX_CA_CERTIFICATE"]=Path.Combine(Folder,"ca.pem");
        info.Environment["NO_PROXY"]="127.0.0.1,localhost";
        info.WorkingDirectory=Path.Combine(Folder,"workspace");
    }
}
