// Windows Phone 8.1 XDE bridge. Compiles with the .NET Framework 4.x x86 compiler.
// The vendor SDK is loaded at runtime; no SDK binaries are redistributed.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Management;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace WindowsPhoneMcp
{
    internal static class TouchHoldTiming
    {
        // XDE needs stationary contact updates for the guest's hold recognizer.
        // Keep ordinary short taps unchanged; preserve the original release time.
        internal static IEnumerable<int> Updates(int durationMs)
        {
            if (durationMs >= 300)
                for (int at = 25; at < durationMs; at += 25) yield return at;
        }
    }

    internal static class EmulatorProcessIdentity
    {
        // The SDK's friendly /displayName omits the user suffix present in
        // /name. Only the latter identifies the Hyper-V VM used by automation.
        internal static string NamedVm(string commandLine)
        {
            if (String.IsNullOrWhiteSpace(commandLine) || commandLine.Length > 32767 || commandLine.IndexOf('\0') >= 0) return null;
            int count;
            IntPtr arguments = CommandLineToArgvW(commandLine, out count);
            if (arguments == IntPtr.Zero) return null;
            try
            {
                if (count < 3) return null;
                string executable = Marshal.PtrToStringUni(Marshal.ReadIntPtr(arguments));
                if (!String.Equals(Path.GetFileName(executable), "XDE.exe", StringComparison.OrdinalIgnoreCase)) return null;
                string name = null;
                for (int index = 1; index < count; index++)
                {
                    string argument = Marshal.PtrToStringUni(Marshal.ReadIntPtr(arguments, index * IntPtr.Size));
                    if (!String.Equals(argument, "/name", StringComparison.OrdinalIgnoreCase)) continue;
                    if (name != null || ++index >= count) return null;
                    string value = Marshal.PtrToStringUni(Marshal.ReadIntPtr(arguments, index * IntPtr.Size));
                    if (String.IsNullOrWhiteSpace(value) || value.StartsWith("/", StringComparison.Ordinal) || value.StartsWith("-", StringComparison.Ordinal)) return null;
                    name = value;
                }
                return name;
            }
            catch (ArgumentException) { return null; }
            finally { LocalFree(arguments); }
        }

        internal static bool Matches(string commandLine, string title, string vmName)
        {
            if (String.IsNullOrWhiteSpace(vmName)) return false;
            // A readable command line is authoritative, including a mismatch or
            // malformed /name. Never let a friendly title override it.
            if (!String.IsNullOrWhiteSpace(commandLine)) return String.Equals(NamedVm(commandLine), vmName, StringComparison.OrdinalIgnoreCase);
            // Limited process-query permissions can hide the command line. The
            // historical exact full-VM title remains a conservative fallback.
            return String.Equals(title, vmName, StringComparison.OrdinalIgnoreCase)
                || (title != null && title.StartsWith(vmName + " - ", StringComparison.OrdinalIgnoreCase));
        }

        internal static Process[] Find(string vmName)
        {
            Process[] running = Process.GetProcessesByName("XDE");
            if (running.Length == 0) return running;
            Dictionary<int, string> commands = ReadCommandLines();
            List<Process> matched = new List<Process>();
            foreach (Process process in running)
            {
                bool keep = false;
                try
                {
                    string commandLine;
                    commands.TryGetValue(process.Id, out commandLine);
                    string title = String.IsNullOrWhiteSpace(commandLine) ? process.MainWindowTitle : null;
                    keep = !process.HasExited && Matches(commandLine, title, vmName);
                }
                catch { }
                if (keep) matched.Add(process); else process.Dispose();
            }
            return matched.ToArray();
        }

        private static Dictionary<int, string> ReadCommandLines()
        {
            Dictionary<int, string> result = null;
            Thread query = new Thread(delegate()
            {
                Dictionary<int, string> observed = new Dictionary<int, string>();
                try
                {
                    TimeSpan timeout = TimeSpan.FromMilliseconds(1500);
                    ManagementScope scope = new ManagementScope(@"\\.\root\cimv2", new ConnectionOptions { Timeout = timeout });
                    using (ManagementObjectSearcher search = new ManagementObjectSearcher(scope,
                        new ObjectQuery("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name='XDE.exe'"), new EnumerationOptions { Timeout = timeout }))
                    using (ManagementObjectCollection processes = search.Get())
                    foreach (ManagementObject process in processes)
                    using (process) observed[Convert.ToInt32(process["ProcessId"], CultureInfo.InvariantCulture)] = Convert.ToString(process["CommandLine"]);
                }
                catch { /* Query failure preserves only the exact full-title fallback. */ }
                result = observed;
            }) { IsBackground = true, Name = "Emulator process identity" };
            try { query.Start(); if (query.Join(2000) && result != null) return result; }
            catch { }
            return new Dictionary<int, string>();
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)] private static extern IntPtr CommandLineToArgvW(string commandLine, out int count);
        [DllImport("kernel32.dll")] private static extern IntPtr LocalFree(IntPtr memory);
    }

    internal sealed class BridgeException : Exception
    {
        internal string Code;
        internal object Details;
        internal BridgeException(string code, string message, object details = null) : base(message)
        { Code = code; Details = details; }
    }

    internal sealed class Vendor : IDisposable
    {
        private readonly Assembly common;
        private readonly Assembly iface;
        private object client;
        private DateTime deadline;
        internal Vendor(string sdk, string vmName, DateTime deadline)
        {
            this.deadline = deadline;
            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args)
            {
                string file = Path.Combine(sdk, new AssemblyName(args.Name).Name + ".dll");
                return File.Exists(file) ? Assembly.LoadFrom(file) : null;
            };
            common = Assembly.LoadFrom(Path.Combine(sdk, "Microsoft.Xde.Common.dll"));
            iface = Assembly.LoadFrom(Path.Combine(sdk, "Microsoft.Xde.Interface.dll"));
            Type type = iface.GetType("Microsoft.Xde.Interface.AutomationClient", true);
            client = Timed(delegate { return type.GetMethod("CreateAutomationClient").Invoke(null, new object[] { vmName }); });
        }
        private object Timed(Func<object> callback)
        {
            int remaining = (int)Math.Min(10000, (deadline - DateTime.UtcNow).TotalMilliseconds);
            if (remaining <= 0) throw new BridgeException("TIMEOUT", "The emulator operation exceeded its deadline.", new { outcomeUnknown = true });
            Task<object> task = Task.Factory.StartNew(callback);
            try
            {
                if (!task.Wait(remaining)) throw new BridgeException("TIMEOUT", "The emulator did not answer in time.", new { outcomeUnknown = true });
                return task.Result;
            }
            catch (AggregateException ex) { throw Program.Unwrap(ex); }
        }
        internal object Get(object target, string name)
        {
            if (target == null) return null;
            return Timed(delegate
            {
                PropertyInfo prop = target.GetType().GetProperty(name);
                if (prop == null) prop = target.GetType().GetInterfaces().Select(t => t.GetProperty(name)).FirstOrDefault(p => p != null);
                if (prop == null) throw new BridgeException("SDK_API_UNAVAILABLE", "The SDK does not expose property " + name + ".");
                return prop.GetValue(target, null);
            });
        }
        internal object Get(string name) { return Get(client, name); }
        internal object Invoke(object target, string name, params object[] args)
        {
            return Timed(delegate
            {
                MethodInfo method = target.GetType().GetMethods().FirstOrDefault(m => m.Name == name && m.GetParameters().Length == args.Length);
                if (method == null) method = target.GetType().GetInterfaces().SelectMany(t => t.GetMethods()).FirstOrDefault(m => m.Name == name && m.GetParameters().Length == args.Length);
                if (method == null) throw new BridgeException("SDK_API_UNAVAILABLE", "The SDK does not expose method " + name + ".");
                return method.Invoke(target, args);
            });
        }
        internal object Call(string name, params object[] args) { return Invoke(client, name, args); }
        internal void Set(string name, object value)
        {
            Timed(delegate { client.GetType().GetProperty(name).SetValue(client, value, null); return null; });
        }
        internal Type Type(string name) { return common.GetType("Microsoft.Xde.Common." + name, true); }
        internal object Enum(string name, string value)
        {
            Type type = Type(name);
            object result;
            if (String.IsNullOrEmpty(value) || Char.IsDigit(value[0]) || value[0] == '-')
                throw new BridgeException("INVALID_ARGUMENT", name + " requires a named value.");
            try { result = System.Enum.Parse(type, value, true); }
            catch { throw new BridgeException("INVALID_ARGUMENT", "Unknown " + name + " value: " + value); }
            if (!System.Enum.IsDefined(type, result)) throw new BridgeException("INVALID_ARGUMENT", "Unknown " + name + " value: " + value);
            return result;
        }
        internal Dictionary<string, object> Readiness()
        {
            return Program.Map("simpleCommands", Convert.ToBoolean(Call("IsToolsPipeReady")),
                "accelerometer", Connected("AccelerometerPipe"), "sdCard", Connected("SDCardPipe"),
                "location", Connected("LocationPipe"), "notifications", Connected("NotificationSimulationPipe"));
        }
        private bool Connected(string name) { object pipe = Get(name); return pipe != null && Convert.ToBoolean(Get(pipe, "Connected")); }
        internal bool AllReady() { return Readiness().Values.All(v => Convert.ToBoolean(v)); }
        internal void WaitReady(int milliseconds)
        {
            DateTime until = DateTime.UtcNow.AddMilliseconds(milliseconds);
            do
            {
                if (Convert.ToBoolean(Get("IsShellReady")) && AllReady()) return;
                Thread.Sleep(250);
            } while (DateTime.UtcNow < until);
            throw new BridgeException("EMULATOR_NOT_READY", "Windows Phone and all five Tools connections must be ready. Wait for the phone to finish starting, then retry.", Readiness());
        }
        internal string Tab { get { return Convert.ToString(Get("XdeToolsActiveTab"), CultureInfo.InvariantCulture); } }
        internal string TabAfterCleanup()
        {
            DateTime operationDeadline = deadline;
            deadline = DateTime.UtcNow.AddSeconds(5);
            try { return Tab; } finally { deadline = operationDeadline; }
        }
        internal void SelectTab(string tab)
        {
            Set("XdeToolsActiveTab", Enum("XdeToolsTabs", tab));
            Program.WaitUntil(delegate { return String.Equals(Tab, tab, StringComparison.OrdinalIgnoreCase); }, 5000,
                "TOOLS_TAB_UNAVAILABLE", "The Tools panel did not select " + tab + ".");
        }
        internal byte[] Capture()
        {
            string path = Path.Combine(Path.GetTempPath(), "windows-phone-mcp-" + Guid.NewGuid().ToString("N") + ".png");
            try
            {
                Call("CaptureImage", path);
                if (!File.Exists(path)) throw new BridgeException("CAPTURE_FAILED", "The emulator did not create a screenshot.");
                return File.ReadAllBytes(path);
            }
            finally { if (File.Exists(path)) File.Delete(path); }
        }
        internal void Touch(int x, int y, int flags, short contactId)
        {
            Type contactType = Type("TouchContact");
            object contact = Activator.CreateInstance(contactType);
            foreach (string field in new string[] { "ScreenX", "WindowX" }) contactType.GetField(field).SetValue(contact, (short)x);
            foreach (string field in new string[] { "ScreenY", "WindowY" }) contactType.GetField(field).SetValue(contact, (short)y);
            contactType.GetField("ContactId").SetValue(contact, contactId);
            contactType.GetField("Flags").SetValue(contact, System.Enum.ToObject(Type("InputEventFlag"), flags));
            Array contacts = Array.CreateInstance(contactType, 1); contacts.SetValue(contact, 0);
            Type infoType = Type("TouchInfo");
            object info = Activator.CreateInstance(infoType, new object[] { contacts, 1 });
            object header = infoType.GetField("Header").GetValue(info);
            header.GetType().GetField("Source").SetValue(header, 222);
            header.GetType().GetField("TimeStamp").SetValue(header, Environment.TickCount);
            infoType.GetField("Header").SetValue(info, header);
            object pipe = Get("InputPipe");
            if (pipe == null) throw new BridgeException("INPUT_NOT_READY", "The emulator input pipe is unavailable.");
            Invoke(pipe, "SendTouchInfo", info);
        }
        internal void ReleaseTouch(int x, int y, short contactId)
        {
            // A timed-out down/move may already have reached the guest. Give its
            // matching release a separate bounded cleanup budget.
            DateTime operationDeadline = deadline;
            deadline = DateTime.UtcNow.AddSeconds(3);
            try { Touch(x, y, 4, contactId); } finally { deadline = operationDeadline; }
        }
        internal void KeyEvent(object pipe, short scanCode, Keys key, bool down, bool cleanup)
        {
            DateTime operationDeadline = deadline;
            if (cleanup) deadline = DateTime.UtcNow.AddSeconds(3);
            try { Invoke(pipe, "SendKeyboardEvent", scanCode, key, down); }
            finally { deadline = operationDeadline; }
        }
        public void Dispose()
        {
            object current = client; client = null;
            if (current == null) return;
            // Dispose disconnects the automation client. Close would shut down the emulator.
            Task cleanup = Task.Factory.StartNew(delegate { try { ((IDisposable)current).Dispose(); } catch { } });
            cleanup.Wait(1500);
        }
    }

    internal sealed class RestoreWatchdog : IDisposable
    {
        private readonly string id = Guid.NewGuid().ToString("N");
        private EventWaitHandle done;
        private EventWaitHandle armed;
        private Process process;
        internal string ReportPath { get { return Program.RecoveryPath(id); } }
        internal RestoreWatchdog(string restoreMode)
        {
            done = new EventWaitHandle(false, EventResetMode.ManualReset, "Local\\WindowsPhoneMcpRestore_" + id);
            armed = new EventWaitHandle(false, EventResetMode.ManualReset, "Local\\WindowsPhoneMcpRestoreArmed_" + id);
            ProcessStartInfo info = new ProcessStartInfo(Assembly.GetExecutingAssembly().Location,
                "--restore-watchdog " + id + " " + Process.GetCurrentProcess().Id + " 80 " + restoreMode);
            info.UseShellExecute = false; info.CreateNoWindow = true;
            info.RedirectStandardOutput = true; info.RedirectStandardError = true;
            process = Process.Start(info);
            process.BeginOutputReadLine(); process.BeginErrorReadLine();
            if (!armed.WaitOne(5000)) throw new BridgeException("RESTORE_WATCHDOG_UNAVAILABLE", "The independent Tailscale restoration watchdog did not start. No network changes were made.");
        }
        internal void MarkRestored() { done.Set(); if (process != null) process.WaitForExit(1000); }
        public void Dispose()
        {
            // A watchdog whose completion event has not been signaled must outlive us.
            if (process != null) process.Dispose();
            if (armed != null) armed.Dispose();
            if (done != null) done.Dispose();
        }
    }

    internal sealed class NetworkGate : IDisposable
    {
        private Mutex mutex;
        private bool held;
        internal NetworkGate()
        {
            try
            {
                mutex = new Mutex(false, "Local\\WindowsPhoneMcpTailscaleTransaction");
                try { held = mutex.WaitOne(0); } catch (AbandonedMutexException) { held = true; }
                if (!held) { mutex.Dispose(); mutex = null; throw new BridgeException("BUSY", "Another emulator is performing a host network transaction."); }
            }
            catch (UnauthorizedAccessException) { throw new BridgeException("BUSY", "An elevated emulator network transaction is in progress."); }
        }
        internal void Release() { if (held) { mutex.ReleaseMutex(); held = false; } }
        public void Dispose() { Release(); if (mutex != null) mutex.Dispose(); }
    }

    internal static class Program
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024, RecursionLimit = 64 };
        private static readonly HashSet<string> Actions = new HashSet<string>(new string[] {
            "discover", "status", "launch", "close", "toolsOpen", "toolsSelectTab", "screenshot",
            "button", "text", "key", "tap", "swipe", "accelerometer", "location", "orientation" });
        private static readonly HashSet<string> Tabs = new HashSet<string>(new string[] {
            "Accelerometer", "Location", "Screenshot", "Network", "SdCard", "Notifications", "Checkpoints", "Sensors" }, StringComparer.OrdinalIgnoreCase);
        private static string sdkDirectory;

        internal static int Main(string[] args)
        {
            if (args.Length > 0 && args[0] == "--restore-watchdog") return WatchdogMain(args);
            if (args.Length > 0 && args[0] == "--record-worker") return RecordingWorker.Run();
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            TextWriter protocol = Console.Out;
            Console.SetOut(TextWriter.Null); // Vendor diagnostics must not corrupt JSON stdout.
            object response;
            try
            {
                string input = Console.In.ReadToEnd();
                if (input.Length > 1024 * 1024) throw new BridgeException("INVALID_REQUEST", "The bridge request is too large.");
                Dictionary<string, object> request;
                try { request = Json.Deserialize<Dictionary<string, object>>(input); }
                catch { throw new BridgeException("INVALID_REQUEST", "Expected one JSON request object on stdin."); }
                if (request == null) throw new BridgeException("INVALID_REQUEST", "Expected a JSON object.");
                string action = Str(request, "action", null, 64);
                if (!Actions.Contains(action)) throw new BridgeException("INVALID_ACTION", "Unsupported bridge action: " + action);
                string vmName = Str(request, "vmName", "Windows Phone 8.1", 200);
                sdkDirectory = ChooseSdk(Str(request, "sdkDirectory", null, 1024), action == "discover");
                string mutexName = "Local\\WindowsPhoneMcp_" + Hash(vmName);
                if (action == "discover" || action == "status")
                    response = Map("ok", true, "result", Dispatch(action, vmName, request));
                else using (Mutex mutex = new Mutex(false, mutexName))
                {
                    bool held = false;
                    try
                    {
                        try { held = mutex.WaitOne(0); } catch (AbandonedMutexException) { held = true; }
                        if (!held) throw new BridgeException("BUSY", "Another emulator MCP operation is in progress.");
                        response = Map("ok", true, "result", Dispatch(action, vmName, request));
                    }
                    finally { if (held) mutex.ReleaseMutex(); }
                }
            }
            catch (Exception exception)
            {
                Exception ex = Unwrap(exception);
                BridgeException known = ex as BridgeException;
                response = Map("ok", false, "error", Map("code", known == null ? "BRIDGE_ERROR" : known.Code,
                    "message", ex.Message, "details", known == null ? null : known.Details));
            }
            protocol.WriteLine(Json.Serialize(response)); protocol.Flush();
            return 0;
        }

        private static object Dispatch(string action, string vmName, Dictionary<string, object> req)
        {
            if (action == "discover") return Map("sdks", DiscoverSdks(), "vms", DiscoverVms(), "network", NetworkInfo());
            if (action == "launch") return Launch(vmName, req);
            bool running = IsRunning(vmName);
            if (action == "status" && !running) return Map("vmName", vmName, "running", false, "vm", VmInfo(vmName), "network", NetworkInfo());
            if (!running) throw new BridgeException("EMULATOR_NOT_RUNNING", "The named emulator is not running. Launch it first.", Map("vmName", vmName));
            int operationMs = Int(req, "timeoutMs", action == "toolsOpen" ? 30000 : 20000, 1000, 60000);
            using (Vendor client = new Vendor(sdkDirectory, vmName, DateTime.UtcNow.AddMilliseconds(operationMs)))
            {
                if (action == "status") return Map("vmName", vmName, "running", true, "shellReady", client.Get("IsShellReady"),
                    "vmState", Convert.ToString(client.Get("VmState")), "toolsTab", client.Tab, "readiness", client.Readiness(),
                    "orientation", Convert.ToString(client.Get("DisplayOrientation")), "displayBounds", Rect((Rectangle)client.Get("DisplayWindowBounds")),
                    "vm", VmInfo(vmName), "network", NetworkInfo());
                if (action == "close")
                {
                    if (!Bool(req, "confirmed", false)) throw new BridgeException("CONFIRMATION_REQUIRED", "Closing the emulator shuts down its VM; confirmed=true is required.");
                    client.Call("Close"); return Map("vmName", vmName, "closeRequested", true);
                }
                if (action == "toolsOpen") return OpenTools(client, req);
                if (action == "toolsSelectTab")
                {
                    string tab = Tab(req);
                    if (client.Tab == "Uninitialized") throw new BridgeException("TOOLS_NOT_OPEN", "Open Emulator Tools before selecting a tab.");
                    if (tab.Equals("Network", StringComparison.OrdinalIgnoreCase))
                        using (NetworkGate gate = new NetworkGate()) { RequireSafeAdapters(); client.SelectTab(tab); }
                    else client.SelectTab(tab);
                    return Map("toolsTab", client.Tab);
                }
                if (action == "screenshot")
                {
                    if (Bool(req, "includeFrame", false)) throw new BridgeException("UNSUPPORTED_OPTION", "Screenshots contain the native phone display only; includeFrame is unsupported.");
                    return Screenshot(client, Int(req, "maxWidth", 480, 64, 2560));
                }
                if (!Convert.ToBoolean(client.Get("IsShellReady"))) throw new BridgeException("EMULATOR_NOT_READY", "Windows Phone has not finished starting.");
                if (action == "button")
                {
                    string button = Str(req, "button", null, 40);
                    client.Call("PressSkinButton", client.Enum("SkinButtonType", button)); return Map("button", button, "sent", true);
                }
                if (action == "text")
                {
                    string text = Str(req, "text", null, 10000, true);
                    if (text == null) throw new BridgeException("INVALID_ARGUMENT", "text is required.");
                    object pipe = client.Get("InputPipe");
                    if (pipe == null) throw new BridgeException("INPUT_NOT_READY", "The emulator input pipe is unavailable.");
                    client.Invoke(pipe, "SendText", text); return Map("charactersSent", text.Length);
                }
                if (action == "key")
                {
                    object raw; req.TryGetValue("keys", out raw);
                    Keys[] parsed = ParseKeys(raw);
                    short[] scanCodes = MapScanCodes(parsed);
                    object pipe = client.Get("InputPipe");
                    if (pipe == null || !Convert.ToBoolean(client.Get(pipe, "Connected")))
                        throw new BridgeException("INPUT_NOT_READY", "The emulator input pipe is unavailable or disconnected.");
                    List<int> pressed = new List<int>();
                    List<string> releaseErrors = new List<string>();
                    Exception keyFailure = null;
                    try
                    {
                        // KeyboardKeyOption.Type presses and releases each key in
                        // isolation and hardcodes scanCode=0. Use explicit guest
                        // packets so modifiers remain down for the entire chord.
                        for (int i = 0; i < parsed.Length; i++)
                        {
                            pressed.Add(i); // A timed-out write may already have arrived.
                            client.KeyEvent(pipe, scanCodes[i], parsed[i], true, false);
                        }
                        Thread.Sleep(40);
                    }
                    catch (Exception ex) { keyFailure = Unwrap(ex); }
                    finally
                    {
                        for (int i = pressed.Count - 1; i >= 0; i--)
                        {
                            int index = pressed[i];
                            try { client.KeyEvent(pipe, scanCodes[index], parsed[index], false, true); }
                            catch (Exception ex) { releaseErrors.Add(parsed[index] + ": " + Unwrap(ex).Message); }
                        }
                    }
                    if (releaseErrors.Count > 0)
                        throw new BridgeException("INPUT_RELEASE_FAILED", "One or more keyboard releases could not be verified.",
                            Map("keyError", keyFailure == null ? null : keyFailure.Message, "releaseErrors", releaseErrors, "outcomeUnknown", true));
                    if (keyFailure != null) throw keyFailure;
                    return Map("keys", ((IList)raw).Cast<string>().ToArray(), "sent", true, "chord", true,
                        "transport", "guest-input-pipe", "scanCodes", scanCodes.Select(s => "0x" + ((ushort)s).ToString("X4")).ToArray());
                }
                if (action == "orientation")
                {
                    string orientation = Str(req, "orientation", null, 40);
                    client.Set("DisplayOrientation", client.Enum("DisplayOrientation", orientation));
                    return Map("orientation", Convert.ToString(client.Get("DisplayOrientation")));
                }
                if (action == "accelerometer")
                {
                    float x = Number(req, "x", -16, 16), y = Number(req, "y", -16, 16), z = Number(req, "z", -16, 16);
                    object reading = Activator.CreateInstance(client.Type("AccelerometerReading"), new object[] { x, y, z });
                    client.Invoke(client.Get("AccelerometerPipe"), "SetSampleValue", reading);
                    return Map("x", x, "y", y, "z", z, "units", "g");
                }
                if (action == "location")
                {
                    float latitude = Number(req, "latitude", -90, 90), longitude = Number(req, "longitude", -180, 180);
                    client.Invoke(client.Get("LocationPipe"), "SetLatLong", latitude, longitude, latitude, longitude, latitude, longitude);
                    return Map("latitude", latitude, "longitude", longitude, "providers", new string[] { "gnss", "wifi", "cell" });
                }
                if (action == "tap" || action == "swipe") return Touch(client, action, req);
                throw new BridgeException("INVALID_ACTION", "Unsupported action.");
            }
        }

        private static object OpenTools(Vendor client, Dictionary<string, object> req)
        {
            string tab = Tab(req);
            bool manage = Bool(req, "manageTailscale", false);
            string currentTab = client.Tab;
            if (currentTab != "Uninitialized")
            {
                // A non-Network tab can safely be reused without a host adapter scan or
                // interrupting Tailscale. Selecting the same tab must not reload it.
                if (tab.Equals("Network", StringComparison.OrdinalIgnoreCase))
                    using (NetworkGate gate = new NetworkGate())
                    { RequireSafeAdapters(); if (!currentTab.Equals(tab, StringComparison.OrdinalIgnoreCase)) client.SelectTab(tab); }
                else if (!currentTab.Equals(tab, StringComparison.OrdinalIgnoreCase)) client.SelectTab(tab);
                return Map("toolsTab", client.Tab, "initialized", true, "alreadyOpen", true,
                    "tailscaleTemporarilyStopped", false, "restoration", null, "toolsTabAfterRestore", client.Tab);
            }
            client.WaitReady(10000); // LaunchXdeTools silently does nothing before all five pipes are ready.
            using (NetworkGate gate = new NetworkGate())
            {
            List<Dictionary<string, object>> incompatible = UnsafeAdapters();
            bool tailscaleOnly = incompatible.Count > 0 && incompatible.All(a =>
                Convert.ToString(a["description"]).Equals("Tailscale Tunnel", StringComparison.OrdinalIgnoreCase));
            if (incompatible.Count > 0 && (!manage || !tailscaleOnly))
                throw new BridgeException("HOST_ADAPTER_INCOMPATIBLE", "XDE can crash while inspecting active adapters with missing MAC/IP data.",
                    Map("unsafeAdapters", incompatible, "tailscaleWorkaroundAvailable", tailscaleOnly, "explicitManageTailscaleRequired", tailscaleOnly));
            RestoreWatchdog watchdog = null;
            bool restore = false;
            object result = null;
            Exception failure = null;
            Dictionary<string, object> restoration = null;
            string originalBackend = "Running";
            bool requireOnline = true;
            try
            {
                if (manage && incompatible.Count > 0)
                {
                    if (tab.Equals("Network", StringComparison.OrdinalIgnoreCase))
                        throw new BridgeException("UNSAFE_TOOLS_TAB", "Select a non-Network tab when Tailscale will be restored afterward.");
                    using (ServiceController service = new ServiceController("Tailscale"))
                    {
                        ServiceControllerStatus original;
                        try { original = service.Status; }
                        catch { throw new BridgeException("TAILSCALE_SERVICE_UNAVAILABLE", "The Tailscale service was not found."); }
                        if (original == ServiceControllerStatus.Running)
                        {
                            if (!IsAdmin()) throw new BridgeException("ADMIN_REQUIRED", "Stopping Tailscale requires an elevated MCP server. No network changes were made.");
                            Dictionary<string, object> originalState = TailscaleInfo();
                            object backendValue, onlineValue;
                            if (!originalState.TryGetValue("backendState", out backendValue) ||
                                !new string[] { "Running", "Stopped" }.Contains(Convert.ToString(backendValue)))
                                throw new BridgeException("TAILSCALE_STATE_UNAVAILABLE", "Tailscale's prior connection intent could not be determined. No network changes were made.", originalState);
                            originalBackend = Convert.ToString(backendValue);
                            requireOnline = originalBackend == "Running" && originalState.TryGetValue("selfOnline", out onlineValue) && Convert.ToBoolean(onlineValue);
                            string restoreMode = originalBackend == "Stopped" ? "stopped" : (requireOnline ? "running-online" : "running");
                            // Transfer ownership to the independent watchdog. It acquires
                            // the same host-wide gate before arming, or fails before Stop.
                            gate.Release();
                            watchdog = new RestoreWatchdog(restoreMode);
                            restore = true; // Set before Stop so partially completed stops are also restored.
                            service.Stop(); service.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(10));
                        }
                        else if (original != ServiceControllerStatus.Stopped)
                            throw new BridgeException("TAILSCALE_TRANSITIONING", "Tailscale is changing service state. Wait, then retry.");
                    }
                }
                WaitUntil(delegate { return UnsafeAdapters().Count == 0; }, manage ? 5000 : 1,
                    "HOST_ADAPTER_INCOMPATIBLE", "An active host adapter has no MAC address or IP data. XDE's Network panel can crash. Use toolsOpen with explicit manageTailscale=true only when the offending adapter is Tailscale.");
                RequireSafeAdapters();
                client.WaitReady(10000);
                client.Call("LaunchXdeTools");
                WaitUntil(delegate { return client.Tab != "Uninitialized"; }, 10000, "TOOLS_NOT_INITIALIZED", "The Tools panel did not initialize.");
                client.SelectTab(tab);
                result = Map("toolsTab", client.Tab, "initialized", true, "tailscaleTemporarilyStopped", restore);
            }
            catch (Exception ex) { failure = Unwrap(ex); }
            finally
            {
                if (restore)
                {
                    restoration = RestoreTailscale(originalBackend, requireOnline);
                    if (Convert.ToBoolean(restoration["restored"])) watchdog.MarkRestored();
                    else restoration["watchdogRecoveryReport"] = watchdog.ReportPath;
                }
                if (watchdog != null) watchdog.Dispose();
            }
            if (restoration != null && !Convert.ToBoolean(restoration["restored"]))
                throw new BridgeException("TAILSCALE_RESTORE_FAILED", "The immediate Tailscale restore was not verified; the independent watchdog will retry after this bridge exits.", Map("restoration", restoration, "operationError", failure == null ? null : failure.Message));
            if (failure != null)
            {
                BridgeException known = failure as BridgeException;
                throw new BridgeException(known == null ? "TOOLS_OPEN_FAILED" : known.Code, failure.Message,
                    Map("cause", known == null ? null : known.Details, "restoration", restoration));
            }
            Dictionary<string, object> output = (Dictionary<string, object>)result;
            output["restoration"] = restoration;
            output["toolsTabAfterRestore"] = client.TabAfterCleanup();
            return output;
            }
        }

        private static object Touch(Vendor client, string action, Dictionary<string, object> req)
        {
            if (Convert.ToString(client.Get("DisplayOrientation")) != "Portrait")
                throw new BridgeException("UNSUPPORTED_ORIENTATION", "Tap/swipe coordinates use portrait device pixels. Set Portrait orientation before sending touch input.");
            byte[] capture = client.Capture();
            int width, height;
            using (MemoryStream stream = new MemoryStream(capture)) using (Image image = Image.FromStream(stream)) { width = image.Width; height = image.Height; }
            int x = Int(req, action == "tap" ? "x" : "fromX", -1, 0, width - 1);
            int y = Int(req, action == "tap" ? "y" : "fromY", -1, 0, height - 1);
            int toX = action == "tap" ? x : Int(req, "toX", -1, 0, width - 1);
            int toY = action == "tap" ? y : Int(req, "toY", -1, 0, height - 1);
            int duration = Int(req, action == "tap" ? "holdMs" : "durationMs", action == "tap" ? 80 : 400, 1, action == "tap" ? 3000 : 5000);
            int steps = action == "tap" ? 1 : Int(req, "steps", 20, 2, 120);
            short id = (short)((Environment.TickCount & 0x7fff) % 30000 + 1);
            int lastX = x, lastY = y;
            bool down = false;
            Exception failure = null;
            try
            {
                down = true; client.Touch(x, y, 9, id);
                if (action == "tap")
                {
                    Stopwatch time = Stopwatch.StartNew();
                    foreach (int at in TouchHoldTiming.Updates(duration))
                    {
                        int wait = at - (int)time.ElapsedMilliseconds;
                        if (wait > 0) Thread.Sleep(wait);
                        client.Touch(x, y, 10, id);
                    }
                    int remaining = duration - (int)time.ElapsedMilliseconds;
                    if (remaining > 0) Thread.Sleep(remaining);
                }
                else
                {
                    Stopwatch time = Stopwatch.StartNew();
                    for (int i = 1; i <= steps; i++)
                    {
                        int wait = duration * i / steps - (int)time.ElapsedMilliseconds;
                        if (wait > 0) Thread.Sleep(wait);
                        lastX = (int)Math.Round(x + (toX - x) * (double)i / steps);
                        lastY = (int)Math.Round(y + (toY - y) * (double)i / steps);
                        client.Touch(lastX, lastY, 10, id);
                    }
                }
            }
            catch (Exception ex) { failure = Unwrap(ex); }
            finally
            {
                if (down)
                {
                    try { client.ReleaseTouch(lastX, lastY, id); }
                    catch (Exception ex) { throw new BridgeException("INPUT_RELEASE_FAILED", "The gesture's touch release could not be verified.", Map("gestureError", failure == null ? null : failure.Message, "releaseError", Unwrap(ex).Message, "outcomeUnknown", true)); }
                }
            }
            if (failure != null) throw failure;
            return Map("sent", true, "coordinateSpace", "portrait-device-pixels", "width", width, "height", height);
        }

        private static object Screenshot(Vendor client, int maxWidth)
        {
            byte[] bytes = client.Capture();
            using (MemoryStream input = new MemoryStream(bytes)) using (Image image = Image.FromStream(input))
            {
                int width = Math.Min(image.Width, maxWidth), height = Math.Max(1, (int)Math.Round(image.Height * (double)width / image.Width));
                using (Bitmap bitmap = new Bitmap(width, height)) using (Graphics graphics = Graphics.FromImage(bitmap)) using (MemoryStream output = new MemoryStream())
                {
                    graphics.DrawImage(image, 0, 0, width, height); bitmap.Save(output, ImageFormat.Png);
                    return Map("imageBase64", Convert.ToBase64String(output.ToArray()), "mimeType", "image/png", "width", width, "height", height,
                        "nativeWidth", image.Width, "nativeHeight", image.Height, "coordinateSpace", "device-pixels");
                }
            }
        }

        private static object Launch(string vmName, Dictionary<string, object> req)
        {
            if (IsRunning(vmName)) return Map("vmName", vmName, "alreadyRunning", true);
            string vhd = Str(req, "vhdPath", null, 2048);
            if (vhd == null)
            {
                Dictionary<string, object> vm = VmInfo(vmName);
                object raw;
                if (vm.TryGetValue("vhdPaths", out raw)) vhd = ((List<string>)raw).FirstOrDefault(p => p.IndexOf("sdcard", StringComparison.OrdinalIgnoreCase) < 0);
            }
            if (vhd == null) throw new BridgeException("VHD_REQUIRED", "No existing attached emulator disk could be discovered. Configure vhdPath explicitly; the bridge will not overwrite or create disk images.");
            vhd = Path.GetFullPath(vhd);
            if (!File.Exists(vhd) || !new string[] { ".vhd", ".vhdx" }.Contains(Path.GetExtension(vhd).ToLowerInvariant()))
                throw new BridgeException("INVALID_VHD", "vhdPath must identify an existing VHD/VHDX file.");
            string video = Str(req, "video", "480x800", 20);
            int videoWidth, videoHeight; string[] dimensions = video.Split('x');
            if (dimensions.Length != 2 || !Int32.TryParse(dimensions[0], out videoWidth) || !Int32.TryParse(dimensions[1], out videoHeight) || videoWidth < 240 || videoWidth > 2560 || videoHeight < 320 || videoHeight > 2560)
                throw new BridgeException("INVALID_ARGUMENT", "video must be a widthxheight resolution, between 240x320 and 2560x2560.");
            int memory = Int(req, "memoryMb", 512, 512, 4096);
            string language = Str(req, "language", "409", 8);
            if (!language.All(Uri.IsHexDigit)) throw new BridgeException("INVALID_ARGUMENT", "language must be a hexadecimal locale ID.");
            ProcessStartInfo info = new ProcessStartInfo(Path.Combine(sdkDirectory, "XDE.exe"),
                "/name " + Quote(vmName) + " /vhd " + Quote(vhd) + " /video " + video + " /memsize " + memory + " /language " + language);
            info.UseShellExecute = false; info.CreateNoWindow = false; info.WindowStyle = ProcessWindowStyle.Normal;
            Process process = Process.Start(info);
            Dictionary<string, object> result = Map("vmName", vmName, "processId", process.Id, "vhdPath", vhd, "launched", true);
            if (Bool(req, "waitReady", true))
            {
                int timeout = Int(req, "timeoutMs", 45000, 1000, 90000);
                DateTime deadline = DateTime.UtcNow.AddMilliseconds(timeout);
                WaitUntil(delegate { return IsRunning(vmName); }, Math.Min(timeout, 10000), "LAUNCH_FAILED", "XDE did not expose its emulator window.");
                using (Vendor client = new Vendor(sdkDirectory, vmName, deadline)) client.WaitReady(Math.Max(1, (int)(deadline - DateTime.UtcNow).TotalMilliseconds));
                result["ready"] = true;
            }
            return result;
        }

        internal static Dictionary<string, object> Map(params object[] pairs)
        {
            Dictionary<string, object> map = new Dictionary<string, object>();
            for (int i = 0; i < pairs.Length; i += 2) map[(string)pairs[i]] = pairs[i + 1];
            return map;
        }
        internal static Exception Unwrap(Exception ex)
        {
            while ((ex is TargetInvocationException || ex is AggregateException) && ex.InnerException != null) ex = ex.InnerException;
            return ex;
        }
        internal static void WaitUntil(Func<bool> predicate, int milliseconds, string code, string message)
        {
            DateTime until = DateTime.UtcNow.AddMilliseconds(milliseconds);
            do { if (predicate()) return; if (milliseconds > 1) Thread.Sleep(200); } while (DateTime.UtcNow < until);
            throw new BridgeException(code, message);
        }
        private static string Str(Dictionary<string, object> req, string key, string fallback, int max, bool empty = false)
        {
            object raw; if (!req.TryGetValue(key, out raw) || raw == null) return fallback;
            string result = raw as string;
            if (result == null || result.Length > max || (!empty && result.Length == 0) || result.IndexOf('\0') >= 0)
                throw new BridgeException("INVALID_ARGUMENT", key + " must be a valid string of at most " + max + " characters.");
            return result;
        }
        private static bool Bool(Dictionary<string, object> req, string key, bool fallback)
        {
            object raw; if (!req.TryGetValue(key, out raw)) return fallback;
            if (!(raw is bool)) throw new BridgeException("INVALID_ARGUMENT", key + " must be boolean.");
            return (bool)raw;
        }
        private static int Int(Dictionary<string, object> req, string key, int fallback, int min, int max)
        {
            object raw; if (!req.TryGetValue(key, out raw)) raw = fallback;
            double value;
            try { value = Convert.ToDouble(raw, CultureInfo.InvariantCulture); } catch { throw new BridgeException("INVALID_ARGUMENT", key + " must be an integer."); }
            if (Double.IsNaN(value) || Double.IsInfinity(value) || value != Math.Truncate(value) || value < min || value > max)
                throw new BridgeException("INVALID_ARGUMENT", key + " must be an integer between " + min + " and " + max + ".");
            return (int)value;
        }
        private static float Number(Dictionary<string, object> req, string key, double min, double max)
        {
            object raw; double value;
            if (!req.TryGetValue(key, out raw)) throw new BridgeException("INVALID_ARGUMENT", key + " is required.");
            try { value = Convert.ToDouble(raw, CultureInfo.InvariantCulture); } catch { throw new BridgeException("INVALID_ARGUMENT", key + " must be numeric."); }
            if (Double.IsNaN(value) || Double.IsInfinity(value) || value < min || value > max) throw new BridgeException("INVALID_ARGUMENT", key + " is out of range.");
            return (float)value;
        }
        private static string Tab(Dictionary<string, object> req)
        {
            string tab = Str(req, "tab", "Accelerometer", 40);
            if (!Tabs.Contains(tab)) throw new BridgeException("INVALID_ARGUMENT", "Unsupported Tools tab.");
            return Tabs.First(t => String.Equals(t, tab, StringComparison.OrdinalIgnoreCase));
        }
        // JavaScriptSerializer represents JSON arrays inside Dictionary<string,
        // object> as ArrayList, while native callers may provide object[].
        // Keep collection validation pure so it can be tested without guest input.
        internal static Keys[] ParseKeys(object raw)
        {
            IList keys = raw as IList;
            if (keys == null || keys.Count == 0 || keys.Count > 8)
                throw new BridgeException("INVALID_ARGUMENT", "keys must contain one to eight Windows Forms key names.");
            List<Keys> parsed = new List<Keys>();
            foreach (object key in keys)
            {
                if (!(key is string)) throw new BridgeException("INVALID_ARGUMENT", "Every key must be a Windows Forms key name string.");
                parsed.Add(ParseKey((string)key));
            }
            return parsed.ToArray();
        }
        [DllImport("user32.dll", EntryPoint = "MapVirtualKeyW", ExactSpelling = true)]
        private static extern uint MapVirtualKey(uint code, uint mapType);
        internal static short[] MapScanCodes(Keys[] keys)
        {
            // MAPVK_VK_TO_VSC_EX preserves E0/E1 prefixes in the high byte.
            // This API only translates codes; it does not inject host input.
            // The installed guest packet stores this complete 16-bit scan code.
            return keys.Select(key =>
            {
                uint scanCode = MapVirtualKey((uint)key, 4);
                if (scanCode == 0 || scanCode > UInt16.MaxValue)
                    throw new BridgeException("KEY_MAPPING_UNAVAILABLE", "Windows could not map the key to a scan code: " + key);
                return unchecked((short)scanCode);
            }).ToArray();
        }
        private static Keys ParseKey(string name)
        {
            if (name != null && name.Length == 1 && Char.IsDigit(name[0])) name = "D" + name;
            bool allowed = name != null && ((name.Length == 1 && Char.IsLetter(name[0])) ||
                (name.Length == 2 && name[0] == 'D' && Char.IsDigit(name[1])) ||
                new string[] { "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
                    "Enter", "Return", "Tab", "Escape", "Space", "Back", "Delete", "Home", "End", "PageUp", "PageDown",
                    "Left", "Right", "Up", "Down", "ShiftKey", "ControlKey", "Menu" }.Contains(name, StringComparer.OrdinalIgnoreCase));
            Keys key;
            if (!allowed || !System.Enum.TryParse<Keys>(name, true, out key) || !System.Enum.IsDefined(typeof(Keys), key))
                throw new BridgeException("INVALID_ARGUMENT", "Unknown Windows Forms key name: " + name);
            if (key == Keys.LWin || key == Keys.RWin || key == Keys.Apps || (int)key > 255 || key == Keys.None)
                throw new BridgeException("INVALID_ARGUMENT", "This key is not supported for emulator keyboard input.");
            return key;
        }
        private static object Rect(Rectangle rect) { return Map("x", rect.X, "y", rect.Y, "width", rect.Width, "height", rect.Height); }
        private static string Quote(string value)
        {
            if (value.IndexOf('"') >= 0 || value.IndexOf('\r') >= 0 || value.IndexOf('\n') >= 0) throw new BridgeException("INVALID_ARGUMENT", "A command argument contains invalid quoting.");
            // Windows argv parsing treats backslashes before a quote specially.
            // Embedded quotes are rejected; double any trailing backslashes.
            int trailing = value.Length - value.TrimEnd('\\').Length;
            return "\"" + value + new string('\\', trailing) + "\"";
        }
        private static string Hash(string value)
        {
            using (SHA256 hash = SHA256.Create()) return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-", "").Substring(0, 24);
        }
        private static bool IsAdmin() { return new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator); }
        private static bool IsRunning(string vmName)
        {
            Process[] matched = EmulatorProcessIdentity.Find(vmName);
            try { return matched.Length > 0; }
            finally { foreach (Process process in matched) process.Dispose(); }
        }

        private static string ChooseSdk(string configured, bool optional)
        {
            if (configured != null)
            {
                string full = Path.GetFullPath(configured);
                if (!SdkValid(full)) throw new BridgeException("SDK_NOT_FOUND", "The configured SDK directory does not contain XDE and its automation assemblies.");
                return full;
            }
            List<Dictionary<string, object>> sdks = DiscoverSdks();
            if (sdks.Count > 0) return (string)sdks[0]["directory"];
            if (optional) return null;
            throw new BridgeException("SDK_NOT_FOUND", "Install Windows Phone 8.1 Emulator or configure the trusted SDK directory.");
        }
        private static bool SdkValid(string path)
        {
            return new string[] { "XDE.exe", "Microsoft.Xde.Common.dll", "Microsoft.Xde.Interface.dll" }.All(f => File.Exists(Path.Combine(path, f)));
        }
        private static List<Dictionary<string, object>> DiscoverSdks()
        {
            List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
            string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft XDE");
            if (Directory.Exists(root)) foreach (string path in Directory.GetDirectories(root).OrderByDescending(p => p.EndsWith("8.1") ? "zz" : p))
                if (SdkValid(path)) result.Add(Map("directory", path, "version", FileVersionInfo.GetVersionInfo(Path.Combine(path, "XDE.exe")).FileVersion));
            return result;
        }
        private static List<Dictionary<string, object>> DiscoverVms()
        {
            List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
            try
            {
                ManagementScope scope = new ManagementScope(@"\\.\root\virtualization\v2");
                using (ManagementObjectSearcher search = new ManagementObjectSearcher(scope, new ObjectQuery("SELECT * FROM Msvm_ComputerSystem"), new EnumerationOptions { Timeout = TimeSpan.FromSeconds(4) }))
                    foreach (ManagementObject vm in search.Get())
                    {
                        Guid id; if (!Guid.TryParse(Convert.ToString(vm["Name"]), out id)) continue;
                        List<string> disks = new List<string>();
                        try
                        {
                            foreach (ManagementObject settings in vm.GetRelated("Msvm_VirtualSystemSettingData"))
                            {
                                if (Convert.ToString(settings["VirtualSystemType"]) != "Microsoft:Hyper-V:System:Realized") continue;
                                foreach (ManagementObject disk in settings.GetRelated("Msvm_StorageAllocationSettingData"))
                                {
                                    string[] resources = disk["HostResource"] as string[];
                                    if (resources != null) disks.AddRange(resources.Where(p => p.EndsWith(".vhd", StringComparison.OrdinalIgnoreCase) || p.EndsWith(".vhdx", StringComparison.OrdinalIgnoreCase)));
                                }
                            }
                        }
                        catch { }
                        result.Add(Map("name", Convert.ToString(vm["ElementName"]), "id", id.ToString(), "enabledState", Convert.ToInt32(vm["EnabledState"]), "vhdPaths", disks.Distinct().ToList()));
                    }
            }
            catch (Exception ex) { result.Add(Map("available", false, "error", "Hyper-V inventory unavailable: " + ex.Message)); }
            return result;
        }
        private static Dictionary<string, object> VmInfo(string vmName)
        {
            return DiscoverVms().FirstOrDefault(v => v.ContainsKey("name") && String.Equals((string)v["name"], vmName, StringComparison.OrdinalIgnoreCase)) ?? Map("name", vmName, "discovered", false);
        }
        private static List<Dictionary<string, object>> UnsafeAdapters()
        {
            List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
            using (ManagementObjectSearcher search = new ManagementObjectSearcher("SELECT * FROM Win32_NetworkAdapterConfiguration WHERE IPEnabled=True"))
            {
                search.Options.Timeout = TimeSpan.FromSeconds(5);
                foreach (ManagementObject adapter in search.Get())
                {
                    bool missingMac = String.IsNullOrEmpty(adapter["MACAddress"] as string), missingIp = adapter["IPAddress"] == null;
                    if (missingMac || missingIp) result.Add(Map("description", Convert.ToString(adapter["Description"]), "missingMac", missingMac, "missingIp", missingIp));
                }
            }
            return result;
        }
        private static void RequireSafeAdapters()
        {
            List<Dictionary<string, object>> unsafeAdapters = UnsafeAdapters();
            if (unsafeAdapters.Count > 0) throw new BridgeException("HOST_ADAPTER_INCOMPATIBLE", "XDE 8.1 can crash while inspecting active adapters with missing MAC/IP data.", Map("unsafeAdapters", unsafeAdapters, "manageTailscaleRequiresExplicitOptIn", true));
        }
        private static Dictionary<string, object> NetworkInfo()
        {
            List<Dictionary<string, object>> unsafeAdapters;
            try { unsafeAdapters = UnsafeAdapters(); }
            catch (Exception ex) { return Map("available", false, "error", ex.Message, "tailscale", TailscaleInfo()); }
            return Map("unsafeAdapters", unsafeAdapters, "tailscale", TailscaleInfo());
        }
        private static string TailscalePath()
        {
            foreach (Environment.SpecialFolder folder in new Environment.SpecialFolder[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
            {
                string file = Path.Combine(Environment.GetFolderPath(folder), "Tailscale", "tailscale.exe");
                if (File.Exists(file)) return file;
            }
            // In a 32-bit process ProgramFiles resolves x86; the native install commonly lives here.
            string native = Environment.GetEnvironmentVariable("ProgramW6432");
            if (!String.IsNullOrEmpty(native)) { string path = Path.Combine(native, "Tailscale", "tailscale.exe"); if (File.Exists(path)) return path; }
            return null;
        }
        private static Dictionary<string, object> TailscaleInfo()
        {
            string serviceState;
            try { using (ServiceController service = new ServiceController("Tailscale")) serviceState = service.Status.ToString(); }
            catch { return Map("installed", false); }
            Dictionary<string, object> result = Map("installed", true, "serviceStatus", serviceState);
            string cli = TailscalePath();
            if (cli == null || serviceState != "Running") return result;
            try
            {
                Dictionary<string, object> status = Json.Deserialize<Dictionary<string, object>>(RunCli(cli, "status --json", 5000));
                object value; result["backendState"] = status.TryGetValue("BackendState", out value) ? value : null;
                Dictionary<string, object> self = status.TryGetValue("Self", out value) ? value as Dictionary<string, object> : null;
                result["selfOnline"] = self != null && self.TryGetValue("Online", out value) && Convert.ToBoolean(value);
            }
            catch (Exception ex) { result["error"] = ex.Message; }
            return result;
        }
        internal static Dictionary<string, object> RestoreTailscale(string originalBackend, bool requireOnline)
        {
            List<string> errors = new List<string>();
            try
            {
                using (ServiceController service = new ServiceController("Tailscale"))
                {
                    service.Refresh();
                    if (service.Status == ServiceControllerStatus.StopPending) service.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(10));
                    service.Refresh();
                    if (service.Status == ServiceControllerStatus.Stopped) service.Start();
                    service.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(10));
                }
            }
            catch (Exception ex) { errors.Add("Service: " + ex.Message); }
            // Starting the service preserves WantRunning=false for a user who was
            // disconnected before the transaction. Never connect such a user.
            if (originalBackend == "Running")
            {
                string cli = TailscalePath();
                if (cli == null) errors.Add("The Tailscale CLI was not found.");
                else { try { RunCli(cli, "up --timeout=20s", 23000); } catch (Exception ex) { errors.Add("Reconnect: " + ex.Message); } }
            }
            Dictionary<string, object> state = TailscaleInfo();
            DateTime until = DateTime.UtcNow.AddSeconds(8);
            while ((!state.ContainsKey("backendState") || Convert.ToString(state["backendState"]) != originalBackend ||
                (requireOnline && (!state.ContainsKey("selfOnline") || !Convert.ToBoolean(state["selfOnline"])))) && DateTime.UtcNow < until)
            { Thread.Sleep(500); state = TailscaleInfo(); }
            bool restored = state.ContainsKey("serviceStatus") && (string)state["serviceStatus"] == "Running" &&
                state.ContainsKey("backendState") && Convert.ToString(state["backendState"]) == originalBackend &&
                (!requireOnline || (state.ContainsKey("selfOnline") && Convert.ToBoolean(state["selfOnline"])));
            return Map("restored", restored, "originalBackendState", originalBackend, "previouslyOnline", requireOnline, "tailscale", state, "errors", errors);
        }
        private static string RunCli(string file, string arguments, int timeout)
        {
            ProcessStartInfo info = new ProcessStartInfo(file, arguments) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
            using (Process process = Process.Start(info))
            {
                Task<string> output = Task.Factory.StartNew(() => process.StandardOutput.ReadToEnd());
                Task<string> error = Task.Factory.StartNew(() => process.StandardError.ReadToEnd());
                if (!process.WaitForExit(timeout)) { try { process.Kill(); } catch { } throw new BridgeException("CLI_TIMEOUT", "The Tailscale CLI did not finish in time."); }
                if (!Task.WaitAll(new Task[] { output, error }, 1000)) throw new BridgeException("CLI_TIMEOUT", "The Tailscale CLI output did not finish.");
                if (process.ExitCode != 0) throw new BridgeException("CLI_FAILED", "The Tailscale CLI returned an error: " + error.Result.Trim());
                return output.Result;
            }
        }
        internal static string RecoveryPath(string id)
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WindowsPhoneMcp", "recovery");
            Directory.CreateDirectory(dir); return Path.Combine(dir, id + ".json");
        }
        private static int WatchdogMain(string[] args)
        {
            Guid id; int parentId, seconds;
            if (args.Length != 5 || !Guid.TryParseExact(args[1], "N", out id) || !Int32.TryParse(args[2], out parentId) || parentId <= 0 || !Int32.TryParse(args[3], out seconds) || seconds < 30 || seconds > 120 || !new string[] { "running", "running-online", "stopped" }.Contains(args[4])) return 2;
            bool armedForRestore = false;
            bool serviceMutexHeld = false;
            string originalBackend = args[4] == "stopped" ? "Stopped" : "Running";
            bool requireOnline = args[4] == "running-online";
            Mutex serviceMutex = new Mutex(false, "Local\\WindowsPhoneMcpTailscaleTransaction");
            try
            {
                try { serviceMutexHeld = serviceMutex.WaitOne(0); } catch (AbandonedMutexException) { serviceMutexHeld = true; }
                if (!serviceMutexHeld) return 3; // Another VM's network transaction is active.
                using (EventWaitHandle done = EventWaitHandle.OpenExisting("Local\\WindowsPhoneMcpRestore_" + args[1]))
                using (EventWaitHandle armed = EventWaitHandle.OpenExisting("Local\\WindowsPhoneMcpRestoreArmed_" + args[1]))
                {
                    using (Process parent = Process.GetProcessById(parentId))
                    {
                        // Bind the original process before arming; a later PID reuse
                        // must not make a dead parent look alive.
                        IntPtr parentHandle = parent.Handle;
                        armedForRestore = true; armed.Set();
                        DateTime until = DateTime.UtcNow.AddSeconds(seconds);
                        while (DateTime.UtcNow < until)
                        {
                            if (done.WaitOne(250)) return 0;
                            if (parent.HasExited) break;
                        }
                    }
                    File.WriteAllText(RecoveryPath(args[1]), Json.Serialize(Map("watchdogRestoration", RestoreTailscale(originalBackend, requireOnline), "timeUtc", DateTime.UtcNow.ToString("o"))));
                }
                return 0;
            }
            catch (Exception ex)
            {
                // Restore only after the parent was permitted to stop the service.
                if (armedForRestore) try { File.WriteAllText(RecoveryPath(args[1]), Json.Serialize(Map("watchdogError", ex.Message, "watchdogRestoration", RestoreTailscale(originalBackend, requireOnline)))); } catch { }
                return 1;
            }
            finally { if (serviceMutexHeld) serviceMutex.ReleaseMutex(); serviceMutex.Dispose(); }
        }
    }
}
