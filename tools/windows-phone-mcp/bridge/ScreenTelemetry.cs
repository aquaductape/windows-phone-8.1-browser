// Offline, local-only OCR for original PNG frames selected from a recording.
// This helper does not capture screens, attach to the emulator, or send input.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage;
using Windows.Storage.Streams;

namespace WindowsPhoneMcp.Recording
{
    internal static class ScreenTelemetry
    {
        private const int MaxLineCharacters = 4096;
        private const long MaxPngBytes = 32L * 1024L * 1024L;
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024, RecursionLimit = 16 };
        private static OcrEngine engine;
        private static string languageSelection;

        [MTAThread]
        private static int Main()
        {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            string line;
            while ((line = ReadBoundedLine()) != null)
            {
                object id = null;
                try
                {
                    if (String.IsNullOrWhiteSpace(line)) continue;
                    Dictionary<string, object> request = Json.Deserialize<Dictionary<string, object>>(line);
                    object pathValue;
                    if (request == null || !request.TryGetValue("id", out id) || !(id is string)
                        || ((string)id).Length > 100 || !request.TryGetValue("path", out pathValue) || !(pathValue is string))
                        throw new TelemetryException("INVALID_OCR_REQUEST", "Provide a string id and an absolute original PNG path.");
                    string filename = ValidatePng((string)pathValue);
                    Dictionary<string, object> result = Recognize(filename).GetAwaiter().GetResult();
                    Write(new Dictionary<string, object> { { "id", id }, { "ok", true }, { "result", result } });
                }
                catch (Exception error)
                {
                    while (error is AggregateException && error.InnerException != null) error = error.InnerException;
                    TelemetryException known = error as TelemetryException;
                    Write(new Dictionary<string, object> { { "id", id }, { "ok", false }, { "error", new Dictionary<string, object> {
                        { "code", known == null ? "OCR_FAILED" : known.Code }, { "message", error.Message } } } });
                }
            }
            return 0;
        }

        private static string ReadBoundedLine()
        {
            StringBuilder line = new StringBuilder();
            bool overflow = false;
            int value;
            while ((value = Console.In.Read()) != -1)
            {
                if (value == '\n') break;
                if (value == '\r') continue;
                if (line.Length < MaxLineCharacters) line.Append((char)value); else overflow = true;
            }
            if (value == -1 && line.Length == 0 && !overflow) return null;
            if (overflow)
            {
                Write(new Dictionary<string, object> { { "id", null }, { "ok", false }, { "error", new Dictionary<string, object> {
                    { "code", "OCR_REQUEST_TOO_LARGE" }, { "message", "OCR request line exceeded its size limit." } } } });
                return "";
            }
            return line.ToString();
        }

