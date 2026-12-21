// Standalone x86 .NET Framework Windows.Graphics.Capture timestamp observer.
// This executable never copies pixels or sends input. The ordinary emulator
// bridge intentionally has no dependency on Windows 10 metadata or WinRT.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Windows.Foundation;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;

namespace WindowsPhoneMcp.Recording
{
    [ComImport, Guid("3628e81b-3cac-4c60-b7f4-23ce0e0c3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IGraphicsCaptureItemInterop
    {
        [PreserveSig] int CreateForWindow(IntPtr window, ref Guid iid, out IntPtr item);
        [PreserveSig] int CreateForMonitor(IntPtr monitor, ref Guid iid, out IntPtr item);
    }

    internal sealed class TimestampCapture : IDisposable
    {
        private readonly Action<long, long, int, int> frameCallback;
        private readonly Action<Exception> failureCallback;
        private readonly object gate = new object();
        private GraphicsCaptureItem item;
        private IDirect3DDevice device;
        private Direct3D11CaptureFramePool pool;
        private GraphicsCaptureSession session;
        private TypedEventHandler<Direct3D11CaptureFramePool, object> frameHandler;
        private TypedEventHandler<GraphicsCaptureItem, object> closedHandler;
        private bool disposed;
        private int activeCallbacks;

        internal TimestampCapture(Action<long, long, int, int> onFrame, Action<Exception> onFailure)
        {
            frameCallback = onFrame;
            failureCallback = onFailure;
        }

        internal void Start(IntPtr hwnd)
        {
            if (disposed || pool != null) throw new InvalidOperationException("The capture session has already been used.");
            if (!GraphicsCaptureSession.IsSupported()) throw new NotSupportedException("Windows Graphics Capture is not supported on this machine.");
            try
            {
                item = CreateItem(hwnd);
                device = CreateDevice();
                pool = Direct3D11CaptureFramePool.CreateFreeThreaded(device,
                    DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, item.Size);
                frameHandler = OnFrame;
                closedHandler = delegate(GraphicsCaptureItem sender, object unused)
                {
                    failureCallback(new InvalidOperationException("The source window was closed."));
                };
                pool.FrameArrived += frameHandler;
                item.Closed += closedHandler;
                session = pool.CreateCaptureSession(item);
                // Leave Windows' border, cursor and capture policies at their
                // defaults. No access request or privacy setting is changed.
                session.StartCapture();
            }
            catch
            {
                Dispose();
                throw;
            }
        }

        private void OnFrame(Direct3D11CaptureFramePool sender, object unused)
        {
            lock (gate)
            {
                if (disposed) return;
                activeCallbacks++;
            }
            long arrival = Stopwatch.GetTimestamp();
            try
            {
                using (Direct3D11CaptureFrame frame = sender.TryGetNextFrame())
                {
                    if (frame != null)
                        frameCallback(frame.SystemRelativeTime.Ticks, arrival,
                            frame.ContentSize.Width, frame.ContentSize.Height);
                }
            }
            catch (Exception exception)
            {
                bool report;
                lock (gate) report = !disposed;
                if (report) failureCallback(exception);
            }
            finally
            {
                lock (gate)
                {
                    activeCallbacks--;
                    Monitor.PulseAll(gate);
                }
            }
        }

        public void Dispose()
        {
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
            }
            Exception cleanupFailure = null;
            try { if (session != null) session.Dispose(); }
            catch (Exception exception) { cleanupFailure = exception; }
            try { if (pool != null && frameHandler != null) pool.FrameArrived -= frameHandler; }
            catch (Exception exception) { if (cleanupFailure == null) cleanupFailure = exception; }
            try { if (item != null && closedHandler != null) item.Closed -= closedHandler; }
            catch (Exception exception) { if (cleanupFailure == null) cleanupFailure = exception; }
            lock (gate)
            {
                long cleanupStarted = Stopwatch.GetTimestamp();
                while (activeCallbacks > 0 && Stopwatch.GetTimestamp() - cleanupStarted < Stopwatch.Frequency * 2)
                    Monitor.Wait(gate, 50);
                if (activeCallbacks > 0 && cleanupFailure == null)
                    cleanupFailure = new TimeoutException("Capture callbacks did not finish during cleanup.");
            }
            try { if (pool != null) pool.Dispose(); }
            catch (Exception exception) { if (cleanupFailure == null) cleanupFailure = exception; }
            try { if (device != null) device.Dispose(); }
            catch (Exception exception) { if (cleanupFailure == null) cleanupFailure = exception; }
            session = null;
            pool = null;
            device = null;
            item = null;
            if (cleanupFailure != null) throw cleanupFailure;
        }

        private static GraphicsCaptureItem CreateItem(IntPtr hwnd)
        {
            IGraphicsCaptureItemInterop factory = (IGraphicsCaptureItemInterop)
                WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
            Guid iid = new Guid("79c3f95b-31f7-4ec2-a464-632ef5d30760");
            IntPtr pointer = IntPtr.Zero;
            try
            {
                Marshal.ThrowExceptionForHR(factory.CreateForWindow(hwnd, ref iid, out pointer));
                return (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(pointer);
            }
            finally { if (pointer != IntPtr.Zero) Marshal.Release(pointer); }
        }

        [DllImport("d3d11.dll", ExactSpelling = true)]
        private static extern int D3D11CreateDevice(IntPtr adapter, int driverType, IntPtr software,
            uint flags, IntPtr featureLevels, uint featureLevelCount, uint sdkVersion,
            out IntPtr device, out int featureLevel, out IntPtr immediateContext);

        [DllImport("d3d11.dll", ExactSpelling = true)]
        private static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgiDevice, out IntPtr inspectableDevice);

        private static IDirect3DDevice CreateDevice()
        {
            IntPtr device = IntPtr.Zero, context = IntPtr.Zero, dxgi = IntPtr.Zero, inspectable = IntPtr.Zero;
            int featureLevel;
            try
            {
                Marshal.ThrowExceptionForHR(D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero,
                    0x20, IntPtr.Zero, 0, 7, out device, out featureLevel, out context));
                Guid iid = new Guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c");
                Marshal.ThrowExceptionForHR(Marshal.QueryInterface(device, ref iid, out dxgi));
                Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgi, out inspectable));
                return (IDirect3DDevice)Marshal.GetObjectForIUnknown(inspectable);
            }
            finally
            {
                if (inspectable != IntPtr.Zero) Marshal.Release(inspectable);
                if (dxgi != IntPtr.Zero) Marshal.Release(dxgi);
                if (context != IntPtr.Zero) Marshal.Release(context);
                if (device != IntPtr.Zero) Marshal.Release(device);
            }
        }
    }

    internal sealed class ObserverProgram
    {
        private readonly object gate = new object();
        private readonly BlockingCollection<Dictionary<string, object>> output =
            new BlockingCollection<Dictionary<string, object>>(2048);
        private readonly ManualResetEvent stopRequested = new ManualResetEvent(false);
        private readonly ManualResetEvent firstFrame = new ManualResetEvent(false);
        private readonly JavaScriptSerializer serializer = new JavaScriptSerializer();
        private Thread writer;
        private string reason;
        private Exception failure;
        private string failureCode;
        private bool ready;
        private bool stopping;
        private int frameCount;
        private long hwndValue;
        private long firstTimestamp;
        private long lastTimestamp;

        [DllImport("user32.dll", ExactSpelling = true)]
        private static extern bool IsWindow(IntPtr hwnd);
        [DllImport("user32.dll", ExactSpelling = true)]
        private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);

        [MTAThread]
        private static int Main(string[] args)
        {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            return new ObserverProgram().Run(args);
        }

        private int Run(string[] args)
        {
            writer = new Thread(WriteOutput);
            writer.IsBackground = true;
            writer.Start();
            TimestampCapture capture = null;
            int duration = 90000;
            long started = Stopwatch.GetTimestamp();
            try
            {
                bool sawHwnd = false;
                for (int index = 0; index < args.Length; index++)
                {
                    string option = args[index];
                    if (index + 1 >= args.Length) throw new ArgumentException("Every option requires a value.");
                    string value = args[++index];
                    if (option == "--hwnd")
                    {
                        if (sawHwnd) throw new ArgumentException("--hwnd was repeated.");
                        hwndValue = Int64.Parse(value, NumberStyles.None, CultureInfo.InvariantCulture);
                        sawHwnd = true;
                    }
                    else if (option == "--duration-ms") duration = Int32.Parse(value, NumberStyles.None, CultureInfo.InvariantCulture);
                    else throw new ArgumentException("Unknown option: " + option);
                }
                if (!sawHwnd || hwndValue <= 0 || hwndValue > UInt32.MaxValue)
                    throw new ArgumentException("Provide the existing XDE window handle with --hwnd.");
                if (duration < 100 || duration > 240000)
                    throw new ArgumentException("--duration-ms must be between 100 and 240000.");
                IntPtr hwnd = new IntPtr(unchecked((int)(uint)hwndValue));
                if (!IsWindow(hwnd)) throw new ArgumentException("The source window no longer exists.");
                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                using (Process process = Process.GetProcessById((int)pid))
                {
                    if (!String.Equals(process.ProcessName, "XDE", StringComparison.OrdinalIgnoreCase))
                        throw new ArgumentException("The source window must belong to the XDE emulator.");
                }
                Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
                {
                    e.Cancel = true;
                    RequestStop("cancel");
                };
                Thread input = new Thread(ReadInput);
                input.IsBackground = true;
                input.Start();
                capture = new TimestampCapture(OnFrame, delegate(Exception exception)
                {
                    Fail("CAPTURE_OBSERVER_ERROR", exception);
                });
                capture.Start(hwnd);
                int firstWait = Math.Min(10000, RemainingMilliseconds(started, duration));
                int firstResult = WaitHandle.WaitAny(new WaitHandle[] { stopRequested, firstFrame }, firstWait);
                if (firstResult == WaitHandle.WaitTimeout) Fail("CAPTURE_FIRST_FRAME_TIMEOUT", new TimeoutException("No WGC frame arrived before the deadline."));
                int remaining = RemainingMilliseconds(started, duration);
                if (!stopRequested.WaitOne(remaining)) RequestStop("duration");
            }
            catch (Exception exception)
            {
                Fail(exception is ArgumentException ? "INVALID_ARGUMENT" : "CAPTURE_OBSERVER_ERROR", exception);
            }
            finally
            {
                lock (gate) stopping = true;
                try { if (capture != null) capture.Dispose(); }
                catch (Exception exception) { Fail("CAPTURE_CLEANUP_FAILED", exception); }
                lock (gate)
                {
                    if (failure != null)
                        Queue(Map("event", "error", "code", failureCode,
                            "message", failure.Message, "hresult", "0x" + Marshal.GetHRForException(failure).ToString("X8")));
                    Queue(Map("event", "stopped", "reason", reason ?? "error", "frameCount", frameCount,
                        "ready", ready, "qpcFrequency", Number(Stopwatch.Frequency),
                        "stopQpcTicks", Number(Stopwatch.GetTimestamp()),
                        "firstSystemRelativeTicks", ready ? Number(firstTimestamp) : null,
                        "lastSystemRelativeTicks", ready ? Number(lastTimestamp) : null));
                    output.CompleteAdding();
                }
                // Never let a parent that stopped draining stdout keep a native
                // capture process alive indefinitely. The writer is background.
                if (!writer.Join(2000)) Fail("CAPTURE_OUTPUT_DRAIN_TIMEOUT",
                    new TimeoutException("The observer output did not drain before the cleanup deadline."));
            }
            return failure == null ? 0 : 1;
        }

        private static int RemainingMilliseconds(long started, int duration)
        {
            long elapsed = (Stopwatch.GetTimestamp() - started) * 1000 / Stopwatch.Frequency;
            return (int)Math.Max(0, duration - elapsed);
        }

        private void OnFrame(long timestamp, long arrival, int width, int height)
        {
            lock (gate)
            {
                if (stopping || stopRequested.WaitOne(0)) return;
                if (!ready)
                {
                    firstTimestamp = timestamp;
                    ready = true;
                    Queue(Frame("ready", 0, timestamp, arrival, width, height));
                }
                lastTimestamp = timestamp;
                Queue(Frame("frameClock", frameCount, timestamp, arrival, width, height));
                frameCount++;
                firstFrame.Set();
            }
        }

        private Dictionary<string, object> Frame(string type, int sequence, long timestamp, long arrival, int width, int height)
        {
            return Map("event", type, "sequence", sequence, "systemRelativeTicks", Number(timestamp),
                "observedQpcTicks", Number(arrival), "qpcFrequency", Number(Stopwatch.Frequency),
                "width", width, "height", height, "hwnd", Number(hwndValue), "supported", true);
        }

        private void Queue(Dictionary<string, object> value)
        {
            if (!output.TryAdd(value) && failure == null)
            {
                failure = new InvalidOperationException("The parent did not drain the bounded observer output queue.");
                failureCode = "CAPTURE_OUTPUT_BACKPRESSURE";
                reason = "error";
                stopRequested.Set();
            }
        }

        private void WriteOutput()
        {
            try
            {
                foreach (Dictionary<string, object> value in output.GetConsumingEnumerable())
                {
                    Console.WriteLine(serializer.Serialize(value));
                    Console.Out.Flush();
                }
            }
            catch (Exception exception) { Fail("CAPTURE_OUTPUT_CLOSED", exception); }
        }

        private void ReadInput()
        {
            try
            {
                string line;
                while ((line = Console.ReadLine()) != null)
                    if (line.Trim().Equals("q", StringComparison.OrdinalIgnoreCase) ||
                        line.Trim().Equals("stop", StringComparison.OrdinalIgnoreCase))
                    {
                        RequestStop("stdin-stop");
                        return;
                    }
                RequestStop("stdin-eof");
            }
            catch (Exception exception) { Fail("CAPTURE_INPUT_CLOSED", exception); }
        }

        private void RequestStop(string why)
        {
            lock (gate) { if (reason == null) reason = why; }
            stopRequested.Set();
        }

        private void Fail(string code, Exception exception)
        {
            lock (gate)
            {
                if (failure == null) { failure = exception; failureCode = code; }
                reason = "error";
            }
            stopRequested.Set();
        }

        private static string Number(long value) { return value.ToString(CultureInfo.InvariantCulture); }
        private static Dictionary<string, object> Map(params object[] pairs)
        {
            Dictionary<string, object> result = new Dictionary<string, object>();
            for (int index = 0; index < pairs.Length; index += 2) result.Add((string)pairs[index], pairs[index + 1]);
            return result;
        }
    }
}
