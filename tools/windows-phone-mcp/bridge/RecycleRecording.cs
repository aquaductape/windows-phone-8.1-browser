using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

// Windows 8+ recycle-only operation; non-recycle callbacks are canceled.
// No permanent-delete fallback, filesystem deletion, shell or elevation.
internal static class RecycleRecording
{
    private const int Abort = unchecked((int)0x80004004);
    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        [PreserveSig] int BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
        [PreserveSig] int GetParent(out IShellItem parent);
        [PreserveSig] int GetDisplayName(uint kind, out IntPtr name);
        [PreserveSig] int GetAttributes(uint mask, out uint attributes);
        [PreserveSig] int Compare(IShellItem other, uint hint, out int order);
    }
    [ComImport, Guid("947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOperation
    {
        [PreserveSig] int Advise(IFileOperationProgressSink sink, out uint cookie);
        [PreserveSig] int Unadvise(uint cookie);
        [PreserveSig] int SetOperationFlags(uint flags);
        [PreserveSig] int SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)] string message);
        [PreserveSig] int SetProgressDialog(IntPtr dialog);
        [PreserveSig] int SetProperties(IntPtr properties);
        [PreserveSig] int SetOwnerWindow(IntPtr window);
        [PreserveSig] int ApplyPropertiesToItem(IShellItem item);
        [PreserveSig] int ApplyPropertiesToItems(IntPtr items);
        [PreserveSig] int RenameItem(IShellItem item, [MarshalAs(UnmanagedType.LPWStr)] string name, IFileOperationProgressSink sink);
        [PreserveSig] int RenameItems(IntPtr items, [MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int MoveItem(IShellItem item, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string name, IFileOperationProgressSink sink);
        [PreserveSig] int MoveItems(IntPtr items, IShellItem destination);
        [PreserveSig] int CopyItem(IShellItem item, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string name, IFileOperationProgressSink sink);
        [PreserveSig] int CopyItems(IntPtr items, IShellItem destination);
        [PreserveSig] int DeleteItem(IShellItem item, IFileOperationProgressSink sink);
        [PreserveSig] int DeleteItems(IntPtr items);
        [PreserveSig] int NewItem(IShellItem destination, uint attributes, [MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.LPWStr)] string template, IFileOperationProgressSink sink);
        [PreserveSig] int PerformOperations();
        [PreserveSig] int GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
    }
    [ComVisible(true), Guid("04B0F1A7-9490-44BC-96E1-4296A31252E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOperationProgressSink
    {
        [PreserveSig] int StartOperations();
        [PreserveSig] int FinishOperations(int result);
        [PreserveSig] int PreRenameItem(uint flags, IShellItem item, [MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int PostRenameItem(uint flags, IShellItem item, [MarshalAs(UnmanagedType.LPWStr)] string name, int result, IShellItem created);
        [PreserveSig] int PreMoveItem(uint flags, IShellItem item, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int PostMoveItem(uint flags, IShellItem item, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string name, int result, IShellItem created);
        [PreserveSig] int PreCopyItem(uint flags, IShellItem item, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int PostCopyItem(uint flags, IShellItem item, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string name, int result, IShellItem created);
        [PreserveSig] int PreDeleteItem(uint flags, IShellItem item);
        [PreserveSig] int PostDeleteItem(uint flags, IShellItem item, int result, IShellItem recycled);
        [PreserveSig] int PreNewItem(uint flags, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int PostNewItem(uint flags, IShellItem destination, [MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.LPWStr)] string template, uint attributes, int result, IShellItem created);
        [PreserveSig] int UpdateProgress(uint total, uint completed);
        [PreserveSig] int ResetTimer();
        [PreserveSig] int PauseTimer();
        [PreserveSig] int ResumeTimer();
    }
    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    private sealed class RecycleGuard : IFileOperationProgressSink
    {
        private readonly string expected;
        internal bool Recycled;
        internal int Result;
        internal RecycleGuard(string directory) { expected = directory; }
        public int StartOperations() { return 0; }
        public int FinishOperations(int result) { Result = result; return 0; }
        public int PreDeleteItem(uint flags, IShellItem item)
        {
            // A fallback request without TSF_DELETE_RECYCLE_IF_POSSIBLE is vetoed.
            if ((flags & 0x80) == 0) return Abort;
            IntPtr name = IntPtr.Zero;
            try
            {
                Check(item.GetDisplayName(0x80058000, out name)); // SIGDN_FILESYSPATH
                return String.Equals(Path.GetFullPath(Marshal.PtrToStringUni(name)), expected, StringComparison.OrdinalIgnoreCase) ? 0 : Abort;
            }
            catch { return Abort; }
            finally { if (name != IntPtr.Zero) Marshal.FreeCoTaskMem(name); }
        }
        public int PostDeleteItem(uint flags, IShellItem item, int result, IShellItem recycled)
        {
            Result = result;
            Recycled = result >= 0 && recycled != null && (flags & 0x80) != 0;
            return Recycled ? 0 : result < 0 ? result : Abort;
        }
        public int PreRenameItem(uint f, IShellItem i, string n) { return Abort; }
        public int PostRenameItem(uint f, IShellItem i, string n, int r, IShellItem c) { return Abort; }
        public int PreMoveItem(uint f, IShellItem i, IShellItem d, string n) { return Abort; }
        public int PostMoveItem(uint f, IShellItem i, IShellItem d, string n, int r, IShellItem c) { return Abort; }
        public int PreCopyItem(uint f, IShellItem i, IShellItem d, string n) { return Abort; }
        public int PostCopyItem(uint f, IShellItem i, IShellItem d, string n, int r, IShellItem c) { return Abort; }
        public int PreNewItem(uint f, IShellItem d, string n) { return Abort; }
        public int PostNewItem(uint f, IShellItem d, string n, string t, uint a, int r, IShellItem c) { return Abort; }
        public int UpdateProgress(uint t, uint c) { return 0; }
        public int ResetTimer() { return 0; }
        public int PauseTimer() { return 0; }
        public int ResumeTimer() { return 0; }
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
    private static extern int SHCreateItemFromParsingName(string name, IntPtr bindContext, ref Guid iid, out IShellItem item);
    private static void Check(int result) { if (result < 0) Marshal.ThrowExceptionForHR(result); }
    private static void Release(object value) { if (value != null && Marshal.IsComObject(value)) Marshal.ReleaseComObject(value); }
    private static void CheckTree(string directory, Stopwatch elapsed, ref int entries)
    {
        if (++entries > 150000 || elapsed.ElapsedMilliseconds > 10000) throw new IOException("The recording safety check exceeded its limit.");
        if ((File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0) throw new IOException("Linked recording files cannot be recycled.");
        foreach (string child in Directory.EnumerateFileSystemEntries(directory))
        {
            if (++entries > 150000 || elapsed.ElapsedMilliseconds > 10000) throw new IOException("The recording safety check exceeded its limit.");
            FileAttributes attributes = File.GetAttributes(child);
            if ((attributes & FileAttributes.ReparsePoint) != 0) throw new IOException("Linked recording files cannot be recycled.");
            if ((attributes & FileAttributes.Directory) != 0) CheckTree(child, elapsed, ref entries);
        }
    }
    [STAThread]
    private static int Main(string[] args)
    {
        IShellItem item = null;
        IFileOperation operation = null;
        try
        {
            if (args.Length != 1) throw new ArgumentException("Supply one saved recording folder.");
            string directory = Path.GetFullPath(args[0]).TrimEnd(Path.DirectorySeparatorChar);
            if (!Path.IsPathRooted(args[0]) || !Regex.IsMatch(Path.GetFileName(directory), "-[a-f0-9]{32}$")) throw new ArgumentException("This is not a saved recording folder.");
            if (!Directory.Exists(directory)) throw new IOException("The recording folder is missing.");
            if (new DriveInfo(Path.GetPathRoot(directory)).DriveType != DriveType.Fixed) throw new IOException("Only a local fixed drive with a Recycle Bin is supported.");
            if (Environment.OSVersion.Version < new Version(6, 2)) throw new IOException("Recycle-only recording deletion requires Windows 8 or later.");
            for (string ancestor = directory; ancestor != null; ancestor = Path.GetDirectoryName(ancestor))
                if ((File.GetAttributes(ancestor) & FileAttributes.ReparsePoint) != 0) throw new IOException("The recording path contains a link.");
            int entries = 0;
            CheckTree(directory, Stopwatch.StartNew(), ref entries);
            Guid shellItem = typeof(IShellItem).GUID;
            Check(SHCreateItemFromParsingName(directory, IntPtr.Zero, ref shellItem, out item));
            operation = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3AD05575-8857-4850-9277-11B85BDB8E09")));
            // RECYCLEONDELETE | ADDUNDORECORD | EARLYFAILURE | NOERRORUI |
            // NOCONFIRMATION | SILENT. No elevation or permanent-delete retry.
            Check(operation.SetOperationFlags(0x20180414));
            RecycleGuard guard = new RecycleGuard(directory);
            Check(operation.DeleteItem(item, guard));
            int performed = operation.PerformOperations();
            bool aborted;
            Check(operation.GetAnyOperationsAborted(out aborted));
            Check(performed);
            if (aborted || !guard.Recycled || guard.Result < 0 || Directory.Exists(directory)) throw new IOException("Windows did not confirm a recycled item.");
            Console.WriteLine(new JavaScriptSerializer().Serialize(new { recycled = true }));
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine(new JavaScriptSerializer().Serialize(new { recycled = false, error = error.Message }));
            return 1;
        }
        finally { Release(operation); Release(item); }
    }
}