        private static string ValidatePng(string filename)
        {
            if (filename.Length == 0 || filename.Length > 2048 || !Path.IsPathRooted(filename)
                || !String.Equals(Path.GetExtension(filename), ".png", StringComparison.OrdinalIgnoreCase))
                throw new TelemetryException("INVALID_OCR_PATH", "OCR requires an absolute original PNG path.");
            filename = Path.GetFullPath(filename);
            FileInfo info = new FileInfo(filename);
            if (!info.Exists || info.Length < 24 || info.Length > MaxPngBytes)
                throw new TelemetryException("INVALID_OCR_PNG", "PNG file is missing, empty, or exceeds the 32 MiB limit.");
            byte[] signature = new byte[24];
            using (FileStream stream = File.OpenRead(filename)) if (stream.Read(signature, 0, signature.Length) != signature.Length)
                throw new TelemetryException("INVALID_OCR_PNG", "PNG header is incomplete.");
            byte[] expected = new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 };
            for (int i = 0; i < expected.Length; i++) if (signature[i] != expected[i])
                throw new TelemetryException("INVALID_OCR_PNG", "The frame does not have a PNG signature.");
            uint width = BigEndianUInt(signature, 16), height = BigEndianUInt(signature, 20);
            if (width == 0 || height == 0 || width > 4096 || height > 4096 || (ulong)width * height > 16000000UL)
                throw new TelemetryException("OCR_IMAGE_DIMENSIONS", "Original PNG dimensions exceed the OCR resource limit.");
            return filename;
        }

        private static uint BigEndianUInt(byte[] bytes, int offset)
        { return ((uint)bytes[offset] << 24) | ((uint)bytes[offset + 1] << 16) | ((uint)bytes[offset + 2] << 8) | bytes[offset + 3]; }

        private static void EnsureEngine()
        {
            if (engine != null) return;
            Language english = new Language("en-US");
            if (OcrEngine.IsLanguageSupported(english))
            { engine = OcrEngine.TryCreateFromLanguage(english); languageSelection = "en-US_when_available"; }
            if (engine == null)
            { engine = OcrEngine.TryCreateFromUserProfileLanguages(); languageSelection = "user_profile_fallback"; }
            if (engine == null) throw new TelemetryException("OCR_LANGUAGE_UNAVAILABLE", "No installed Windows OCR recognizer is available. Video and gesture telemetry remain usable.");
        }

        private static async Task<Dictionary<string, object>> Recognize(string filename)
        {
            EnsureEngine();
            Stopwatch timer = Stopwatch.StartNew();
            StorageFile file = await StorageFile.GetFileFromPathAsync(filename);
            using (IRandomAccessStream stream = await file.OpenReadAsync())
            {
                BitmapDecoder decoder = await BitmapDecoder.CreateAsync(BitmapDecoder.PngDecoderId, stream);
                if (decoder.PixelWidth > OcrEngine.MaxImageDimension || decoder.PixelHeight > OcrEngine.MaxImageDimension)
                    throw new TelemetryException("OCR_IMAGE_DIMENSIONS", "Original image exceeds the installed OCR engine's native-dimension limit; no resize was applied.");
                using (SoftwareBitmap bitmap = await decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore))
                {
                    OcrResult result = await engine.RecognizeAsync(bitmap);
                    List<object> lines = new List<object>();
                    int wordCount = 0;
                    foreach (OcrLine line in result.Lines)
                    {
                        if (lines.Count >= 512) break;
                        List<object> words = new List<object>();
                        foreach (OcrWord word in line.Words)
                        {
                            if (++wordCount > 4096) break;
                            Windows.Foundation.Rect bounds = word.BoundingRect;
                            words.Add(new Dictionary<string, object> { { "text", Limit(word.Text, 1024) },
                                { "x", bounds.X }, { "y", bounds.Y }, { "width", bounds.Width }, { "height", bounds.Height } });
                        }
                        lines.Add(new Dictionary<string, object> { { "text", Limit(line.Text, 4096) }, { "words", words } });
                    }
                    return new Dictionary<string, object> { { "source", "windows_media_ocr" }, { "confidence", null },
                        { "language", engine.RecognizerLanguage.LanguageTag }, { "languageSelection", languageSelection },
                        { "width", bitmap.PixelWidth }, { "height", bitmap.PixelHeight }, { "text", Limit(result.Text, 32768) },
                        { "textAngleDegrees", result.TextAngle.HasValue ? (object)result.TextAngle.Value : null },
                        { "lines", lines }, { "durationMs", timer.Elapsed.TotalMilliseconds },
                        { "truncated", result.Text.Length > 32768 || result.Lines.Count > 512 || wordCount > 4096 },
                        { "guestAppIdentityConfirmed", false } };
                }
            }
        }

        private static string Limit(string value, int maximum) { return value.Length > maximum ? value.Substring(0, maximum) : value; }
        private static void Write(object value) { Console.WriteLine(Json.Serialize(value)); Console.Out.Flush(); }
        private sealed class TelemetryException : Exception
        {
            internal readonly string Code;
            internal TelemetryException(string code, string message) : base(message) { Code = code; }
        }
    }
}
