using System.Diagnostics;
using System.Text.Json;

// CODEX_CLI_PATH points to this executable for managed launches only.
// The desktop process receives a revision and a launch ID, never the API key.
internal static class Bridge
{
    record Plan(string cli, string credential, string[] argv, bool startup, bool signedIn);
    public static int Run(string[] args, string ticket)
    {
        if(!Guid.TryParseExact(ticket,"N",out _))return 64;
        var marker=Path.Combine(Provider.Folder,ticket+".pid");
        Process? relay=null;
        try {
            bool probe=args.Contains("--startup-oauth")||args.Contains("--print-startup-config");
            var stage=Path.ChangeExtension(marker,probe?".policy":".stage");
            File.WriteAllText(stage,"profile");
            var profile=Provider.Load(active:true);
            if(profile==null||profile.Id.Length!=32||profile.Id!=Environment.GetEnvironmentVariable("LUMA_CONNECTION"))return 78;
            File.WriteAllText(stage,"prepare");
            using var helper=Launcher.Engine("--prepare");
            helper.StandardInput.WriteLine(JsonSerializer.Serialize(new { url=profile.Official?"":profile.Url,model=profile.Official?"":profile.Model,official=profile.Official,ticket,args }));
            helper.StandardInput.Close();
            var result=helper.StandardOutput.ReadToEndAsync();
            if(!helper.WaitForExit(30000)){helper.Kill(true);return 78;}
            if(helper.ExitCode!=0)return 78;
            var plan=JsonSerializer.Deserialize<Plan>(result.GetAwaiter().GetResult())??throw new InvalidDataException();
            if(probe!=plan.startup||profile.Official!=(plan.credential==""))return 78;
            File.WriteAllText(stage,"server");
            var info=new ProcessStartInfo(plan.cli) {
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
            };
            if(plan.signedIn&&!probe&&!profile.Official)try{
                relay=Launcher.Engine("--voice");
                relay.StandardInput.WriteLine(JsonSerializer.Serialize(profile.Key));
                var portLine=relay.StandardOutput.ReadLineAsync();
                if(!portLine.Wait(5000)||!int.TryParse(portLine.Result,out var port)||port<1024||port>65535)throw new IOException();
                var index=Array.FindIndex(plan.argv,a=>a.StartsWith("experimental_realtime_ws_base_url=",StringComparison.Ordinal));
                if(index<0)return 78;
                plan.argv[index]=$"experimental_realtime_ws_base_url=\"http://127.0.0.1:{port}/v1\"";
                info.Environment["NO_PROXY"]=(info.Environment.TryGetValue("NO_PROXY",out var prior)?prior+",":"")+"127.0.0.1";
            }catch{try{relay?.StandardInput.Close();}catch{} /* Leave voice disabled on loopback. */}
            foreach(var arg in plan.argv)info.ArgumentList.Add(arg);
            foreach(var name in new[]{"OPENAI_API_KEY","CODEX_API_KEY","OPENAI_BASE_URL","CODEX_CLI_PATH","LUMA_LAUNCH","LUMA_CONNECTION","LUMA_DESKTOP","LUMA_EXPECTED_RUNTIME"})info.Environment.Remove(name);
            // The desktop sets this to the override itself. CLI subprocesses need the real runtime.
            info.Environment["CODEX_APP_RUNTIME_CLI_PATH"]=plan.cli;
            if(!profile.Official)info.Environment[plan.credential]=profile.Key;
            using var server=Process.Start(info)??throw new InvalidOperationException();
            try {
                _=server.StandardError.BaseStream.CopyToAsync(Stream.Null);
                _=Task.Run(async ()=>{
                    try {await Console.OpenStandardInput().CopyToAsync(server.StandardInput.BaseStream);}catch(IOException){}
                    finally {server.StandardInput.Close();}
                });
                var input=server.StandardOutput.BaseStream;
                var output=Console.OpenStandardOutput();
                var buffer=new byte[65536];
                int n=input.Read(buffer);
                if(n==0)return 78;
                if(probe)File.WriteAllText(stage,"output");
                else {
                    File.WriteAllText(stage,"identity");
                    File.WriteAllText(marker,server.Id.ToString());
                }
                output.Write(buffer,0,n);output.Flush();
                input.CopyTo(output);output.Flush();
                server.WaitForExit();return server.ExitCode;
            } finally {
                if(!server.HasExited)server.Kill();
                if(!probe&&server.HasExited&&server.ExitCode==0)File.Delete(stage);
                if(!probe&&File.Exists(marker)&&File.ReadAllText(marker)==server.Id.ToString())File.Delete(marker);
            }
        } catch {return 78;}
        finally {
            if(relay!=null){
                try{relay.StandardInput.Close();if(!relay.WaitForExit(1500))relay.Kill();}catch{}
                relay.Dispose();
            }
        }
    }
}
