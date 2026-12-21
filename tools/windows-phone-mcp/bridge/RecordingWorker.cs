// Persistent recording companion: QPC-timed guest input and scoped mouse observations.
// It deliberately does not capture video, observe keyboard input, or change networking.
using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Management;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace WindowsPhoneMcp
{
    internal static class RecordingWorker
    {
        internal static int Run()
        {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            TextWriter output = Console.Out;
            Console.SetOut(TextWriter.Null);
            using (Session session = new Session(output)) return session.Run();
        }

        private sealed class Session : IDisposable
        {
            private readonly TextWriter output;
            private readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 2 * 1024 * 1024, RecursionLimit = 32 };
            private readonly BlockingCollection<Dictionary<string, object>> commands = new BlockingCollection<Dictionary<string, object>>(256);
            private readonly ConcurrentQueue<Dictionary<string, object>> outputQueue = new ConcurrentQueue<Dictionary<string, object>>();
            private readonly AutoResetEvent outputReady = new AutoResetEvent(false);
            private readonly ManualResetEvent stop = new ManualResetEvent(false);
            private readonly object outputGate = new object();
            private readonly object stateGate = new object();
            private Thread readerThread, writerThread, actionThread, monitorThread;
            private volatile bool writerFinishing, outputBroken, initialized, clockStarted;
            private Vendor vendor;
            private TouchSender touchSender;
            private object inputPipe;
            private Mutex lease;
            private bool leaseHeld;
            private string vmName, stopReason = "requested", stopRequestId;
            private int actionBusy, dispatchCounter, pendingOutput, eventsDropped, releasedTouches, contactCounter;
            private long sequence, originQpc, durationDeadlineQpc, setupDeadlineQpc;
            private int maxDurationMs = 60000;
            private bool manualEnabled = true;
            private NativeTarget target;
            private object manualInputPrivilege;
            private IntPtr emulatorProcessHandle;
            private ManualMouseObserver mouse;
            private Contact activeContact;
            private readonly List<KeyContact> activeKeys = new List<KeyContact>();
            private readonly Dictionary<string, Process> trackedProcesses = new Dictionary<string, Process>();
            private readonly List<object> trackedProcessResults = new List<object>();
            private bool cleanupTimedOut;

            internal Session(TextWriter output) { this.output = output; }

            internal int Run()
            {
                UsePhysicalCoordinates();
                writerThread = new Thread(WriteLoop) { IsBackground = true, Name = "Emulator recording JSONL" };
                readerThread = new Thread(ReadLoop) { IsBackground = true, Name = "Emulator recording commands" };
                writerThread.Start(); readerThread.Start();
                try
                {
                    while (!stop.WaitOne(0))
                    {
                        Dictionary<string, object> command;
                        if (commands.TryTake(out command, 100)) ProcessCommand(command);
                    }
                }
                catch (Exception ex)
                {
                    Event("worker_error", Program.Map("error", Error(Program.Unwrap(ex))));
                    RequestStop("worker_error");
                }
                finally { Finish(); }
                return outputBroken ? 1 : 0;
            }

            private void ReadLoop()
            {
                JavaScriptSerializer parser = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024, RecursionLimit = 32 };
                try
                {
                    string line;
                    while ((line = Console.In.ReadLine()) != null)
                    {
                        if (line.Length == 0) continue;
                        Dictionary<string, object> request;
                        try
                        {
                            if (line.Length > 1024 * 1024) throw new BridgeException("INVALID_REQUEST", "The command is too large.");
                            request = parser.Deserialize<Dictionary<string, object>>(line);
                            if (request == null) throw new BridgeException("INVALID_REQUEST", "Expected a JSON object.");
                        }
                        catch (Exception ex)
                        {
                            Response(null, null, new BridgeException("INVALID_REQUEST", "Expected one JSON command object per line.", Program.Unwrap(ex).Message));
                            continue;
                        }
                        commands.Add(request);
                        if (stop.WaitOne(0)) return;
                    }
                    commands.Add(Program.Map("command", "__eof"));
                }
                catch (Exception) { RequestStop("stdin_closed"); }
            }

            private void ProcessCommand(Dictionary<string, object> request)
            {
                string id = null;
                try
                {
                    string command = StringArg(request, "command", null, 40);
                    if (command == "__eof") { RequestStop("eof"); return; }
                    id = StringArg(request, "id", null, 100);
                    if (id == null) throw new BridgeException("INVALID_REQUEST", "A string id is required.");
                    if (command == "clock") { Response(id, Clock(), null); return; }
                    if (command == "init") { Response(id, Initialize(request), null); return; }
                    if (command == "stop")
                    {
                        stopRequestId = id; RequestStop("requested"); return;
                    }
                    if (!initialized) throw new BridgeException("NOT_INITIALIZED", "Send init before recording commands.");
                    if (command == "telemetry") { Response(id, Telemetry(), null); return; }
                    if (command == "start_clock") { Response(id, StartClock(request), null); return; }
                    if (command == "track_process") { Response(id, TrackProcess(request), null); return; }
                    if (command == "action")
                    {
                        if (!clockStarted) throw new BridgeException("NOT_RECORDING", "Send start_clock before an action.");
                        if (Interlocked.CompareExchange(ref actionBusy, 1, 0) != 0) throw new BridgeException("BUSY", "A scripted action is already running.");
                        try
                        {
                            ActionPlan plan = ParseAction(request);
                            actionThread = new Thread(delegate() { ExecuteAction(id, plan); }) { IsBackground = true, Name = "Emulator scripted gesture" };
                            actionThread.Start();
                        }
                        catch { Interlocked.Exchange(ref actionBusy, 0); throw; }
                        return;
                    }
                    throw new BridgeException("INVALID_COMMAND", "Unknown recording command: " + command);
                }
                catch (Exception ex) { Response(id, null, Program.Unwrap(ex)); }
            }

            private object Initialize(Dictionary<string, object> request)
            {
                if (initialized) throw new BridgeException("ALREADY_INITIALIZED", "This worker already owns a recording session.");
                vmName = StringArg(request, "vmName", "Windows Phone 8.1", 200);
                maxDurationMs = IntArg(request, "maxDurationMs", 60000, 1000, 180000);
                manualEnabled = BoolArg(request, "manual", true);
                string sdk = StringArg(request, "sdkDirectory", null, 1024);
                if (sdk == null) sdk = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft XDE", "8.1");
                sdk = Path.GetFullPath(sdk);
                if (!File.Exists(Path.Combine(sdk, "Microsoft.Xde.Interface.dll")) || !File.Exists(Path.Combine(sdk, "Microsoft.Xde.Common.dll")))
                    throw new BridgeException("SDK_NOT_FOUND", "The recording worker requires the installed Windows Phone 8.1 automation assemblies.");
                Process[] candidates = EmulatorProcessIdentity.Find(vmName);
                if (candidates.Length != 1)
                {
                    foreach (Process candidate in candidates) candidate.Dispose();
                    throw new BridgeException("EMULATOR_NOT_RUNNING", "Exactly one running emulator with that VM name is required.");
                }
                try
                {
                    lease = new Mutex(false, "Local\\WindowsPhoneMcp_" + Hash(vmName));
                    try { leaseHeld = lease.WaitOne(0); } catch (AbandonedMutexException) { leaseHeld = true; }
                    if (!leaseHeld) throw new BridgeException("BUSY", "The emulator is already in use by another MCP operation or recording.");
                    // Process.Handle asks for broad access and fails when the
                    // emulator is elevated. Identity monitoring only needs wait
                    // and limited-query rights; it never controls the process.
                    emulatorProcessHandle = OpenProcess(0x00100000 | 0x00001000, false, candidates[0].Id);
                    if (emulatorProcessHandle == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                    TokenObservation workerToken = ObserveToken(GetCurrentProcess()), emulatorToken = ObserveToken(emulatorProcessHandle);
                    bool privilegeMismatch = ManualInputPrivilegeMismatch(workerToken.IntegrityRid, emulatorToken.IntegrityRid, workerToken.UiAccess == true);
                    manualInputPrivilege = Program.Map("source", "windows_process_token", "workerIntegrityRid", workerToken.IntegrityRid < 0 ? (int?)null : workerToken.IntegrityRid,
                        "emulatorIntegrityRid", emulatorToken.IntegrityRid < 0 ? (int?)null : emulatorToken.IntegrityRid, "workerUiAccess", workerToken.UiAccess,
                        "comparisonKnown", workerToken.IntegrityRid >= 0 && emulatorToken.IntegrityRid >= 0, "privilegeMismatch", privilegeMismatch,
                        "workerTokenError", workerToken.Error, "emulatorTokenError", emulatorToken.Error,
                        "explanation", "Manual mouse observation requires compatible host input privileges. This check does not confirm callback delivery or guest input processing.");
                    if (manualEnabled && privilegeMismatch)
                        throw new BridgeException("MANUAL_INPUT_PRIVILEGE_MISMATCH", "The emulator is running at a higher Windows privilege level than this recorder. Start the navigation recorder as administrator, or use an emulator running at the recorder's privilege level. Scripted SDK input with manual observation disabled remains available.", manualInputPrivilege);
                    vendor = new Vendor(sdk, vmName, DateTime.UtcNow.AddMilliseconds(maxDurationMs + 150000));
                    if (!Convert.ToBoolean(vendor.Get("IsShellReady"))) throw new BridgeException("EMULATOR_NOT_READY", "Wait for Windows Phone to finish starting.");
                    string orientation = Convert.ToString(vendor.Get("DisplayOrientation"));
                    if (orientation != "Portrait") throw new BridgeException("RECORDING_GEOMETRY_UNSUPPORTED", "Recording currently requires Portrait orientation.");
                    int nativeWidth, nativeHeight;
                    using (MemoryStream bytes = new MemoryStream(vendor.Capture())) using (Image image = Image.FromStream(bytes))
                    { nativeWidth = image.Width; nativeHeight = image.Height; }
                    Rectangle sdkMain = (Rectangle)vendor.Get("MainWindowBounds");
                    Rectangle display = (Rectangle)vendor.Get("DisplayWindowBounds");
                    if (DpiMode() != "per-monitor") throw new BridgeException("RECORDING_DPI_UNAVAILABLE", "The worker could not establish per-monitor-aware physical coordinates.");
                    Rectangle physicalMain = GetRect(candidates[0].MainWindowHandle);
                    if (physicalMain != sdkMain)
                        throw new BridgeException("RECORDING_DPI_MISMATCH", "SDK window bounds and physical window bounds differ. Use a native-size emulator on a consistent-DPI display before recording.", Program.Map("sdkMainBounds", Rect(sdkMain), "physicalMainBounds", Rect(physicalMain)));
                    if (display.Width != nativeWidth || display.Height != nativeHeight)
                        throw new BridgeException("RECORDING_GEOMETRY_UNSUPPORTED", "Recording currently requires a native 1:1 display without zoom scaling.", Program.Map("displayBounds", Rect(display), "nativeWidth", nativeWidth, "nativeHeight", nativeHeight));
                    Rectangle clientBounds = ClientScreenRect(candidates[0].MainWindowHandle);
                    if (!clientBounds.Contains(display)) throw new BridgeException("RECORDING_GEOMETRY_UNSUPPORTED", "The phone display must lie inside the emulator capture bounds.");
                    target = new NativeTarget {
                        VmName = vmName, StartupMemory = ObserveStartupMemory(vmName),
                        Pid = candidates[0].Id, MainHwnd = candidates[0].MainWindowHandle,
                        MainBounds = physicalMain, DisplayBounds = display, ClientBounds = clientBounds,
                        NativeWidth = nativeWidth, NativeHeight = nativeHeight,
                        ZoomPercent = Convert.ToInt32(vendor.Get("ScreenZoomPercent")), Orientation = orientation
                    };
                    target.DisplayHwnd = FindDisplayWindow(target.Pid, display, target.MainHwnd);
                    inputPipe = vendor.Get("InputPipe");
                    if (inputPipe == null || !Convert.ToBoolean(vendor.Get(inputPipe, "Connected")))
                        throw new BridgeException("INPUT_NOT_READY", "The guest input pipe is not connected.");
                    touchSender = new TouchSender(vendor, inputPipe);
                    initialized = true;
                    setupDeadlineQpc = Now() + MillisecondsToTicks(30000);
                    monitorThread = new Thread(MonitorLoop) { IsBackground = true, Name = "Emulator recording geometry" };
                    monitorThread.Start();
                    return Program.Map("clock", Clock(), "target", target.Metadata(), "readiness", vendor.Readiness(),
                        "toolsTab", vendor.Tab, "manual", manualEnabled, "manualInputPrivilege", manualInputPrivilege, "maxDurationMs", maxDurationMs,
                        "setupTimeoutMs", 30000, "coordinateSpace", "portrait-device-pixels");
                }
                catch
                {
                    initialized = false;
                    if (monitorThread != null) RequestStop("initialization_failed");
                    if (vendor != null) { vendor.Dispose(); vendor = null; }
                    if (leaseHeld) { lease.ReleaseMutex(); leaseHeld = false; }
                    if (lease != null) { lease.Dispose(); lease = null; }
                    if (emulatorProcessHandle != IntPtr.Zero) { CloseHandle(emulatorProcessHandle); emulatorProcessHandle = IntPtr.Zero; }
                    throw;
                }
                finally { foreach (Process candidate in candidates) candidate.Dispose(); }
            }

            private object StartClock(Dictionary<string, object> request)
            {
                if (clockStarted) throw new BridgeException("ALREADY_RECORDING", "The recording clock has already started.");
                CheckGeometry();
                long now = Now();
                string raw = StringArg(request, "originQpcTicks", null, 40);
                long origin;
                if (raw == null) origin = now;
                else if (!Int64.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out origin) || origin <= 0)
                    throw new BridgeException("INVALID_ARGUMENT", "originQpcTicks must be a positive decimal integer string.");
                if (Math.Abs(TicksToMilliseconds(origin - now)) > 120000)
                    throw new BridgeException("INVALID_ARGUMENT", "originQpcTicks must be within two minutes of the current QPC clock.");
                Interlocked.Exchange(ref originQpc, origin);
                durationDeadlineQpc = now + MillisecondsToTicks(maxDurationMs);
                clockStarted = true;
                if (manualEnabled)
                {
                    mouse = new ManualMouseObserver(target, OnMouseObservation, RequestStop);
                    mouse.Start();
                }
                Event("clock_started", Program.Map("clock", Clock(), "manual", manualEnabled, "manualInputPrivilege", manualInputPrivilege, "manualObserver", mouse == null ? null : mouse.Health()));
                return Program.Map("clock", Clock(), "manual", manualEnabled, "manualInputPrivilege", manualInputPrivilege, "manualObserver", mouse == null ? null : mouse.Health(), "deadlineQpcTicks", durationDeadlineQpc.ToString(CultureInfo.InvariantCulture));
            }

            private ActionPlan ParseAction(Dictionary<string, object> request)
            {
                ActionPlan plan = new ActionPlan();
                plan.Kind = StringArg(request, "action", null, 40);
                object scheduled;
                plan.StartQpc = request.TryGetValue("atMs", out scheduled)
                    ? Interlocked.Read(ref originQpc) + MillisecondsToTicks(NumberArg(request, "atMs", 0, 0, 240000))
                    : Now();
                if (plan.StartQpc > durationDeadlineQpc) throw new BridgeException("INVALID_ARGUMENT", "The action starts after the recording duration limit.");
                if (plan.Kind == "tap")
                {
                    plan.X = IntArg(request, "x", -1, 0, target.NativeWidth - 1);
                    plan.Y = IntArg(request, "y", -1, 0, target.NativeHeight - 1);
                    plan.HoldMs = IntArg(request, "holdMs", 80, 1, 10000);
                }
                else if (plan.Kind == "touchPath")
                {
                    object raw; IList points = request.TryGetValue("points", out raw) ? raw as IList : null;
                    if (points == null || points.Count < 2 || points.Count > 2000)
                        throw new BridgeException("INVALID_ARGUMENT", "touchPath requires between 2 and 2000 timed points.");
                    plan.Points = new List<TimedPoint>();
                    double previous = -1;
                    foreach (object item in points)
                    {
                        Dictionary<string, object> point = item as Dictionary<string, object>;
                        if (point == null) throw new BridgeException("INVALID_ARGUMENT", "Every touch point must be an object.");
                        double pointMs = NumberArg(point, "atMs", -1, 0, 30000);
                        if (pointMs <= previous || (previous < 0 && pointMs != 0))
                            throw new BridgeException("INVALID_ARGUMENT", "Touch point atMs values must start at zero and increase strictly.");
                        plan.Points.Add(new TimedPoint { X = IntArg(point, "x", -1, 0, target.NativeWidth - 1), Y = IntArg(point, "y", -1, 0, target.NativeHeight - 1), AtMs = pointMs });
                        previous = pointMs;
                    }
                }
                else if (plan.Kind == "button")
                    plan.Button = vendor.Enum("SkinButtonType", StringArg(request, "button", null, 40));
                else if (plan.Kind == "text")
                    plan.Text = StringArg(request, "text", null, 10000, true) ?? throwInvalidText();
                else if (plan.Kind == "key")
                {
                    object raw; request.TryGetValue("keys", out raw); plan.Keys = Program.ParseKeys(raw); plan.ScanCodes = Program.MapScanCodes(plan.Keys);
                    plan.HoldMs = IntArg(request, "holdMs", 40, 1, 1000);
                }
                else throw new BridgeException("INVALID_ARGUMENT", "Unsupported recording action: " + plan.Kind);
                if (plan.Kind == "tap" || plan.Kind == "touchPath")
                {
                    object contact;
                    if (request.TryGetValue("contactId", out contact)) plan.ContactId = (short)IntArg(request, "contactId", -1, 1, 30000);
                }
                return plan;
            }
            private static string throwInvalidText() { throw new BridgeException("INVALID_ARGUMENT", "text is required."); }

            private object TrackProcess(Dictionary<string, object> request)
            {
                string role = StringArg(request, "role", null, 20);
                if (role != "capture" && role != "clock") throw new BridgeException("INVALID_ARGUMENT", "Only capture or clock helper processes may be tracked.");
                if (trackedProcesses.ContainsKey(role)) throw new BridgeException("ALREADY_TRACKED", "A helper is already tracked for that role.");
                int pid = IntArg(request, "pid", -1, 5, Int32.MaxValue);
                int self = Process.GetCurrentProcess().Id;
                int parent = ParentProcessId(self);
                if (pid == self || pid == parent || pid == target.Pid || ParentProcessId(pid) != parent)
                    throw new BridgeException("INVALID_TRACKED_PROCESS", "Only recording helpers created by this worker's MCP parent may be tracked.");
                Process process = null;
                try
                {
                    process = Process.GetProcessById(pid);
                    IntPtr boundHandle = process.Handle; // Hold the actual process, not a reusable PID.
                    StringBuilder image = new StringBuilder(32768); uint length = (uint)image.Capacity;
                    if (!QueryFullProcessImageName(boundHandle, 0, image, ref length)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                    string filename = Path.GetFileName(image.ToString());
                    bool expected = role == "capture" ? filename.StartsWith("ffmpeg", StringComparison.OrdinalIgnoreCase) && filename.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) : filename.Equals("WgcClockObserver.exe", StringComparison.OrdinalIgnoreCase);
                    if (!expected) throw new BridgeException("INVALID_TRACKED_PROCESS", "The process executable does not match the requested recording helper role.");
                    if (process.HasExited) { process.Dispose(); return Program.Map("role", role, "pid", pid, "alreadyExited", true); }
                    trackedProcesses.Add(role, process); process = null;
                    return Program.Map("role", role, "pid", pid, "tracked", true, "boundProcessHandle", true, "shutdownGraceMs", 5000);
                }
                catch (ArgumentException) { throw new BridgeException("INVALID_TRACKED_PROCESS", "The helper process has already exited."); }
                finally { if (process != null) process.Dispose(); }
            }

            private void ExecuteAction(string id, ActionPlan plan)
            {
                UsePhysicalCoordinates();
                object result = null; Exception failure = null;
                try
                {
                    using (Scheduler scheduler = new Scheduler(stop))
                    {
                        scheduler.WaitUntil(plan.StartQpc);
                        Event("action_begin", Program.Map("actionId", id, "action", plan.Kind, "requestedQpcTicks", TickString(plan.StartQpc), "actualQpcTicks", TickString(Now()), "source", "vendor_guest_input", "guestDeliveryConfirmed", false, "scheduler", scheduler.Name));
                        if (plan.Kind == "tap" || plan.Kind == "touchPath") RunTouch(id, plan, scheduler);
                        else if (plan.Kind == "button") Dispatch(id, "button", "press", plan.StartQpc, Program.Map("button", plan.Button.ToString()), delegate { vendor.Call("PressSkinButton", plan.Button); }, false);
                        else if (plan.Kind == "text") Dispatch(id, "text", "text", plan.StartQpc, Program.Map("characters", plan.Text.Length), delegate { vendor.Invoke(inputPipe, "SendText", plan.Text); }, false);
                        else if (plan.Kind == "key") RunKeys(id, plan, scheduler);
                        result = Program.Map("action", plan.Kind, "completed", true, "clock", Clock());
                    }
                }
                catch (Exception ex) { failure = Program.Unwrap(ex); }
                finally
                {
                    Event("action_end", Program.Map("actionId", id, "action", plan.Kind, "actualQpcTicks", TickString(Now()), "ok", failure == null, "error", failure == null ? null : Error(failure), "source", "vendor_guest_input", "guestDeliveryConfirmed", false));
                    Interlocked.Exchange(ref actionBusy, 0);
                    Response(id, result, failure);
                }
            }

            private void RunTouch(string id, ActionPlan plan, Scheduler scheduler)
            {
                short contactId = plan.ContactId != 0 ? plan.ContactId : (short)(Interlocked.Increment(ref contactCounter) % 30000 + 1);
                TimedPoint first = plan.Kind == "tap" ? new TimedPoint { X = plan.X, Y = plan.Y, AtMs = 0 } : plan.Points[0];
                Contact contact = new Contact { Id = contactId, X = first.X, Y = first.Y, ActionId = id };
                lock (stateGate) activeContact = contact;
                try
                {
                    SendContact(contact, "down", 9, plan.StartQpc, false);
                    if (plan.Kind == "tap")
                    {
                        foreach (int at in TouchHoldTiming.Updates(plan.HoldMs))
                        {
                            long requested = plan.StartQpc + MillisecondsToTicks(at);
                            scheduler.WaitUntil(requested);
                            SendContact(contact, "move", 10, requested, false);
                        }
                        scheduler.WaitUntil(plan.StartQpc + MillisecondsToTicks(plan.HoldMs));
                    }
                    else for (int i = 1; i < plan.Points.Count; i++)
                    {
                        TimedPoint point = plan.Points[i]; long requested = plan.StartQpc + MillisecondsToTicks(point.AtMs);
                        scheduler.WaitUntil(requested);
                        lock (stateGate) { contact.X = point.X; contact.Y = point.Y; }
                        SendContact(contact, "move", 10, requested, false);
                    }
                    long upAt = plan.StartQpc + MillisecondsToTicks(plan.Kind == "tap" ? plan.HoldMs : plan.Points[plan.Points.Count - 1].AtMs);
                    SendContact(contact, "up", 4, upAt, false);
                    lock (stateGate) if (activeContact == contact) activeContact = null;
                    Interlocked.Increment(ref releasedTouches);
                }
                finally
                {
                    bool remains; lock (stateGate) remains = activeContact == contact;
                    if (remains)
                    {
                        try
                        {
                            SendContact(contact, "up", 4, Now(), true);
                            lock (stateGate) if (activeContact == contact) activeContact = null;
                            Interlocked.Increment(ref releasedTouches);
                        }
                        catch (Exception ex) { Event("release_failed", Program.Map("actionId", id, "contactId", contact.Id, "error", Error(Program.Unwrap(ex)), "source", "vendor_guest_input", "guestDeliveryConfirmed", false)); }
                    }
                }
            }

            private void SendContact(Contact contact, string phase, int flags, long requested, bool cleanup)
            {
                int x, y; lock (stateGate) { x = contact.X; y = contact.Y; }
                Dictionary<string, object> data = Program.Map("contactId", contact.Id, "x", x, "y", y, "flags", flags);
                Dispatch(contact.ActionId, "touch", phase, requested, data, delegate
                {
                    if (cleanup) vendor.ReleaseTouch(x, y, contact.Id);
                    else data["packetTimestampMs"] = touchSender.Send(x, y, flags, contact.Id);
                }, cleanup);
            }

            private void RunKeys(string id, ActionPlan plan, Scheduler scheduler)
            {
                List<KeyContact> contacts = plan.Keys.Select((key, i) => new KeyContact { Key = key, Scan = plan.ScanCodes[i], ActionId = id }).ToList();
                bool holdCompleted = false;
                long plannedRelease = plan.StartQpc + MillisecondsToTicks(plan.HoldMs);
                try
                {
                    foreach (KeyContact key in contacts)
                    {
                        lock (stateGate) activeKeys.Add(key);
                        SendKey(key, true, plan.StartQpc, false);
                    }
                    scheduler.WaitUntil(plannedRelease); holdCompleted = true;
                }
                finally
                {
                    for (int i = contacts.Count - 1; i >= 0; i--)
                    {
                        KeyContact key = contacts[i]; bool remains;
                        lock (stateGate) remains = activeKeys.Contains(key);
                        if (!remains) continue;
                        try { SendKey(key, false, holdCompleted ? plannedRelease : Now(), true); lock (stateGate) activeKeys.Remove(key); }
                        catch (Exception ex) { Event("release_failed", Program.Map("actionId", id, "key", key.Key.ToString(), "error", Error(Program.Unwrap(ex)), "source", "vendor_guest_input", "guestDeliveryConfirmed", false)); }
                    }
                }
                lock (stateGate) if (contacts.Any(k => activeKeys.Contains(k)))
                    throw new BridgeException("INPUT_RELEASE_FAILED", "One or more key releases could not be verified.");
            }
            private void SendKey(KeyContact key, bool down, long requested, bool cleanup)
            {
                Dispatch(key.ActionId, "key", down ? "key_down" : "key_up", requested,
                    Program.Map("key", key.Key.ToString(), "scanCode", "0x" + ((ushort)key.Scan).ToString("X4")),
                    delegate { vendor.KeyEvent(inputPipe, key.Scan, key.Key, down, cleanup); }, cleanup);
            }

            private void Dispatch(string actionId, string kind, string phase, long requested, Dictionary<string, object> data, Action send, bool cleanup)
            {
                if (!cleanup && stop.WaitOne(0)) throw new BridgeException("CANCELED", "Recording stopped before the input packet was dispatched.");
                int dispatchId = Interlocked.Increment(ref dispatchCounter);
                long before = Now();
                Dictionary<string, object> begin = Program.Map("actionId", actionId, "dispatchId", dispatchId, "inputKind", kind, "phase", phase,
                    "requestedQpcTicks", TickString(requested), "dispatchBeforeQpcTicks", TickString(before), "cleanup", cleanup,
                    "source", "vendor_guest_input", "guestDeliveryConfirmed", false);
                Merge(begin, data); Event("input_dispatch_begin", begin);
                Exception failure = null;
                try { send(); }
                catch (Exception ex) { failure = Program.Unwrap(ex); throw; }
                finally
                {
                    long after = Now();
                    Dictionary<string, object> packet = Program.Map("actionId", actionId, "dispatchId", dispatchId, "inputKind", kind, "phase", phase,
                        "requestedQpcTicks", TickString(requested), "dispatchBeforeQpcTicks", TickString(before), "dispatchAfterQpcTicks", TickString(after),
                        "requestedMs", RelativeMs(requested), "dispatchBeforeMs", RelativeMs(before), "dispatchAfterMs", RelativeMs(after),
                        "latenessMs", TicksToMilliseconds(before - requested), "callDurationMs", TicksToMilliseconds(after - before), "cleanup", cleanup,
                        "ok", failure == null, "error", failure == null ? null : Error(failure), "source", "vendor_guest_input", "guestDeliveryConfirmed", false);
                    Merge(packet, data); Event("gesture_dispatch", packet);
                }
            }

            private void OnMouseObservation(Dictionary<string, object> observation)
            {
                long ticks = (long)observation["observedQpcTicksRaw"];
                observation.Remove("observedQpcTicksRaw");
                observation["observedQpcTicks"] = TickString(ticks);
                observation["relativeMs"] = RelativeMs(ticks);
                observation["source"] = "host_observation";
                observation["guestDeliveryConfirmed"] = false;
                Event("mouse", observation);
            }

            private void MonitorLoop()
            {
                UsePhysicalCoordinates();
                while (!stop.WaitOne(100))
                {
                    try
                    {
                        CheckGeometry();
                        long now = Now();
                        if (!clockStarted && now >= setupDeadlineQpc) { RequestStop("setup_timeout"); return; }
                        if (clockStarted && now >= durationDeadlineQpc) { RequestStop("max_duration"); return; }
                    }
                    catch (Exception ex)
                    {
                        Event("geometry_changed", Program.Map("error", Error(Program.Unwrap(ex)), "actualQpcTicks", TickString(Now())));
                        RequestStop("geometry_changed"); return;
                    }
                }
            }
            private void CheckGeometry()
            {
                if (target == null || !IsWindow(target.MainHwnd)) throw new BridgeException("EMULATOR_EXITED", "The emulator window closed.");
                if (emulatorProcessHandle == IntPtr.Zero)
                    throw new BridgeException("EMULATOR_EXITED", "The original emulator process exited.");
                uint processWait = WaitForSingleObject(emulatorProcessHandle, 0);
                if (processWait == 0) throw new BridgeException("EMULATOR_EXITED", "The original emulator process exited.");
                if (processWait == 0xffffffff) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                if (IsIconic(target.MainHwnd)) throw new BridgeException("EMULATOR_MINIMIZED", "The emulator was minimized; recording coordinates are no longer valid.");
                Rectangle main = GetRect(target.MainHwnd), client = ClientScreenRect(target.MainHwnd);
                if (main != target.MainBounds || client != target.ClientBounds)
                    throw new BridgeException("GEOMETRY_CHANGED", "The emulator moved, resized, rotated, or changed zoom. Recording was canceled rather than using stale coordinates.", Program.Map("initialMainBounds", Rect(target.MainBounds), "currentMainBounds", Rect(main)));
                if (target.DisplayHwnd != IntPtr.Zero && (!IsWindow(target.DisplayHwnd) || GetRect(target.DisplayHwnd) != target.DisplayBounds))
                    throw new BridgeException("GEOMETRY_CHANGED", "The emulator display geometry changed.");
            }

            private void RequestStop(string reason)
            {
                lock (stateGate) { if (stop.WaitOne(0)) return; stopReason = reason; stop.Set(); }
            }
            private object Clock()
            {
                return ClockAt(Now());
            }
            private object ClockAt(long now)
            {
                return Program.Map("qpcFrequency", Stopwatch.Frequency.ToString(CultureInfo.InvariantCulture), "qpcNowTicks", TickString(now),
                    "originQpcTicks", clockStarted ? TickString(Interlocked.Read(ref originQpc)) : null,
                    "deadlineQpcTicks", clockStarted ? TickString(durationDeadlineQpc) : null,
                    "utcNow", DateTime.UtcNow.ToString("o"), "isHighResolution", Stopwatch.IsHighResolution);
            }
            private double? RelativeMs(long ticks) { return clockStarted ? (double?)TicksToMilliseconds(ticks - Interlocked.Read(ref originQpc)) : null; }

            // Sample cumulative counters only. No screenshot, SDK call, process
            // creation, foreground activation, or guest input occurs here.
            // This command runs on the control thread independently of actions.
            private object Telemetry()
            {
                long before = Now();
                Dictionary<string, object> host = Program.Map("logicalProcessors", Environment.ProcessorCount,
                    "processorCountScope", "current_process_runtime", "totalPhysicalBytes", null, "availablePhysicalBytes", null);
                FILETIME idle, kernel, user;
                if (GetSystemTimes(out idle, out kernel, out user))
                    host["cpu"] = Program.Map("available", true, "idle100ns", FileTimeString(idle), "kernel100ns", FileTimeString(kernel),
                        "user100ns", FileTimeString(user), "kernelIncludesIdle", true, "counterScope", "calling_processor_group");
                else host["cpu"] = NativeCounterError("HOST_CPU_COUNTERS_UNAVAILABLE");
                MEMORYSTATUSEX memory = new MEMORYSTATUSEX(); memory.Length = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
                if (GlobalMemoryStatusEx(ref memory))
                {
                    host["totalPhysicalBytes"] = memory.TotalPhysical.ToString(CultureInfo.InvariantCulture);
                    host["availablePhysicalBytes"] = memory.AvailablePhysical.ToString(CultureInfo.InvariantCulture);
                    host["memory"] = Program.Map("available", true, "memoryLoadPercent", memory.MemoryLoad);
                }
                else host["memory"] = NativeCounterError("HOST_MEMORY_COUNTERS_UNAVAILABLE");
                List<object> processes = new List<object>();
                using (Process self = Process.GetCurrentProcess())
                    processes.Add(ProcessCpu("worker", self.Id, GetCurrentProcess()));
                processes.Add(ProcessCpu("emulator", target.Pid, emulatorProcessHandle));
                foreach (KeyValuePair<string, Process> process in trackedProcesses)
                {
                    // These are the existing identity-bound handles of helpers
                    // validated in TrackProcess, not newly opened reusable PIDs.
                    try { processes.Add(ProcessCpu(process.Key, process.Value.Id, process.Value.Handle)); }
                    catch (Exception error) { processes.Add(Program.Map("role", process.Key, "pid", process.Value.Id, "available", false,
                        "error", Program.Map("code", "PROCESS_CPU_COUNTERS_UNAVAILABLE", "message", error.Message))); }
                }
                long after = Now();
                return Program.Map("clock", ClockAt(before), "sampleBeforeQpcTicks", TickString(before), "sampleAfterQpcTicks", TickString(after),
                    "sampleDurationMs", TicksToMilliseconds(after - before), "source", "host_resource_counters", "host", host, "processes", processes,
                    "manualInputPrivilege", manualInputPrivilege, "manualObserver", mouse == null ? null : mouse.Health(),
                    "guestPerformanceObserved", false);
            }
            private static object ProcessCpu(string role, int pid, IntPtr handle)
            {
                FILETIME creation, exit, kernel, user;
                if (handle != IntPtr.Zero && GetProcessTimes(handle, out creation, out exit, out kernel, out user))
                    return Program.Map("role", role, "pid", pid, "available", true, "kernel100ns", FileTimeString(kernel), "user100ns", FileTimeString(user),
                        "creationTime100ns", FileTimeString(creation), "exitTime100ns", FileTimeString(exit));
                return Program.Map("role", role, "pid", pid, "available", false, "error", NativeCounterError("PROCESS_CPU_COUNTERS_UNAVAILABLE"));
            }
            private static object NativeCounterError(string code)
            {
                int error = Marshal.GetLastWin32Error();
                return Program.Map("available", false, "code", code, "win32Error", error,
                    "message", new System.ComponentModel.Win32Exception(error).Message);
            }
            private static string FileTimeString(FILETIME time)
            { return (((ulong)time.High << 32) | time.Low).ToString(CultureInfo.InvariantCulture); }

            private void Finish()
            {
                stop.Set();
                if (mouse != null) { mouse.Dispose(); if (!mouse.IsStopped) cleanupTimedOut = true; }
                StopTrackedProcesses();
                if (actionThread != null && actionThread.IsAlive && !actionThread.Join(35000)) cleanupTimedOut = true;
                if (vendor != null)
                {
                    Contact contact; KeyContact[] keys;
                    lock (stateGate) { contact = activeContact; keys = activeKeys.ToArray(); }
                    if (contact != null)
                    {
                        try { SendContact(contact, "up", 4, Now(), true); lock (stateGate) activeContact = null; Interlocked.Increment(ref releasedTouches); }
                        catch (Exception ex) { Event("release_failed", Program.Map("contactId", contact.Id, "error", Error(Program.Unwrap(ex)))); }
                    }
                    for (int i = keys.Length - 1; i >= 0; i--)
                    {
                        try { SendKey(keys[i], false, Now(), true); lock (stateGate) activeKeys.Remove(keys[i]); }
                        catch (Exception ex) { Event("release_failed", Program.Map("key", keys[i].Key.ToString(), "error", Error(Program.Unwrap(ex)))); }
                    }
                    vendor.Dispose(); vendor = null;
                }
                if (emulatorProcessHandle != IntPtr.Zero) { CloseHandle(emulatorProcessHandle); emulatorProcessHandle = IntPtr.Zero; }
                if (leaseHeld) { lease.ReleaseMutex(); leaseHeld = false; }
                if (lease != null) { lease.Dispose(); lease = null; }
                int unreleasedTouches, unreleasedKeys;
                lock (stateGate) { unreleasedTouches = activeContact == null ? 0 : 1; unreleasedKeys = activeKeys.Count; }
                Dictionary<string, object> summary = Program.Map("reason", stopReason, "releasedTouches", releasedTouches,
                    "unreleasedTouches", unreleasedTouches, "unreleasedKeys", unreleasedKeys, "cleanupTimedOut", cleanupTimedOut,
                    "eventsDropped", eventsDropped, "manualActiveDrags", mouse == null ? 0 : mouse.ActiveDragCount,
                    "trackedProcesses", trackedProcessResults, "manualInputPrivilege", manualInputPrivilege, "manualObserver", mouse == null ? null : mouse.Health(), "clock", Clock());
                Event("stopped", new Dictionary<string, object>(summary));
                if (stopRequestId != null) Response(stopRequestId, summary, null);
                writerFinishing = true; outputReady.Set();
                if (writerThread != null) writerThread.Join(3000);
            }

            private void Event(string name, Dictionary<string, object> packet)
            { packet["event"] = name; Queue(packet, true); }
            private void Response(string id, object result, Exception error)
            { Queue(Program.Map("id", id, "ok", error == null, error == null ? "result" : "error", error == null ? result : Error(error)), false); }
            private void Queue(Dictionary<string, object> packet, bool isEvent)
            {
                if (outputBroken) return;
                lock (outputGate)
                {
                    if (isEvent && pendingOutput >= 8192) { Interlocked.Increment(ref eventsDropped); return; }
                    packet["sequence"] = ++sequence;
                    outputQueue.Enqueue(packet); Interlocked.Increment(ref pendingOutput); outputReady.Set();
                }
            }
            private void WriteLoop()
            {
                while (true)
                {
                    Dictionary<string, object> packet;
                    while (outputQueue.TryDequeue(out packet))
                    {
                        Interlocked.Decrement(ref pendingOutput);
                        try { output.WriteLine(serializer.Serialize(packet)); output.Flush(); }
                        catch { outputBroken = true; RequestStop("stdout_closed"); return; }
                    }
                    if (writerFinishing) return;
                    outputReady.WaitOne(100);
                }
            }
            private void StopTrackedProcesses()
            {
                long until = Now() + MillisecondsToTicks(5000);
                while (Now() < until && trackedProcesses.Values.Any(p => { try { return !p.HasExited; } catch { return false; } })) Thread.Sleep(50);
                foreach (KeyValuePair<string, Process> entry in trackedProcesses)
                {
                    Dictionary<string, object> outcome = Program.Map("role", entry.Key, "pid", entry.Value.Id, "killed", false);
                    try
                    {
                        if (!entry.Value.HasExited) { entry.Value.Kill(); outcome["killed"] = true; entry.Value.WaitForExit(1000); }
                        outcome["exited"] = entry.Value.HasExited;
                        if (entry.Value.HasExited) outcome["exitCode"] = entry.Value.ExitCode;
                    }
                    catch (Exception ex) { outcome["error"] = ex.Message; }
                    finally { entry.Value.Dispose(); }
                    trackedProcessResults.Add(outcome); Event("tracked_process_stopped", new Dictionary<string, object>(outcome));
                }
                trackedProcesses.Clear();
            }
            public void Dispose()
            {
                // Reader/monitor/writer are background threads; no global hooks or
                // guest contacts may survive Finish. Never close the emulator VM.
                // A blocked background stdin reader cannot be safely interrupted.
                // The process exits immediately after Run; let the OS reclaim these
                // local synchronization handles rather than racing that reader.
            }
        }

        private sealed class TouchSender
        {
            private readonly Vendor vendor;
            private readonly object pipe;
            private readonly Type contactType, infoType, flagType;
            private readonly FieldInfo contactId, flags, screenX, screenY, windowX, windowY, header, source, timestamp;
            internal TouchSender(Vendor vendor, object pipe)
            {
                this.vendor = vendor; this.pipe = pipe;
                contactType = vendor.Type("TouchContact"); infoType = vendor.Type("TouchInfo"); flagType = vendor.Type("InputEventFlag");
                contactId = contactType.GetField("ContactId"); flags = contactType.GetField("Flags");
                screenX = contactType.GetField("ScreenX"); screenY = contactType.GetField("ScreenY"); windowX = contactType.GetField("WindowX"); windowY = contactType.GetField("WindowY");
                header = infoType.GetField("Header"); source = header.FieldType.GetField("Source"); timestamp = header.FieldType.GetField("TimeStamp");
            }
            internal int Send(int x, int y, int value, short id)
            {
                object contact = Activator.CreateInstance(contactType);
                contactId.SetValue(contact, id); flags.SetValue(contact, Enum.ToObject(flagType, value));
                screenX.SetValue(contact, (short)x); windowX.SetValue(contact, (short)x); screenY.SetValue(contact, (short)y); windowY.SetValue(contact, (short)y);
                Array contacts = Array.CreateInstance(contactType, 1); contacts.SetValue(contact, 0);
                object info = Activator.CreateInstance(infoType, new object[] { contacts, 1 }); object head = header.GetValue(info);
                int milliseconds = Environment.TickCount; source.SetValue(head, 222); timestamp.SetValue(head, milliseconds); header.SetValue(info, head);
                vendor.Invoke(pipe, "SendTouchInfo", info); return milliseconds;
            }
        }

        private sealed class ManualMouseObserver : IDisposable
        {
            private readonly NativeTarget target;
            private readonly Action<Dictionary<string, object>> observe;
            private readonly Action<string> stop;
            private readonly ManualResetEvent ready = new ManualResetEvent(false);
            private readonly HashSet<string> active = new HashSet<string>();
            private Thread thread;
            private uint threadId;
            private IntPtr hook;
            private HookProc callback;
            private Exception error;
            private long callbackCount, recognizedCount, insideFrameCount, insideDisplayCount, targetHitCount, scopedCount, callbackErrorCount;
            private long installedQpc, lastCallbackQpc, maxCallbackTicks;
            private long cursorPositionChangedCount, cursorSamples, heartbeatPostedCount, messagePumpEntryCount, messagePumpReturnedCount;
            private volatile bool installed, unhookAttempted, unhookSucceeded;
            private bool hasCursorSample, inputDesktopReadable;
            private POINT previousCursor;
            private readonly object cursorHealthGate = new object();
            private int unhookError;
            private string threadDesktop, inputDesktop, windowStation;
            internal int ActiveDragCount { get { lock (active) return active.Count; } }
            internal bool IsStopped { get { return thread == null || !thread.IsAlive; } }
            internal object Health()
            {
                // Only aggregate movement is retained for diagnostics. The
                // sampled cursor position is never serialized outside the
                // existing phone-scoped event path.
                POINT cursor;
                if (GetCursorPos(out cursor)) lock (cursorHealthGate)
                {
                    Interlocked.Increment(ref cursorSamples);
                    if (hasCursorSample && (previousCursor.X != cursor.X || previousCursor.Y != cursor.Y)) Interlocked.Increment(ref cursorPositionChangedCount);
                    previousCursor = cursor; hasCursorSample = true;
                }
                // A private thread-queue WM_NULL verifies the pump itself is
                // responding without injecting any mouse or guest input.
                if (threadId != 0 && thread != null && thread.IsAlive && PostThreadMessage(threadId, 0, IntPtr.Zero, IntPtr.Zero)) Interlocked.Increment(ref heartbeatPostedCount);
                long last = Interlocked.Read(ref lastCallbackQpc);
                return Program.Map("source", "scoped_mouse_hook_health", "hookType", "WH_MOUSE_LL", "threadAlive", thread != null && thread.IsAlive,
                    "hookHandleAllocated", installed && hook != IntPtr.Zero, "installedQpcTicks", installedQpc == 0 ? null : TickString(installedQpc),
                    "threadDesktop", threadDesktop, "windowStation", windowStation, "inputDesktopAtInstall", inputDesktop,
                    "inputDesktopReadable", inputDesktopReadable, "cursorHealthSamples", Interlocked.Read(ref cursorSamples),
                    "cursorPositionChangedCount", Interlocked.Read(ref cursorPositionChangedCount), "heartbeatPostedCount", Interlocked.Read(ref heartbeatPostedCount),
                    "messagePumpEntryCount", Interlocked.Read(ref messagePumpEntryCount), "messagePumpReturnedCount", Interlocked.Read(ref messagePumpReturnedCount),
                    "pointerStructBytes", Marshal.SizeOf(typeof(MSLLHOOKSTRUCT)),
                    "messageStructBytes", Marshal.SizeOf(typeof(MSG)), "callbackCount", Interlocked.Read(ref callbackCount),
                    "recognizedCount", Interlocked.Read(ref recognizedCount), "insideFrameCount", Interlocked.Read(ref insideFrameCount),
                    "insideDisplayCount", Interlocked.Read(ref insideDisplayCount), "targetHitCount", Interlocked.Read(ref targetHitCount),
                    "scopedCount", Interlocked.Read(ref scopedCount), "callbackErrorCount", Interlocked.Read(ref callbackErrorCount),
                    "lastCallbackQpcTicks", last == 0 ? null : TickString(last), "lastCallbackAgeMs", last == 0 ? (double?)null : TicksToMilliseconds(Now() - last),
                    "maxCallbackDurationMs", TicksToMilliseconds(Interlocked.Read(ref maxCallbackTicks)), "unhookAttempted", unhookAttempted,
                    "unhookSucceeded", unhookSucceeded, "unhookWin32Error", unhookError, "failure", error == null ? null : error.Message,
                    "callbackDeliveryObserved", Interlocked.Read(ref callbackCount) > 0, "silentNativeHookRemovalObservable", false,
                    "outsidePointerPositionsPersisted", false, "guestDeliveryConfirmed", false);
            }
            internal ManualMouseObserver(NativeTarget target, Action<Dictionary<string, object>> observe, Action<string> stop)
            { this.target = target; this.observe = observe; this.stop = stop; }
            internal void Start()
            {
                thread = new Thread(Loop) { IsBackground = true, Name = "Scoped emulator mouse observer" }; thread.SetApartmentState(ApartmentState.STA); thread.Start();
                if (!ready.WaitOne(3000) || error != null) throw new BridgeException("MANUAL_CAPTURE_UNAVAILABLE", "The scoped mouse observer could not start.", error == null ? null : error.Message);
            }
            private void Loop()
            {
                UsePhysicalCoordinates(); threadId = GetCurrentThreadId(); callback = OnMouse;
                try
                {
                    threadDesktop = DesktopName(GetThreadDesktop(threadId));
                    windowStation = DesktopName(GetProcessWindowStation());
                    IntPtr activeDesktop = OpenInputDesktop(0, false, 1);
                    if (activeDesktop != IntPtr.Zero) { try { inputDesktop = DesktopName(activeDesktop); inputDesktopReadable = inputDesktop != null; } finally { CloseDesktop(activeDesktop); } }
                    MSG initial; PeekMessage(out initial, IntPtr.Zero, 0, 0, 0);
                    hook = SetWindowsHookEx(14, callback, GetModuleHandle(null), 0);
                    if (hook == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                    installedQpc = Now(); installed = true;
                    ready.Set();
                    MSG message; int value;
                    while (true)
                    {
                        Interlocked.Increment(ref messagePumpEntryCount);
                        value = GetMessage(out message, IntPtr.Zero, 0, 0);
                        Interlocked.Increment(ref messagePumpReturnedCount);
                        if (value <= 0) break;
                        TranslateMessage(ref message); DispatchMessage(ref message);
                    }
                    if (value < 0) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                }
                catch (Exception ex) { error = ex; ready.Set(); stop("manual_observer_failed"); }
                finally
                {
                    if (hook != IntPtr.Zero)
                    {
                        unhookAttempted = true; unhookSucceeded = UnhookWindowsHookEx(hook);
                        if (!unhookSucceeded) unhookError = Marshal.GetLastWin32Error();
                        hook = IntPtr.Zero;
                    }
                    GC.KeepAlive(callback);
                }
            }
            private IntPtr OnMouse(int code, IntPtr message, IntPtr data)
            {
                if (code >= 0)
                {
                    long entered = Now();
                    Interlocked.Increment(ref callbackCount); Interlocked.Exchange(ref lastCallbackQpc, entered);
                    try
                    {
                        long observed = Now();
                        int kind = message.ToInt32();
                        string name = MouseName(kind);
                        if (name != null)
                        {
                            Interlocked.Increment(ref recognizedCount);
                            MSLLHOOKSTRUCT mouse = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(data, typeof(MSLLHOOKSTRUCT));
                            Point point = new Point(mouse.Point.X, mouse.Point.Y);
                            bool insideDisplay = target.DisplayBounds.Contains(point), insideFrame = target.MainBounds.Contains(point);
                            uint pid; IntPtr hit = WindowFromPoint(mouse.Point); GetWindowThreadProcessId(hit, out pid);
                            bool targetHit = pid == (uint)target.Pid;
                            if (insideFrame) Interlocked.Increment(ref insideFrameCount);
                            if (insideDisplay) Interlocked.Increment(ref insideDisplayCount);
                            if (targetHit) Interlocked.Increment(ref targetHitCount);
                            string button = MouseButton(kind, mouse.MouseData);
                            bool down = kind == 0x201 || kind == 0x204 || kind == 0x207 || kind == 0x20B;
                            bool up = kind == 0x202 || kind == 0x205 || kind == 0x208 || kind == 0x20C;
                            bool dragging;
                            lock (active)
                            {
                                dragging = active.Count > 0;
                                if (down && insideFrame && targetHit) active.Add(button);
                                if (up && active.Contains(button)) dragging = true;
                            }
                            // Filter before allocating a trace packet. Outside moves,
                            // unrelated apps, and all keyboard input are never persisted.
                            if ((insideFrame && targetHit) || dragging)
                            {
                                Interlocked.Increment(ref scopedCount);
                                Dictionary<string, object> packet = Program.Map("observedQpcTicksRaw", observed, "kind", name, "button", button,
                                    "scope", insideDisplay ? "display" : ((insideFrame && targetHit) ? "emulator_frame" : "active_drag"),
                                    "desktopX", point.X, "desktopY", point.Y, "displayX", point.X - target.DisplayBounds.X, "displayY", point.Y - target.DisplayBounds.Y,
                                    "frameX", point.X - target.MainBounds.X, "frameY", point.Y - target.MainBounds.Y,
                                    "insideDisplay", insideDisplay, "insideFrame", insideFrame, "targetWindowHit", targetHit,
                                    "targetHwnd", targetHit ? hit.ToInt64().ToString(CultureInfo.InvariantCulture) : null, "messageTimestampMs", mouse.Time,
                                    "injected", (mouse.Flags & 1) != 0, "lowerIntegrityInjected", (mouse.Flags & 2) != 0);
                                if (kind == 0x20A || kind == 0x20E) packet["wheelDelta"] = (short)(mouse.MouseData >> 16);
                                observe(packet);
                            }
                            if (up) lock (active) active.Remove(button);
                        }
                    }
                    catch (Exception ex) { Interlocked.Increment(ref callbackErrorCount); error = ex; stop("manual_observer_failed"); }
                    finally
                    {
                        long elapsed = Now() - entered, prior;
                        do { prior = Interlocked.Read(ref maxCallbackTicks); if (elapsed <= prior) break; }
                        while (Interlocked.CompareExchange(ref maxCallbackTicks, elapsed, prior) != prior);
                    }
                }
                return CallNextHookEx(hook, code, message, data);
            }
            public void Dispose()
            {
                if (threadId != 0) PostThreadMessage(threadId, 0x12, IntPtr.Zero, IntPtr.Zero);
                if (thread != null && thread.IsAlive) thread.Join(3000);
                ready.Dispose();
            }
            private static string DesktopName(IntPtr desktop)
            {
                if (desktop == IntPtr.Zero) return null;
                StringBuilder name = new StringBuilder(256); uint required;
                return GetUserObjectInformation(desktop, 2, name, (uint)(name.Capacity * 2), out required) ? name.ToString() : null;
            }
        }

        private sealed class Scheduler : IDisposable
        {
            private readonly ManualResetEvent stop;
            private IntPtr timer;
            internal string Name { get; private set; }
            internal Scheduler(ManualResetEvent stop)
            {
                this.stop = stop;
                try { timer = CreateWaitableTimerEx(IntPtr.Zero, null, 2, 0x1F0003); } catch (EntryPointNotFoundException) { }
                if (timer != IntPtr.Zero) Name = "high-resolution-waitable-timer";
                else
                {
                    try { timer = CreateWaitableTimerEx(IntPtr.Zero, null, 0, 0x1F0003); } catch (EntryPointNotFoundException) { }
                    Name = timer == IntPtr.Zero ? "qpc-sleep" : "waitable-timer";
                }
            }
            internal void WaitUntil(long requested)
            {
                while (true)
                {
                    if (stop.WaitOne(0)) throw new BridgeException("CANCELED", "The recording session stopped.");
                    long remaining = requested - Now(); if (remaining <= 0) return;
                    if (timer != IntPtr.Zero)
                    {
                        long due = -Math.Max(1, (long)Math.Ceiling(remaining * 10000000.0 / Stopwatch.Frequency));
                        if (!SetWaitableTimer(timer, ref due, 0, IntPtr.Zero, IntPtr.Zero, false)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                        uint result = WaitForMultipleObjects(2, new IntPtr[] { stop.SafeWaitHandle.DangerousGetHandle(), timer }, false, 30000);
                        if (result == 0) throw new BridgeException("CANCELED", "The recording session stopped.");
                        if (result == 0xffffffff) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                    }
                    else
                    {
                        double milliseconds = TicksToMilliseconds(remaining);
                        if (milliseconds > 2) stop.WaitOne(Math.Max(1, Math.Min(10, (int)milliseconds - 1)));
                        else Thread.SpinWait(100);
                    }
                }
            }
            public void Dispose() { if (timer != IntPtr.Zero) { CancelWaitableTimer(timer); CloseHandle(timer); timer = IntPtr.Zero; } }
        }

        private sealed class NativeTarget
        {
            internal int Pid, NativeWidth, NativeHeight, ZoomPercent;
            internal IntPtr MainHwnd, DisplayHwnd;
            internal Rectangle MainBounds, DisplayBounds, ClientBounds;
            internal string Orientation, VmName;
            internal StartupMemoryObservation StartupMemory;
            internal object Metadata()
            {
                uint dpi = 0; try { dpi = GetDpiForWindow(MainHwnd); } catch (EntryPointNotFoundException) { }
                return Program.Map("vmName", VmName, "startupMemoryMb", StartupMemory.Megabytes,
                    "startupMemorySource", StartupMemoryObservation.Source, "startupMemoryError", StartupMemory.Error,
                    "pid", Pid, "mainHwnd", MainHwnd.ToInt64().ToString(CultureInfo.InvariantCulture), "displayHwnd", DisplayHwnd == IntPtr.Zero ? null : DisplayHwnd.ToInt64().ToString(CultureInfo.InvariantCulture),
                    "mainBounds", Rect(MainBounds), "displayBounds", Rect(DisplayBounds), "clientBounds", Rect(ClientBounds), "captureBounds", Rect(ClientBounds),
                    "nativeWidth", NativeWidth, "nativeHeight", NativeHeight, "zoomPercent", ZoomPercent, "orientation", Orientation,
                    "dpi", dpi, "dpiAwareness", DpiMode(), "coordinateSpace", "portrait-device-pixels",
                    "crop", Program.Map("left", DisplayBounds.Left - ClientBounds.Left, "top", DisplayBounds.Top - ClientBounds.Top,
                        "right", ClientBounds.Right - DisplayBounds.Right, "bottom", ClientBounds.Bottom - DisplayBounds.Bottom));
            }
        }

        private sealed class StartupMemoryObservation
        {
            internal const string Source = @"Hyper-V root\virtualization\v2:Msvm_MemorySettingData.VirtualQuantity (configured startup, MiB)";
            internal long? Megabytes;
            internal object Error;
        }

        private static StartupMemoryObservation ObserveStartupMemory(string vmName)
        {
            // Optional provenance, observed once before recording. A missing or
            // unresponsive WMI provider must not become a recording prerequisite.
            StartupMemoryObservation result = null;
            Thread query = new Thread(delegate()
            {
                try { result = ReadStartupMemory(vmName); }
                catch (Exception exception)
                {
                    result = new StartupMemoryObservation { Error = Program.Map("code", "VM_CONFIGURATION_UNAVAILABLE", "message", exception.Message) };
                }
            }) { IsBackground = true, Name = "Emulator recording VM configuration" };
            try
            {
                query.Start();
                if (query.Join(3000)) return result;
                return new StartupMemoryObservation { Error = Program.Map("code", "VM_CONFIGURATION_TIMEOUT", "message", "The optional Hyper-V startup memory query exceeded 3000 ms.") };
            }
            catch (Exception exception)
            {
                return new StartupMemoryObservation { Error = Program.Map("code", "VM_CONFIGURATION_UNAVAILABLE", "message", exception.Message) };
            }
        }

        private static StartupMemoryObservation ReadStartupMemory(string vmName)
        {
            TimeSpan timeout = TimeSpan.FromSeconds(2);
            ManagementScope scope = new ManagementScope(@"\\.\root\virtualization\v2", new ConnectionOptions { Timeout = timeout });
            EnumerationOptions options = new EnumerationOptions { Timeout = timeout };
            long? megabytes = null;
            int matches = 0;
            using (ManagementObjectSearcher search = new ManagementObjectSearcher(scope, new ObjectQuery("SELECT * FROM Msvm_ComputerSystem"), options))
            using (ManagementObjectCollection machines = search.Get())
            foreach (ManagementObject vm in machines)
            using (vm)
            {
                if (!String.Equals(Convert.ToString(vm["ElementName"]), vmName, StringComparison.OrdinalIgnoreCase)) continue;
                matches++;
                using (ManagementObjectCollection configurations = vm.GetRelated("Msvm_VirtualSystemSettingData", null, null, null, null, null, false, options))
                foreach (ManagementObject configuration in configurations)
                using (configuration)
                {
                    if (Convert.ToString(configuration["VirtualSystemType"]) != "Microsoft:Hyper-V:System:Realized") continue;
                    using (ManagementObjectCollection memories = configuration.GetRelated("Msvm_MemorySettingData", null, null, null, null, null, false, options))
                    foreach (ManagementObject memory in memories)
                    using (memory)
                    {
                        if (megabytes.HasValue) throw new InvalidOperationException("The Hyper-V VM has ambiguous startup memory settings.");
                        if (!String.Equals(Convert.ToString(memory["AllocationUnits"]).Trim(), "byte * 2^20", StringComparison.OrdinalIgnoreCase))
                            throw new InvalidOperationException("The Hyper-V startup memory setting uses unrecognized allocation units.");
                        megabytes = Convert.ToInt64(memory["VirtualQuantity"], CultureInfo.InvariantCulture);
                        if (megabytes.Value <= 0) throw new InvalidOperationException("The Hyper-V startup memory setting is invalid.");
                    }
                }
            }
            if (matches != 1 || !megabytes.HasValue) throw new InvalidOperationException("Exactly one Hyper-V VM with current startup memory settings must match the recorder VM name.");
            return new StartupMemoryObservation { Megabytes = megabytes };
        }
        private sealed class ActionPlan { internal string Kind, Text; internal long StartQpc; internal int X, Y, HoldMs; internal short ContactId; internal object Button; internal Keys[] Keys; internal short[] ScanCodes; internal List<TimedPoint> Points; }
        private sealed class TimedPoint { internal int X, Y; internal double AtMs; }
        private sealed class Contact { internal short Id; internal int X, Y; internal string ActionId; }
        private sealed class KeyContact { internal Keys Key; internal short Scan; internal string ActionId; }
        private sealed class TokenObservation { internal int IntegrityRid = -1; internal bool? UiAccess; internal object Error; }

        internal static bool ManualInputPrivilegeMismatch(int workerIntegrityRid, int emulatorIntegrityRid, bool workerUiAccess)
        { return workerIntegrityRid >= 0 && emulatorIntegrityRid >= 0 && emulatorIntegrityRid > workerIntegrityRid && !workerUiAccess; }

        private static TokenObservation ObserveToken(IntPtr process)
        {
            TokenObservation result = new TokenObservation(); IntPtr token = IntPtr.Zero, integrity = IntPtr.Zero, uiAccess = IntPtr.Zero;
            try
            {
                if (!OpenProcessToken(process, 8, out token)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                uint required;
                GetTokenInformation(token, 25, IntPtr.Zero, 0, out required);
                if (required == 0 || required > 65536) throw new InvalidOperationException("The process integrity token size was unavailable.");
                integrity = Marshal.AllocHGlobal((int)required);
                if (!GetTokenInformation(token, 25, integrity, required, out required)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                IntPtr sid = Marshal.ReadIntPtr(integrity);
                if (sid == IntPtr.Zero || !IsValidSid(sid)) throw new InvalidOperationException("The process integrity SID was invalid.");
                byte count = Marshal.ReadByte(GetSidSubAuthorityCount(sid));
                if (count == 0) throw new InvalidOperationException("The process integrity SID had no level.");
                result.IntegrityRid = Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)(count - 1)));
                uiAccess = Marshal.AllocHGlobal(4);
                if (GetTokenInformation(token, 26, uiAccess, 4, out required)) result.UiAccess = Marshal.ReadInt32(uiAccess) != 0;
            }
            catch (Exception exception)
            { result.Error = Program.Map("code", "PROCESS_TOKEN_QUERY_UNAVAILABLE", "message", exception.Message); }
            finally
            {
                if (integrity != IntPtr.Zero) Marshal.FreeHGlobal(integrity);
                if (uiAccess != IntPtr.Zero) Marshal.FreeHGlobal(uiAccess);
                if (token != IntPtr.Zero) CloseHandle(token);
            }
            return result;
        }

        private static object Error(Exception exception)
        {
            Exception ex = Program.Unwrap(exception); BridgeException known = ex as BridgeException;
            return Program.Map("code", known == null ? "RECORDING_ERROR" : known.Code, "message", ex.Message, "details", known == null ? null : known.Details);
        }
        private static void Merge(Dictionary<string, object> destination, Dictionary<string, object> source) { foreach (KeyValuePair<string, object> item in source) destination[item.Key] = item.Value; }
        private static long Now() { return Stopwatch.GetTimestamp(); }
        private static string TickString(long ticks) { return ticks.ToString(CultureInfo.InvariantCulture); }
        private static long MillisecondsToTicks(double milliseconds) { return (long)Math.Round(milliseconds * Stopwatch.Frequency / 1000.0); }
        private static double TicksToMilliseconds(long ticks) { return ticks * 1000.0 / Stopwatch.Frequency; }
        private static string Hash(string value) { using (SHA256 hash = SHA256.Create()) return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-", "").Substring(0, 24); }
        private static int ParentProcessId(int pid)
        {
            using (System.Management.ManagementObject process = new System.Management.ManagementObject("Win32_Process.Handle='" + pid.ToString(CultureInfo.InvariantCulture) + "'"))
            { process.Options.Timeout = TimeSpan.FromSeconds(3); process.Get(); return Convert.ToInt32(process["ParentProcessId"]); }
        }
        private static object Rect(Rectangle rect) { return Program.Map("x", rect.X, "y", rect.Y, "width", rect.Width, "height", rect.Height); }
        private static string StringArg(Dictionary<string, object> request, string name, string fallback, int max, bool empty = false)
        {
            object raw; if (!request.TryGetValue(name, out raw) || raw == null) return fallback;
            string value = raw as string;
            if (value == null || value.Length > max || (!empty && value.Length == 0) || value.Any(c => c == '\0' || (!empty && Char.IsControl(c)))) throw new BridgeException("INVALID_ARGUMENT", name + " must be a valid string.");
            return value;
        }
        private static bool BoolArg(Dictionary<string, object> request, string name, bool fallback)
        { object raw; if (!request.TryGetValue(name, out raw)) return fallback; if (!(raw is bool)) throw new BridgeException("INVALID_ARGUMENT", name + " must be boolean."); return (bool)raw; }
        private static double NumberArg(Dictionary<string, object> request, string name, double fallback, double min, double max)
        {
            object raw; if (!request.TryGetValue(name, out raw)) raw = fallback;
            if (!(raw is int || raw is long || raw is decimal || raw is double || raw is float)) throw new BridgeException("INVALID_ARGUMENT", name + " must be numeric.");
            double value = Convert.ToDouble(raw, CultureInfo.InvariantCulture);
            if (Double.IsNaN(value) || Double.IsInfinity(value) || value < min || value > max) throw new BridgeException("INVALID_ARGUMENT", name + " is outside its allowed range."); return value;
        }
        private static int IntArg(Dictionary<string, object> request, string name, int fallback, int min, int max)
        { double value = NumberArg(request, name, fallback, min, max); if (value != Math.Truncate(value)) throw new BridgeException("INVALID_ARGUMENT", name + " must be an integer."); return (int)value; }
        private static void UsePhysicalCoordinates()
        {
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
            catch (EntryPointNotFoundException) { try { SetProcessDPIAware(); } catch { } }
        }
        private static string DpiMode()
        {
            try { int value = GetAwarenessFromDpiAwarenessContext(GetThreadDpiAwarenessContext()); return value == 2 ? "per-monitor" : (value == 1 ? "system" : "unaware"); }
            catch (EntryPointNotFoundException) { return "unknown"; }
        }
        private static Rectangle GetRect(IntPtr hwnd)
        { RECT rect; if (!GetWindowRect(hwnd, out rect)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); return Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom); }
        private static Rectangle ClientScreenRect(IntPtr hwnd)
        { RECT rect; if (!GetClientRect(hwnd, out rect)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); POINT point = new POINT(); if (!ClientToScreen(hwnd, ref point)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()); return new Rectangle(point.X, point.Y, rect.Right - rect.Left, rect.Bottom - rect.Top); }
        private static IntPtr FindDisplayWindow(int pid, Rectangle bounds, IntPtr main)
        {
            IntPtr found = IntPtr.Zero;
            EnumWindowProc callback = delegate(IntPtr hwnd, IntPtr ignored)
            {
                try { uint candidatePid; GetWindowThreadProcessId(hwnd, out candidatePid); if (candidatePid == (uint)pid && hwnd != main && IsWindowVisible(hwnd) && GetRect(hwnd) == bounds) { found = hwnd; return false; } }
                catch { } // A window may disappear while EnumWindows is walking it.
                return true;
            };
            EnumWindows(callback, IntPtr.Zero); if (found == IntPtr.Zero) EnumChildWindows(main, callback, IntPtr.Zero); return found;
        }
        private static string MouseName(int message)
        {
            switch (message) { case 0x200: return "move"; case 0x201: return "down"; case 0x202: return "up"; case 0x204: return "down"; case 0x205: return "up"; case 0x207: return "down"; case 0x208: return "up"; case 0x20B: return "down"; case 0x20C: return "up"; case 0x20A: return "wheel"; case 0x20E: return "horizontal_wheel"; default: return null; }
        }
        private static string MouseButton(int message, uint data)
        { if (message == 0x201 || message == 0x202) return "left"; if (message == 0x204 || message == 0x205) return "right"; if (message == 0x207 || message == 0x208) return "middle"; if (message == 0x20B || message == 0x20C) return (data >> 16) == 1 ? "x1" : "x2"; return null; }

        [StructLayout(LayoutKind.Sequential)] private struct POINT { internal int X, Y; }
        [StructLayout(LayoutKind.Sequential)] private struct RECT { internal int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)] private struct MSLLHOOKSTRUCT { internal POINT Point; internal uint MouseData, Flags, Time; internal UIntPtr ExtraInfo; }
        [StructLayout(LayoutKind.Sequential)] private struct MSG { internal IntPtr Hwnd; internal uint Message; internal UIntPtr WParam; internal IntPtr LParam; internal uint Time; internal POINT Point; internal uint Private; }
        [StructLayout(LayoutKind.Sequential)] private struct FILETIME { internal uint Low, High; }
        [StructLayout(LayoutKind.Sequential)] private struct MEMORYSTATUSEX
        {
            internal uint Length, MemoryLoad;
            internal ulong TotalPhysical, AvailablePhysical, TotalPageFile, AvailablePageFile, TotalVirtual, AvailableVirtual, AvailableExtendedVirtual;
        }
        private delegate bool EnumWindowProc(IntPtr hwnd, IntPtr parameter);
        private delegate IntPtr HookProc(int code, IntPtr message, IntPtr data);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool GetClientRect(IntPtr hwnd, out RECT rect);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool ClientToScreen(IntPtr hwnd, ref POINT point);
        [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowProc callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr hwnd, EnumWindowProc callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
        [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(POINT point);
        [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookEx(int type, HookProc callback, IntPtr module, uint threadId);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool UnhookWindowsHookEx(IntPtr hook);
        [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
        [DllImport("user32.dll", SetLastError = true)] private static extern int GetMessage(out MSG message, IntPtr hwnd, uint min, uint max);
        [DllImport("user32.dll")] private static extern bool PeekMessage(out MSG message, IntPtr hwnd, uint min, uint max, uint remove);
        [DllImport("user32.dll")] private static extern bool TranslateMessage(ref MSG message);
        [DllImport("user32.dll")] private static extern IntPtr DispatchMessage(ref MSG message);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool PostThreadMessage(uint threadId, uint message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")] private static extern IntPtr GetThreadDesktop(uint threadId);
        [DllImport("user32.dll")] private static extern IntPtr GetProcessWindowStation();
        [DllImport("user32.dll")] private static extern bool GetCursorPos(out POINT point);
        [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
        [DllImport("user32.dll")] private static extern bool CloseDesktop(IntPtr desktop);
        [DllImport("user32.dll", EntryPoint = "GetUserObjectInformationW", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder information, uint bytes, out uint needed);
        [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")] private static extern IntPtr GetThreadDpiAwarenessContext();
        [DllImport("user32.dll")] private static extern int GetAwarenessFromDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr hwnd);
        [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string name);
        [DllImport("kernel32.dll", EntryPoint = "CreateWaitableTimerExW", CharSet = CharSet.Unicode, SetLastError = true)] private static extern IntPtr CreateWaitableTimerEx(IntPtr attributes, string name, uint flags, uint access);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool SetWaitableTimer(IntPtr timer, ref long dueTime, int period, IntPtr callback, IntPtr argument, bool resume);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern uint WaitForMultipleObjects(uint count, IntPtr[] handles, bool waitAll, uint milliseconds);
        [DllImport("kernel32.dll")] private static extern bool CancelWaitableTimer(IntPtr timer);
        [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr OpenProcess(uint access, bool inherit, int processId);
        [DllImport("kernel32.dll")] private static extern IntPtr GetCurrentProcess();
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetProcessTimes(IntPtr process, out FILETIME creation, out FILETIME exit, out FILETIME kernel, out FILETIME user);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetSystemTimes(out FILETIME idle, out FILETIME kernel, out FILETIME user);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX memory);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
        [DllImport("kernel32.dll", EntryPoint = "QueryFullProcessImageNameW", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder image, ref uint size);
        [DllImport("advapi32.dll", SetLastError = true)] private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
        [DllImport("advapi32.dll", SetLastError = true)] private static extern bool GetTokenInformation(IntPtr token, int informationClass, IntPtr information, uint bytes, out uint needed);
        [DllImport("advapi32.dll")] private static extern bool IsValidSid(IntPtr sid);
        [DllImport("advapi32.dll")] private static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);
        [DllImport("advapi32.dll")] private static extern IntPtr GetSidSubAuthority(IntPtr sid, uint index);
    }
}
