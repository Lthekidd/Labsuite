using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace LabDisplayHelper
{
    class Program
    {
        // ── DPI Awareness ──────────────────────────────────────────────────────
        [DllImport("user32.dll")]
        static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();

        // ── CCD (Connecting and Configuring Displays) ──────────────────────────
        const uint QDC_ALL_PATHS = 0x00000001;
        const uint QDC_ONLY_ACTIVE_PATHS = 0x00000002;
        const uint QDC_DATABASE_CURRENT = 0x00000004;

        const uint DISPLAYCONFIG_PATH_ACTIVE = 0x00000001;
        const uint DISPLAYCONFIG_PATH_MODE_IDX_INVALID = 0xFFFFFFFF;

        const uint SDC_TOPOLOGY_INTERNAL = 0x00000001;
        const uint SDC_TOPOLOGY_CLONE = 0x00000002;
        const uint SDC_TOPOLOGY_EXTEND = 0x00000004;
        const uint SDC_TOPOLOGY_EXTERNAL = 0x00000008;
        const uint SDC_APPLY = 0x00000080;
        const uint SDC_USE_SUPPLIED_DISPLAY_CONFIG = 0x00000020;
        const uint SDC_ALLOW_CHANGES = 0x00000400;
        const uint SDC_SAVE_TO_DATABASE = 0x00000200;

        const uint DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE = 1;
        const uint DISPLAYCONFIG_MODE_INFO_TYPE_TARGET = 2;
        const uint DISPLAYCONFIG_MODE_INFO_TYPE_DESKTOP_IMAGE = 3;

        const uint DISPLAYCONFIG_PIXELFORMAT_32BPP = 4;

        const int DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME = 1;
        const int DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME = 2;
        const int DISPLAYCONFIG_DEVICE_INFO_GET_ADAPTER_NAME = 4;
        const int DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO = 9;
        const int DISPLAYCONFIG_DEVICE_INFO_GET_SDR_WHITE_LEVEL = 11;
        const int DISPLAYCONFIG_DEVICE_INFO_GET_DPI_SCALE = -3;
        const int DISPLAYCONFIG_DEVICE_INFO_SET_DPI_SCALE = -4;

        static readonly int[] DPI_SCALE_VALUES = new int[] { 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500 };

        [StructLayout(LayoutKind.Sequential)]
        public struct LUID
        {
            public uint LowPart;
            public int HighPart;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_RATIONAL
        {
            public uint Numerator;
            public uint Denominator;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct POINTL
        {
            public int x;
            public int y;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_2DREGION
        {
            public uint cx;
            public uint cy;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_PATH_SOURCE_INFO
        {
            public LUID adapterId;
            public uint id;
            public uint modeInfoIdx;
            public uint statusFlags;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_PATH_TARGET_INFO
        {
            public LUID adapterId;
            public uint id;
            public uint modeInfoIdx;
            public uint outputTechnology;
            public uint rotation;
            public uint scaling;
            public DISPLAYCONFIG_RATIONAL refreshRate;
            public uint scanLineOrdering;
            [MarshalAs(UnmanagedType.Bool)]
            public bool targetAvailable;
            public uint statusFlags;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_PATH_INFO
        {
            public DISPLAYCONFIG_PATH_SOURCE_INFO sourceInfo;
            public DISPLAYCONFIG_PATH_TARGET_INFO targetInfo;
            public uint flags;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_VIDEO_SIGNAL_INFO
        {
            public ulong pixelRate;
            public DISPLAYCONFIG_RATIONAL hSyncFreq;
            public DISPLAYCONFIG_RATIONAL vSyncFreq;
            public DISPLAYCONFIG_2DREGION activeSize;
            public DISPLAYCONFIG_2DREGION totalSize;
            public uint videoStandard;
            public uint scanLineOrdering;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_SOURCE_MODE
        {
            public uint width;
            public uint height;
            public uint pixelFormat;
            public POINTL position;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_DESKTOP_IMAGE_INFO
        {
            public POINTL PathSourceSize;
            public RECT DesktopImageRegion;
            public RECT DesktopImageClip;
        }

        [StructLayout(LayoutKind.Explicit)]
        public struct DISPLAYCONFIG_MODE_INFO_UNION
        {
            [FieldOffset(0)]
            public DISPLAYCONFIG_VIDEO_SIGNAL_INFO targetMode;
            [FieldOffset(0)]
            public DISPLAYCONFIG_SOURCE_MODE sourceMode;
            [FieldOffset(0)]
            public DISPLAYCONFIG_DESKTOP_IMAGE_INFO desktopImageInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_MODE_INFO
        {
            public uint infoType;
            public uint id;
            public LUID adapterId;
            public DISPLAYCONFIG_MODE_INFO_UNION union;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_DEVICE_INFO_HEADER
        {
            public int type;
            public uint size;
            public LUID adapterId;
            public uint id;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct DISPLAYCONFIG_SOURCE_DEVICE_NAME
        {
            public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string viewGdiDeviceName;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct DISPLAYCONFIG_TARGET_DEVICE_NAME
        {
            public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
            public uint flags;
            public uint outputTechnology;
            public ushort edidManufactureId;
            public ushort edidProductCodeId;
            public uint connectorInstance;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)]
            public string monitorFriendlyDeviceName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string monitorDevicePath;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct DISPLAYCONFIG_ADAPTER_NAME
        {
            public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string adapterDevicePath;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO
        {
            public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
            public uint value;
            public uint colorEncoding;
            public int bitsPerColorChannel;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_SDR_WHITE_LEVEL
        {
            public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
            public uint SDRWhiteLevel;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_SOURCE_DPI_SCALE_GET
        {
            public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
            public int minScaleRel;
            public int curScaleRel;
            public int maxScaleRel;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct DISPLAYCONFIG_SOURCE_DPI_SCALE_SET
        {
            public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
            public int scaleRel;
        }

        [DllImport("user32.dll")]
        static extern int GetDisplayConfigBufferSizes(uint flags, out uint numPathArrayElements, out uint numModeInfoArrayElements);

        [DllImport("user32.dll")]
        static extern int QueryDisplayConfig(uint flags, ref uint numPathArrayElements, [Out] DISPLAYCONFIG_PATH_INFO[] pathArray, ref uint numModeInfoArrayElements, [Out] DISPLAYCONFIG_MODE_INFO[] modeInfoArray, IntPtr currentTopologyId);

        [DllImport("user32.dll")]
        static extern int SetDisplayConfig(uint numPathArrayElements, [In] DISPLAYCONFIG_PATH_INFO[] pathArray, uint numModeInfoArrayElements, [In] DISPLAYCONFIG_MODE_INFO[] modeInfoArray, uint flags);

        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_SOURCE_DEVICE_NAME requestPacket);

        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_TARGET_DEVICE_NAME requestPacket);

        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_ADAPTER_NAME requestPacket);

        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO requestPacket);

        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_SDR_WHITE_LEVEL requestPacket);

        [DllImport("user32.dll")]
        static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_SOURCE_DPI_SCALE_GET requestPacket);

        [DllImport("user32.dll")]
        static extern int DisplayConfigSetDeviceInfo(ref DISPLAYCONFIG_SOURCE_DPI_SCALE_SET setPacket);

        // ── GDI / EnumDisplayMonitors / EnumDisplaySettings ────────────────────
        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int left;
            public int top;
            public int right;
            public int bottom;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct MONITORINFOEX
        {
            public int cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string szDevice;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct DISPLAY_DEVICE
        {
            public int cb;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string DeviceName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceString;
            public uint StateFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceID;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceKey;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct DEVMODE
        {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string dmDeviceName;
            public ushort dmSpecVersion;
            public ushort dmDriverVersion;
            public ushort dmSize;
            public ushort dmDriverExtra;
            public uint dmFields;
            public int dmPositionX;
            public int dmPositionY;
            public uint dmDisplayOrientation;
            public uint dmDisplayFixedOutput;
            public short dmColor;
            public short dmDuplex;
            public short dmYResolution;
            public short dmTTOption;
            public short dmCollate;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string dmFormName;
            public ushort dmLogPixels;
            public uint dmBitsPerPel;
            public uint dmPelsWidth;
            public uint dmPelsHeight;
            public uint dmDisplayFlags;
            public uint dmDisplayFrequency;
            public uint dmICMMethod;
            public uint dmICMIntent;
            public uint dmMediaType;
            public uint dmDitherType;
            public uint dmReserved1;
            public uint dmReserved2;
            public uint dmPanningWidth;
            public uint dmPanningHeight;
        }

        const int ENUM_CURRENT_SETTINGS = -1;
        const int MONITORINFOF_PRIMARY = 1;

        delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, ref RECT lprcMonitor, IntPtr dwData);

        [DllImport("user32.dll")]
        static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprcClip, MonitorEnumProc lpfnEnum, IntPtr dwData);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFOEX lpmi);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern bool EnumDisplayDevices(string lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern bool EnumDisplaySettings(string lpszDeviceName, int iModeNum, ref DEVMODE lpDevMode);

        // ── DDC/CI (dxva2.dll) ─────────────────────────────────────────────────
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PHYSICAL_MONITOR
        {
            public IntPtr hPhysicalMonitor;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string szPhysicalMonitorDescription;
        }

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, out uint pdwNumberOfPhysicalMonitors);

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, uint dwPhysicalMonitorArraySize, [Out] PHYSICAL_MONITOR[] pPhysicalMonitorArray);

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool DestroyPhysicalMonitors(uint dwPhysicalMonitorArraySize, [In] PHYSICAL_MONITOR[] pPhysicalMonitorArray);

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool GetMonitorBrightness(IntPtr hMonitor, out uint pdwMinimumBrightness, out uint pdwCurrentBrightness, out uint pdwMaximumBrightness);

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool SetMonitorBrightness(IntPtr hMonitor, uint dwNewBrightness);

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool GetMonitorContrast(IntPtr hMonitor, out uint pdwMinimumContrast, out uint pdwCurrentContrast, out uint pdwMaximumContrast);

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool SetMonitorContrast(IntPtr hMonitor, uint dwNewContrast);

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool GetVCPFeatureAndVCPFeatureReply(IntPtr hMonitor, byte bVCPCode, IntPtr pvct, out uint pdwCurrentValue, out uint pdwMaximumValue);

        [DllImport("dxva2.dll", SetLastError = true)]
        static extern bool SetVCPFeature(IntPtr hMonitor, byte bVCPCode, uint dwNewValue);

        // ── Gamma Ramp (gdi32.dll) ─────────────────────────────────────────────
        [StructLayout(LayoutKind.Sequential)]
        public struct RAMP
        {
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 256)]
            public ushort[] Red;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 256)]
            public ushort[] Green;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 256)]
            public ushort[] Blue;
        }

        [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr CreateDC(string lpszDriver, string lpszDevice, string lpszOutput, IntPtr lpInitData);

        [DllImport("gdi32.dll")]
        static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        static extern bool SetDeviceGammaRamp(IntPtr hDC, ref RAMP lpRamp);

        // ── Window & Cursor Management ─────────────────────────────────────────
        delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        public struct WINDOWPLACEMENT
        {
            public int length;
            public int flags;
            public int showCmd;
            public POINTL ptMinPosition;
            public POINTL ptMaxPosition;
            public RECT rcNormalPosition;
        }

        [DllImport("user32.dll")]
        static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);

        [DllImport("user32.dll")]
        static extern bool SetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);

        [DllImport("user32.dll")]
        static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

        [DllImport("user32.dll")]
        static extern IntPtr MonitorFromPoint(POINTL pt, uint dwFlags);

        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        static extern bool GetCursorPos(out POINTL lpPoint);

        [DllImport("user32.dll")]
        static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        static extern uint GetPixel(IntPtr hdc, int nXPos, int nYPos);

        const int GWL_EXSTYLE = -20;
        const int WS_EX_TOOLWINDOW = 0x00000080;
        const int WS_EX_TOPMOST = 0x00000008;
        const uint SWP_NOSIZE = 0x0001;
        const uint SWP_NOMOVE = 0x0002;
        const uint SWP_NOZORDER = 0x0004;
        const uint SWP_NOACTIVATE = 0x0010;
        const uint MONITOR_DEFAULTTONULL = 0;
        const uint MONITOR_DEFAULTTOPRIMARY = 1;
        static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);

        static readonly JavaScriptSerializer Json = new JavaScriptSerializer() { MaxJsonLength = 64 * 1024 * 1024 };

        static void Main(string[] args)
        {
            Console.OutputEncoding = Encoding.UTF8;
            Console.InputEncoding = Encoding.UTF8;
            try
            {
                SetProcessDpiAwarenessContext(new IntPtr(-4));
            }
            catch
            {
                try { SetProcessDPIAware(); } catch { }
            }

            string command = args.Length > 0 ? args[0].ToLowerInvariant() : "inspect";
            try
            {
                object result;
                switch (command)
                {
                    case "inspect":
                        result = HandleInspect(true);
                        break;
                    case "apply-topology":
                        result = HandleApplyTopology();
                        break;
                    case "restore-snapshot":
                        result = HandleRestoreSnapshot();
                        break;
                    case "set-brightness":
                        result = HandleSetBrightness(GetArg(args, "--key"), int.Parse(GetArg(args, "--value") ?? "50"));
                        break;
                    case "set-contrast":
                        result = HandleSetContrast(GetArg(args, "--key"), int.Parse(GetArg(args, "--value") ?? "50"));
                        break;
                    case "set-input":
                        result = HandleSetInput(GetArg(args, "--key"), uint.Parse(GetArg(args, "--vcp") ?? "15"));
                        break;
                    case "set-gamma":
                        result = HandleSetGamma(args);
                        break;
                    case "snapshot-windows":
                        result = HandleSnapshotWindows();
                        break;
                    case "restore-windows":
                        result = HandleRestoreWindows();
                        break;
                    case "snap-windows":
                        result = HandleSnapWindows();
                        break;
                    case "gather-windows":
                        result = HandleGatherWindows();
                        break;
                    case "toggle-topmost":
                        result = HandleToggleTopmost();
                        break;
                    case "cursor-pixel":
                        result = HandleCursorPixel();
                        break;
                    case "zone-watcher":
                        RunZoneWatcher(args.Length > 1 && args[1] == "--debug");
                        return;
                    default:
                        result = new Dictionary<string, object> { { "ok", false }, { "error", "Unknown command: " + command } };
                        break;
                }
                Console.WriteLine(Json.Serialize(result));
            }
            catch (Exception ex)
            {
                var err = new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", ex.Message },
                    { "stack", ex.StackTrace }
                };
                Console.WriteLine(Json.Serialize(err));
                Environment.ExitCode = 1;
            }
        }

        static string GetArg(string[] args, string name)
        {
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase))
                {
                    return args[i + 1];
                }
            }
            return null;
        }

        static bool HasFlag(string[] args, string name)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        // ── Helpers for CCD & Monitors ─────────────────────────────────────────
        static string OutputTechName(uint tech)
        {
            switch (tech)
            {
                case 0: return "VGA";
                case 1: return "S-Video";
                case 2: return "Composite";
                case 3: return "Component";
                case 4: return "DVI";
                case 5: return "HDMI";
                case 6: return "LVDS";
                case 8: return "D-Jpn";
                case 9: return "SDI";
                case 10: return "DisplayPort (External)";
                case 11: return "DisplayPort (Embedded)";
                case 12: return "UDI (External)";
                case 13: return "UDI (Embedded)";
                case 14: return "SDTV Dongle";
                case 15: return "Miracast";
                case 16: return "Indirect Wired";
                case 0x80000000: return "Internal";
                default: return "Display Output (" + tech + ")";
            }
        }

        static int RotationToDegrees(uint rot)
        {
            switch (rot)
            {
                case 1: return 0;
                case 2: return 90;
                case 3: return 180;
                case 4: return 270;
                default: return 0;
            }
        }

        static uint DegreesToRotation(int deg)
        {
            switch (((deg % 360) + 360) % 360)
            {
                case 90: return 2;
                case 180: return 3;
                case 270: return 4;
                default: return 1;
            }
        }

        static string ScalingName(uint scaling)
        {
            switch (scaling)
            {
                case 1: return "Identity";
                case 2: return "Centered";
                case 3: return "Stretched";
                case 4: return "Aspect Ratio Preserved";
                case 5: return "Custom";
                case 128: return "Preferred";
                default: return "Unspecified";
            }
        }

        static string ColorEncodingName(uint enc)
        {
            switch (enc)
            {
                case 0: return "RGB";
                case 1: return "YCbCr444";
                case 2: return "YCbCr422";
                case 3: return "YCbCr420";
                case 4: return "Intensity";
                default: return "RGB";
            }
        }

        static string InputSourceName(uint code)
        {
            switch (code)
            {
                case 1: return "VGA 1";
                case 2: return "VGA 2";
                case 3: return "DVI 1";
                case 4: return "DVI 2";
                case 15: return "DisplayPort 1";
                case 16: return "DisplayPort 2";
                case 17: return "HDMI 1";
                case 18: return "HDMI 2";
                case 27: return "USB-C / Thunderbolt";
                default: return "Input #" + code;
            }
        }

        class HMonitorInfo
        {
            public IntPtr Handle;
            public string GdiDeviceName;
            public RECT Bounds;
            public RECT WorkArea;
            public bool IsPrimary;
        }

        static List<HMonitorInfo> GetActiveHMonitors()
        {
            var list = new List<HMonitorInfo>();
            EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr hMon, IntPtr hdc, ref RECT rc, IntPtr data)
            {
                var mi = new MONITORINFOEX();
                mi.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
                if (GetMonitorInfo(hMon, ref mi))
                {
                    list.Add(new HMonitorInfo
                    {
                        Handle = hMon,
                        GdiDeviceName = mi.szDevice,
                        Bounds = mi.rcMonitor,
                        WorkArea = mi.rcWork,
                        IsPrimary = (mi.dwFlags & MONITORINFOF_PRIMARY) != 0
                    });
                }
                return true;
            }, IntPtr.Zero);
            return list;
        }

        static Dictionary<string, string> GetAdapterGpuNames()
        {
            var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                for (uint i = 0; i < 32; i++)
                {
                    var dd = new DISPLAY_DEVICE();
                    dd.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
                    if (!EnumDisplayDevices(null, i, ref dd, 0)) break;
                    if (!string.IsNullOrEmpty(dd.DeviceName) && !string.IsNullOrEmpty(dd.DeviceString))
                    {
                        map[dd.DeviceName] = dd.DeviceString;
                    }
                }
            }
            catch { }
            return map;
        }

        static DISPLAYCONFIG_TARGET_DEVICE_NAME GetTargetDeviceName(LUID adapterId, uint targetId)
        {
            var req = new DISPLAYCONFIG_TARGET_DEVICE_NAME();
            req.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
            req.header.size = (uint)Marshal.SizeOf(typeof(DISPLAYCONFIG_TARGET_DEVICE_NAME));
            req.header.adapterId = adapterId;
            req.header.id = targetId;
            DisplayConfigGetDeviceInfo(ref req);
            return req;
        }

        static string GetSourceGdiName(LUID adapterId, uint sourceId)
        {
            var req = new DISPLAYCONFIG_SOURCE_DEVICE_NAME();
            req.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
            req.header.size = (uint)Marshal.SizeOf(typeof(DISPLAYCONFIG_SOURCE_DEVICE_NAME));
            req.header.adapterId = adapterId;
            req.header.id = sourceId;
            if (DisplayConfigGetDeviceInfo(ref req) == 0)
            {
                return req.viewGdiDeviceName;
            }
            return null;
        }

        static Dictionary<string, object> ReadEdidFromRegistry(string monitorDevicePath, int curWidth, int curHeight)
        {
            var info = new Dictionary<string, object>();
            if (string.IsNullOrEmpty(monitorDevicePath)) return info;
            try
            {
                // Format: \\?\DISPLAY#DELA1B2#5&1234abcd&0&UID4356#{guid}
                string trimmed = monitorDevicePath;
                if (trimmed.StartsWith("\\\\?\\", StringComparison.OrdinalIgnoreCase))
                    trimmed = trimmed.Substring(4);
                string[] parts = trimmed.Split('#');
                if (parts.Length < 3) return info;

                string regPath = @"SYSTEM\CurrentControlSet\Enum\" + parts[0] + @"\" + parts[1] + @"\" + parts[2] + @"\Device Parameters";
                using (var key = Registry.LocalMachine.OpenSubKey(regPath))
                {
                    if (key == null) return info;
                    byte[] edid = key.GetValue("EDID") as byte[];
                    if (edid == null || edid.Length < 128) return info;

                    ushort mfgRaw = (ushort)((edid[8] << 8) | edid[9]);
                    char c1 = (char)(((mfgRaw >> 10) & 0x1F) + 64);
                    char c2 = (char)(((mfgRaw >> 5) & 0x1F) + 64);
                    char c3 = (char)((mfgRaw & 0x1F) + 64);
                    string mfgId = new string(new char[] { c1, c2, c3 });

                    ushort prodCode = (ushort)(edid[10] | (edid[11] << 8));
                    uint serialNum = BitConverter.ToUInt32(edid, 12);
                    int mfgWeek = edid[16];
                    int mfgYear = 1990 + edid[17];
                    int physWidthCm = edid[21];
                    int physHeightCm = edid[22];

                    string monitorName = null;
                    string serialStr = null;
                    for (int off = 54; off <= 108; off += 18)
                    {
                        if (edid[off] == 0 && edid[off + 1] == 0 && edid[off + 2] == 0)
                        {
                            byte tag = edid[off + 3];
                            if (tag == 0xFC || tag == 0xFF)
                            {
                                string txt = Encoding.ASCII.GetString(edid, off + 5, 13).Trim('\n', '\r', ' ', '\0');
                                if (tag == 0xFC && !string.IsNullOrEmpty(txt)) monitorName = txt;
                                if (tag == 0xFF && !string.IsNullOrEmpty(txt)) serialStr = txt;
                            }
                        }
                    }

                    // Preferred timing block (bytes 54..71)
                    int nativeW = 0;
                    int nativeH = 0;
                    int pixelClock = edid[54] | (edid[55] << 8);
                    if (pixelClock > 0)
                    {
                        nativeW = edid[56] | ((edid[58] & 0xF0) << 4);
                        nativeH = edid[59] | ((edid[61] & 0xF0) << 4);
                    }

                    double diagInches = 0;
                    int ppi = 0;
                    if (physWidthCm > 0 && physHeightCm > 0)
                    {
                        diagInches = Math.Round(Math.Sqrt(physWidthCm * physWidthCm + physHeightCm * physHeightCm) / 2.54, 1);
                        int wForPpi = curWidth > 0 ? curWidth : nativeW;
                        int hForPpi = curHeight > 0 ? curHeight : nativeH;
                        if (wForPpi > 0 && hForPpi > 0 && diagInches > 0)
                        {
                            ppi = (int)Math.Round(Math.Sqrt((double)wForPpi * wForPpi + (double)hForPpi * hForPpi) / diagInches);
                        }
                    }

                    bool isDigital = (edid[20] & 0x80) != 0;
                    int bpcFromEdid = 0;
                    if (isDigital)
                    {
                        int bpcBits = (edid[20] >> 4) & 0x07;
                        if (bpcBits == 1) bpcFromEdid = 6;
                        else if (bpcBits == 2) bpcFromEdid = 8;
                        else if (bpcBits == 3) bpcFromEdid = 10;
                        else if (bpcBits == 4) bpcFromEdid = 12;
                        else if (bpcBits == 5) bpcFromEdid = 14;
                        else if (bpcBits == 6) bpcFromEdid = 16;
                    }

                    info["manufacturerId"] = mfgId;
                    info["productCode"] = string.Format("0x{0:X4}", prodCode);
                    info["serialNumber"] = !string.IsNullOrEmpty(serialStr) ? serialStr : serialNum.ToString();
                    info["monitorName"] = monitorName;
                    info["manufactureWeek"] = mfgWeek;
                    info["manufactureYear"] = mfgYear;
                    info["physicalWidthCm"] = physWidthCm;
                    info["physicalHeightCm"] = physHeightCm;
                    info["diagonalInches"] = diagInches;
                    info["ppi"] = ppi;
                    info["nativeWidth"] = nativeW;
                    info["nativeHeight"] = nativeH;
                    info["digitalSignal"] = isDigital;
                    info["edidBitsPerColor"] = bpcFromEdid;
                }
            }
            catch { }
            return info;
        }

        static Dictionary<string, object> ReadDdcForHMonitor(IntPtr hMonitor, bool isInternal)
        {
            var result = new Dictionary<string, object>
            {
                { "supported", false },
                { "sourceType", "none" }
            };

            if (hMonitor != IntPtr.Zero)
            {
                try
                {
                    uint count = 0;
                    if (GetNumberOfPhysicalMonitorsFromHMONITOR(hMonitor, out count) && count > 0)
                    {
                        var phys = new PHYSICAL_MONITOR[count];
                        if (GetPhysicalMonitorsFromHMONITOR(hMonitor, count, phys))
                        {
                            try
                            {
                                IntPtr pm = phys[0].hPhysicalMonitor;
                                uint minB, curB, maxB;
                                if (GetMonitorBrightness(pm, out minB, out curB, out maxB) && maxB > minB)
                                {
                                    result["supported"] = true;
                                    result["sourceType"] = "ddc";
                                    result["brightness"] = (int)Math.Round(((double)(curB - minB) / (maxB - minB)) * 100.0);
                                    result["minBrightness"] = (int)minB;
                                    result["maxBrightness"] = (int)maxB;
                                }

                                uint minC, curC, maxC;
                                if (GetMonitorContrast(pm, out minC, out curC, out maxC) && maxC > minC)
                                {
                                    result["contrastSupported"] = true;
                                    result["contrast"] = (int)Math.Round(((double)(curC - minC) / (maxC - minC)) * 100.0);
                                    result["minContrast"] = (int)minC;
                                    result["maxContrast"] = (int)maxC;
                                }

                                uint curIn, maxIn;
                                if (GetVCPFeatureAndVCPFeatureReply(pm, 0x60, IntPtr.Zero, out curIn, out maxIn))
                                {
                                    result["inputSupported"] = true;
                                    result["inputSource"] = (int)curIn;
                                    result["inputSourceName"] = InputSourceName(curIn);
                                }
                            }
                            finally
                            {
                                DestroyPhysicalMonitors(count, phys);
                            }
                        }
                    }
                }
                catch { }
            }

            if (!(bool)result["supported"] && isInternal)
            {
                try
                {
                    using (var searcher = new ManagementObjectSearcher(@"root\WMI", "SELECT CurrentBrightness FROM WmiMonitorBrightness"))
                    {
                        foreach (ManagementObject obj in searcher.Get())
                        {
                            result["supported"] = true;
                            result["sourceType"] = "wmi";
                            result["brightness"] = Convert.ToInt32(obj["CurrentBrightness"]);
                            result["minBrightness"] = 0;
                            result["maxBrightness"] = 100;
                            break;
                        }
                    }
                }
                catch { }
            }

            return result;
        }

        static List<Dictionary<string, object>> EnumSupportedModes(string gdiDeviceName)
        {
            var grouped = new Dictionary<string, SortedSet<int>>();
            var sizes = new Dictionary<string, int[]>();
            if (string.IsNullOrEmpty(gdiDeviceName)) return new List<Dictionary<string, object>>();

            var dm = new DEVMODE();
            dm.dmSize = (ushort)Marshal.SizeOf(typeof(DEVMODE));
            int modeIdx = 0;
            while (EnumDisplaySettings(gdiDeviceName, modeIdx, ref dm))
            {
                modeIdx++;
                if (dm.dmPelsWidth >= 640 && dm.dmPelsHeight >= 480 && dm.dmBitsPerPel == 32 && dm.dmDisplayFrequency > 0)
                {
                    string key = dm.dmPelsWidth + "x" + dm.dmPelsHeight;
                    if (!grouped.ContainsKey(key))
                    {
                        grouped[key] = new SortedSet<int>();
                        sizes[key] = new int[] { (int)dm.dmPelsWidth, (int)dm.dmPelsHeight };
                    }
                    grouped[key].Add((int)dm.dmDisplayFrequency);
                }
            }

            var list = new List<Dictionary<string, object>>();
            foreach (var kv in grouped)
            {
                var wh = sizes[kv.Key];
                var rates = new List<int>(kv.Value);
                rates.Sort((a, b) => b.CompareTo(a));
                list.Add(new Dictionary<string, object>
                {
                    { "width", wh[0] },
                    { "height", wh[1] },
                    { "refreshRates", rates }
                });
            }
            list.Sort((a, b) =>
            {
                int areaA = (int)a["width"] * (int)a["height"];
                int areaB = (int)b["width"] * (int)b["height"];
                return areaB.CompareTo(areaA);
            });
            return list;
        }

        static string TargetKey(LUID adapterId, uint targetId, string monitorDevicePath)
        {
            if (!string.IsNullOrEmpty(monitorDevicePath)) return monitorDevicePath;
            return adapterId.LowPart + ":" + adapterId.HighPart + ":" + targetId;
        }

        static bool QueryAllPaths(out DISPLAYCONFIG_PATH_INFO[] paths, out DISPLAYCONFIG_MODE_INFO[] modes)
        {
            uint pCount = 0, mCount = 0;
            int rc = GetDisplayConfigBufferSizes(QDC_ALL_PATHS, out pCount, out mCount);
            if (rc != 0)
            {
                paths = new DISPLAYCONFIG_PATH_INFO[0];
                modes = new DISPLAYCONFIG_MODE_INFO[0];
                return false;
            }
            paths = new DISPLAYCONFIG_PATH_INFO[pCount];
            modes = new DISPLAYCONFIG_MODE_INFO[mCount];
            rc = QueryDisplayConfig(QDC_ALL_PATHS, ref pCount, paths, ref mCount, modes, IntPtr.Zero);
            if (rc != 0) return false;
            Array.Resize(ref paths, (int)pCount);
            Array.Resize(ref modes, (int)mCount);
            return true;
        }

        // ── Inspect Command ────────────────────────────────────────────────────
        static Dictionary<string, object> HandleInspect(bool includeRawSnapshot)
        {
            DISPLAYCONFIG_PATH_INFO[] allPaths;
            DISPLAYCONFIG_MODE_INFO[] allModes;
            if (!QueryAllPaths(out allPaths, out allModes))
            {
                throw new Exception("QueryDisplayConfig failed.");
            }

            var activeHMonitors = GetActiveHMonitors();
            var gpuNames = GetAdapterGpuNames();

            // Deduplicate physical targets (preferring active path for that target if one exists)
            var targets = new Dictionary<string, DISPLAYCONFIG_PATH_INFO>(StringComparer.OrdinalIgnoreCase);
            var targetMeta = new Dictionary<string, DISPLAYCONFIG_TARGET_DEVICE_NAME>(StringComparer.OrdinalIgnoreCase);

            for (int i = 0; i < allPaths.Length; i++)
            {
                var p = allPaths[i];
                if (!p.targetInfo.targetAvailable) continue;
                string uid = p.targetInfo.adapterId.LowPart + ":" + p.targetInfo.adapterId.HighPart + ":" + p.targetInfo.id;
                bool isActive = (p.flags & DISPLAYCONFIG_PATH_ACTIVE) != 0;

                if (!targets.ContainsKey(uid))
                {
                    targets[uid] = p;
                    targetMeta[uid] = GetTargetDeviceName(p.targetInfo.adapterId, p.targetInfo.id);
                }
                else if (isActive && (targets[uid].flags & DISPLAYCONFIG_PATH_ACTIVE) == 0)
                {
                    targets[uid] = p;
                }
            }

            var displays = new List<Dictionary<string, object>>();
            int minX = int.MaxValue, minY = int.MaxValue, maxX = int.MinValue, maxY = int.MinValue;
            int activeCount = 0;

            foreach (var kv in targets)
            {
                var p = kv.Value;
                var meta = targetMeta[kv.Key];
                bool isActive = (p.flags & DISPLAYCONFIG_PATH_ACTIVE) != 0;
                string key = TargetKey(p.targetInfo.adapterId, p.targetInfo.id, meta.monitorDevicePath);

                string gdiName = null;
                HMonitorInfo hMon = null;
                if (isActive)
                {
                    activeCount++;
                    gdiName = GetSourceGdiName(p.sourceInfo.adapterId, p.sourceInfo.id);
                    if (!string.IsNullOrEmpty(gdiName))
                    {
                        hMon = activeHMonitors.Find(m => string.Equals(m.GdiDeviceName, gdiName, StringComparison.OrdinalIgnoreCase));
                    }
                }

                int width = 0, height = 0, posX = 0, posY = 0;
                int sourceWidth = 0, sourceHeight = 0;
                int rotDegrees = RotationToDegrees(p.targetInfo.rotation);

                if (isActive && p.sourceInfo.modeInfoIdx < allModes.Length && allModes[p.sourceInfo.modeInfoIdx].infoType == DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE)
                {
                    var sm = allModes[p.sourceInfo.modeInfoIdx].union.sourceMode;
                    sourceWidth = (int)sm.width;
                    sourceHeight = (int)sm.height;
                    posX = sm.position.x;
                    posY = sm.position.y;
                }

                if (hMon != null)
                {
                    // GetMonitorInfo rcMonitor always returns true rotated desktop dimensions (e.g. 1440x2560 when rotated 90 deg)
                    width = hMon.Bounds.right - hMon.Bounds.left;
                    height = hMon.Bounds.bottom - hMon.Bounds.top;
                    posX = hMon.Bounds.left;
                    posY = hMon.Bounds.top;
                }
                else
                {
                    width = sourceWidth;
                    height = sourceHeight;
                    if (isActive && (rotDegrees == 90 || rotDegrees == 270) && width > height)
                    {
                        int tmp = width;
                        width = height;
                        height = tmp;
                    }
                }

                if (sourceWidth == 0 || sourceHeight == 0)
                {
                    sourceWidth = (rotDegrees == 90 || rotDegrees == 270) ? height : width;
                    sourceHeight = (rotDegrees == 90 || rotDegrees == 270) ? width : height;
                }

                var edid = ReadEdidFromRegistry(meta.monitorDevicePath, width, height);
                if (!isActive && width == 0 && edid.ContainsKey("nativeWidth"))
                {
                    sourceWidth = Convert.ToInt32(edid["nativeWidth"]);
                    sourceHeight = Convert.ToInt32(edid["nativeHeight"]);
                    if (rotDegrees == 90 || rotDegrees == 270)
                    {
                        width = sourceHeight;
                        height = sourceWidth;
                    }
                    else
                    {
                        width = sourceWidth;
                        height = sourceHeight;
                    }
                }

                double refreshHz = 0;
                if (p.targetInfo.refreshRate.Denominator > 0)
                {
                    refreshHz = Math.Round((double)p.targetInfo.refreshRate.Numerator / p.targetInfo.refreshRate.Denominator, 3);
                }

                // Read HDR / Advanced Color Info
                var colorReq = new DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO();
                colorReq.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO;
                colorReq.header.size = (uint)Marshal.SizeOf(typeof(DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO));
                colorReq.header.adapterId = p.targetInfo.adapterId;
                colorReq.header.id = p.targetInfo.id;
                bool hdrSupported = false, hdrEnabled = false, wideColor = false;
                int bpc = edid.ContainsKey("edidBitsPerColor") ? Convert.ToInt32(edid["edidBitsPerColor"]) : 8;
                string colorEnc = "RGB";
                if (DisplayConfigGetDeviceInfo(ref colorReq) == 0)
                {
                    hdrSupported = (colorReq.value & 1) != 0;
                    hdrEnabled = (colorReq.value & 2) != 0;
                    wideColor = (colorReq.value & 4) != 0;
                    if (colorReq.bitsPerColorChannel > 0) bpc = colorReq.bitsPerColorChannel;
                    colorEnc = ColorEncodingName(colorReq.colorEncoding);
                }

                int sdrWhiteNits = 80;
                var sdrReq = new DISPLAYCONFIG_SDR_WHITE_LEVEL();
                sdrReq.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_SDR_WHITE_LEVEL;
                sdrReq.header.size = (uint)Marshal.SizeOf(typeof(DISPLAYCONFIG_SDR_WHITE_LEVEL));
                sdrReq.header.adapterId = p.targetInfo.adapterId;
                sdrReq.header.id = p.targetInfo.id;
                if (DisplayConfigGetDeviceInfo(ref sdrReq) == 0 && sdrReq.SDRWhiteLevel > 0)
                {
                    sdrWhiteNits = (int)Math.Round(sdrReq.SDRWhiteLevel * 80.0 / 1000.0);
                }

                // DPI Scale
                int dpiPercent = 100, recDpiPercent = 100, minDpiPercent = 100, maxDpiPercent = 200;
                if (isActive)
                {
                    var dpiReq = new DISPLAYCONFIG_SOURCE_DPI_SCALE_GET();
                    dpiReq.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_DPI_SCALE;
                    dpiReq.header.size = (uint)Marshal.SizeOf(typeof(DISPLAYCONFIG_SOURCE_DPI_SCALE_GET));
                    dpiReq.header.adapterId = p.sourceInfo.adapterId;
                    dpiReq.header.id = p.sourceInfo.id;
                    if (DisplayConfigGetDeviceInfo(ref dpiReq) == 0)
                    {
                        int recIdx = Math.Max(0, Math.Min(DPI_SCALE_VALUES.Length - 1, Math.Abs(dpiReq.minScaleRel)));
                        int curIdx = Math.Max(0, Math.Min(DPI_SCALE_VALUES.Length - 1, recIdx + dpiReq.curScaleRel));
                        int maxIdx = Math.Max(0, Math.Min(DPI_SCALE_VALUES.Length - 1, recIdx + dpiReq.maxScaleRel));
                        minDpiPercent = DPI_SCALE_VALUES[0];
                        recDpiPercent = DPI_SCALE_VALUES[recIdx];
                        dpiPercent = DPI_SCALE_VALUES[curIdx];
                        maxDpiPercent = DPI_SCALE_VALUES[maxIdx];
                    }
                }

                bool isInternal = p.targetInfo.outputTechnology == 11 || p.targetInfo.outputTechnology == 6 || p.targetInfo.outputTechnology == 0x80000000;
                string friendlyName = !string.IsNullOrEmpty(meta.monitorFriendlyDeviceName)
                    ? meta.monitorFriendlyDeviceName.Trim()
                    : (edid.ContainsKey("monitorName") && edid["monitorName"] != null ? edid["monitorName"].ToString() : "Generic Display");

                string adapterGpu = (!string.IsNullOrEmpty(gdiName) && gpuNames.ContainsKey(gdiName)) ? gpuNames[gdiName] : "";
                bool isPrimary = hMon != null ? hMon.IsPrimary : (isActive && posX == 0 && posY == 0);

                if (isActive && width > 0 && height > 0)
                {
                    minX = Math.Min(minX, posX);
                    minY = Math.Min(minY, posY);
                    maxX = Math.Max(maxX, posX + width);
                    maxY = Math.Max(maxY, posY + height);
                }

                var ddc = isActive ? ReadDdcForHMonitor(hMon != null ? hMon.Handle : IntPtr.Zero, isInternal) : new Dictionary<string, object> { { "supported", false }, { "sourceType", "inactive" } };
                var modes = isActive ? EnumSupportedModes(gdiName) : new List<Dictionary<string, object>>();

                int displayNumber = 0;
                if (!string.IsNullOrEmpty(gdiName) && gdiName.StartsWith(@"\\.\DISPLAY", StringComparison.OrdinalIgnoreCase))
                {
                    int.TryParse(gdiName.Substring(11), out displayNumber);
                }

                var item = new Dictionary<string, object>
                {
                    { "key", key },
                    { "monitorDevicePath", meta.monitorDevicePath ?? "" },
                    { "gdiDeviceName", gdiName ?? "" },
                    { "displayNumber", displayNumber },
                    { "friendlyName", friendlyName },
                    { "adapterName", adapterGpu },
                    { "outputTechnology", OutputTechName(p.targetInfo.outputTechnology) },
                    { "outputTechnologyCode", (int)p.targetInfo.outputTechnology },
                    { "isInternal", isInternal },
                    { "active", isActive },
                    { "targetAvailable", p.targetInfo.targetAvailable },
                    { "isPrimary", isPrimary },
                    { "adapterIdLow", p.targetInfo.adapterId.LowPart },
                    { "adapterIdHigh", p.targetInfo.adapterId.HighPart },
                    { "sourceId", p.sourceInfo.id },
                    { "targetId", p.targetInfo.id },
                    { "bounds", new Dictionary<string, object> { { "x", posX }, { "y", posY }, { "width", width }, { "height", height } } },
                    { "sourceWidth", sourceWidth },
                    { "sourceHeight", sourceHeight },
                    { "workArea", hMon != null
                        ? new Dictionary<string, object> { { "x", hMon.WorkArea.left }, { "y", hMon.WorkArea.top }, { "width", hMon.WorkArea.right - hMon.WorkArea.left }, { "height", hMon.WorkArea.bottom - hMon.WorkArea.top } }
                        : new Dictionary<string, object> { { "x", posX }, { "y", posY }, { "width", width }, { "height", height } }
                    },
                    { "refreshRateHz", refreshHz },
                    { "refreshNumerator", p.targetInfo.refreshRate.Numerator },
                    { "refreshDenominator", p.targetInfo.refreshRate.Denominator },
                    { "rotation", RotationToDegrees(p.targetInfo.rotation) },
                    { "scalingMode", ScalingName(p.targetInfo.scaling) },
                    { "dpiPercent", dpiPercent },
                    { "recommendedDpiPercent", recDpiPercent },
                    { "minDpiPercent", minDpiPercent },
                    { "maxDpiPercent", maxDpiPercent },
                    { "hdr", new Dictionary<string, object>
                        {
                            { "supported", hdrSupported },
                            { "enabled", hdrEnabled },
                            { "wideColorEnforced", wideColor },
                            { "bitsPerColorChannel", bpc },
                            { "colorEncoding", colorEnc },
                            { "sdrWhiteNits", sdrWhiteNits }
                        }
                    },
                    { "edid", edid },
                    { "ddc", ddc },
                    { "supportedModes", modes }
                };
                displays.Add(item);
            }

            // Sort: active primary first, then active by x/y, then inactive
            displays.Sort((a, b) =>
            {
                bool aAct = (bool)a["active"];
                bool bAct = (bool)b["active"];
                if (aAct != bAct) return bAct.CompareTo(aAct);
                bool aPri = (bool)a["isPrimary"];
                bool bPri = (bool)b["isPrimary"];
                if (aPri != bPri) return bPri.CompareTo(aPri);
                var aBounds = (Dictionary<string, object>)a["bounds"];
                var bBounds = (Dictionary<string, object>)b["bounds"];
                int cmpX = ((int)aBounds["x"]).CompareTo((int)bBounds["x"]);
                if (cmpX != 0) return cmpX;
                return ((int)aBounds["y"]).CompareTo((int)bBounds["y"]);
            });

            // Assign unique UI display index to inactive displays using lowest unused integer
            var usedNumbers = new HashSet<int>();
            foreach (var d in displays)
            {
                int n = (int)d["displayNumber"];
                if (n > 0) usedNumbers.Add(n);
            }
            int nextFree = 1;
            foreach (var d in displays)
            {
                if ((int)d["displayNumber"] <= 0)
                {
                    while (usedNumbers.Contains(nextFree)) nextFree++;
                    d["displayNumber"] = nextFree;
                    usedNumbers.Add(nextFree);
                }
            }

            var response = new Dictionary<string, object>
            {
                { "ok", true },
                { "displays", displays },
                { "virtualDesktop", new Dictionary<string, object>
                    {
                        { "x", activeCount > 0 ? minX : 0 },
                        { "y", activeCount > 0 ? minY : 0 },
                        { "width", activeCount > 0 ? (maxX - minX) : 0 },
                        { "height", activeCount > 0 ? (maxY - minY) : 0 },
                        { "activeCount", activeCount },
                        { "totalAvailableCount", displays.Count }
                    }
                }
            };

            if (includeRawSnapshot)
            {
                response["rawTopologySnapshot"] = CaptureActiveCcdSnapshot();
            }

            return response;
        }

        static Dictionary<string, object> CaptureActiveCcdSnapshot()
        {
            uint pCount = 0, mCount = 0;
            GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, out pCount, out mCount);
            var paths = new DISPLAYCONFIG_PATH_INFO[pCount];
            var modes = new DISPLAYCONFIG_MODE_INFO[mCount];
            QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, ref pCount, paths, ref mCount, modes, IntPtr.Zero);

            var serPaths = new List<Dictionary<string, object>>();
            for (int i = 0; i < pCount; i++)
            {
                var p = paths[i];
                serPaths.Add(new Dictionary<string, object>
                {
                    { "srcAdapterLow", p.sourceInfo.adapterId.LowPart },
                    { "srcAdapterHigh", p.sourceInfo.adapterId.HighPart },
                    { "srcId", p.sourceInfo.id },
                    { "srcModeIdx", p.sourceInfo.modeInfoIdx },
                    { "srcStatus", p.sourceInfo.statusFlags },
                    { "tgtAdapterLow", p.targetInfo.adapterId.LowPart },
                    { "tgtAdapterHigh", p.targetInfo.adapterId.HighPart },
                    { "tgtId", p.targetInfo.id },
                    { "tgtModeIdx", p.targetInfo.modeInfoIdx },
                    { "outputTech", p.targetInfo.outputTechnology },
                    { "rotation", p.targetInfo.rotation },
                    { "scaling", p.targetInfo.scaling },
                    { "refreshNum", p.targetInfo.refreshRate.Numerator },
                    { "refreshDen", p.targetInfo.refreshRate.Denominator },
                    { "scanLine", p.targetInfo.scanLineOrdering },
                    { "flags", p.flags }
                });
            }

            var serModes = new List<Dictionary<string, object>>();
            for (int i = 0; i < mCount; i++)
            {
                var m = modes[i];
                var d = new Dictionary<string, object>
                {
                    { "infoType", m.infoType },
                    { "id", m.id },
                    { "adapterLow", m.adapterId.LowPart },
                    { "adapterHigh", m.adapterId.HighPart }
                };
                if (m.infoType == DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE)
                {
                    d["width"] = m.union.sourceMode.width;
                    d["height"] = m.union.sourceMode.height;
                    d["pixelFormat"] = m.union.sourceMode.pixelFormat;
                    d["posX"] = m.union.sourceMode.position.x;
                    d["posY"] = m.union.sourceMode.position.y;
                }
                else if (m.infoType == DISPLAYCONFIG_MODE_INFO_TYPE_TARGET)
                {
                    d["pixelRate"] = m.union.targetMode.pixelRate;
                    d["hNum"] = m.union.targetMode.hSyncFreq.Numerator;
                    d["hDen"] = m.union.targetMode.hSyncFreq.Denominator;
                    d["vNum"] = m.union.targetMode.vSyncFreq.Numerator;
                    d["vDen"] = m.union.targetMode.vSyncFreq.Denominator;
                    d["activeCx"] = m.union.targetMode.activeSize.cx;
                    d["activeCy"] = m.union.targetMode.activeSize.cy;
                    d["totalCx"] = m.union.targetMode.totalSize.cx;
                    d["totalCy"] = m.union.targetMode.totalSize.cy;
                    d["videoStd"] = m.union.targetMode.videoStandard;
                    d["scanLine"] = m.union.targetMode.scanLineOrdering;
                }
                serModes.Add(d);
            }

            return new Dictionary<string, object>
            {
                { "paths", serPaths },
                { "modes", serModes }
            };
        }

        // ── Restore Snapshot ───────────────────────────────────────────────────
        static Dictionary<string, object> HandleRestoreSnapshot()
        {
            string raw = Console.In.ReadToEnd();
            var snap = Json.Deserialize<Dictionary<string, object>>(raw);
            var serPaths = (System.Collections.ArrayList)snap["paths"];
            var serModes = (System.Collections.ArrayList)snap["modes"];

            var paths = new DISPLAYCONFIG_PATH_INFO[serPaths.Count];
            for (int i = 0; i < serPaths.Count; i++)
            {
                var sp = (Dictionary<string, object>)serPaths[i];
                var p = new DISPLAYCONFIG_PATH_INFO();
                p.sourceInfo.adapterId = new LUID { LowPart = Convert.ToUInt32(sp["srcAdapterLow"]), HighPart = Convert.ToInt32(sp["srcAdapterHigh"]) };
                p.sourceInfo.id = Convert.ToUInt32(sp["srcId"]);
                p.sourceInfo.modeInfoIdx = Convert.ToUInt32(sp["srcModeIdx"]);
                p.sourceInfo.statusFlags = Convert.ToUInt32(sp["srcStatus"]);
                p.targetInfo.adapterId = new LUID { LowPart = Convert.ToUInt32(sp["tgtAdapterLow"]), HighPart = Convert.ToInt32(sp["tgtAdapterHigh"]) };
                p.targetInfo.id = Convert.ToUInt32(sp["tgtId"]);
                p.targetInfo.modeInfoIdx = Convert.ToUInt32(sp["tgtModeIdx"]);
                p.targetInfo.outputTechnology = Convert.ToUInt32(sp["outputTech"]);
                p.targetInfo.rotation = Convert.ToUInt32(sp["rotation"]);
                p.targetInfo.scaling = Convert.ToUInt32(sp["scaling"]);
                p.targetInfo.refreshRate = new DISPLAYCONFIG_RATIONAL { Numerator = Convert.ToUInt32(sp["refreshNum"]), Denominator = Convert.ToUInt32(sp["refreshDen"]) };
                p.targetInfo.scanLineOrdering = Convert.ToUInt32(sp["scanLine"]);
                p.targetInfo.targetAvailable = true;
                p.flags = Convert.ToUInt32(sp["flags"]);
                paths[i] = p;
            }

            var modes = new DISPLAYCONFIG_MODE_INFO[serModes.Count];
            for (int i = 0; i < serModes.Count; i++)
            {
                var sm = (Dictionary<string, object>)serModes[i];
                var m = new DISPLAYCONFIG_MODE_INFO();
                m.infoType = Convert.ToUInt32(sm["infoType"]);
                m.id = Convert.ToUInt32(sm["id"]);
                m.adapterId = new LUID { LowPart = Convert.ToUInt32(sm["adapterLow"]), HighPart = Convert.ToInt32(sm["adapterHigh"]) };
                if (m.infoType == DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE)
                {
                    m.union.sourceMode.width = Convert.ToUInt32(sm["width"]);
                    m.union.sourceMode.height = Convert.ToUInt32(sm["height"]);
                    m.union.sourceMode.pixelFormat = Convert.ToUInt32(sm["pixelFormat"]);
                    m.union.sourceMode.position = new POINTL { x = Convert.ToInt32(sm["posX"]), y = Convert.ToInt32(sm["posY"]) };
                }
                else if (m.infoType == DISPLAYCONFIG_MODE_INFO_TYPE_TARGET)
                {
                    m.union.targetMode.pixelRate = Convert.ToUInt64(sm["pixelRate"]);
                    m.union.targetMode.hSyncFreq = new DISPLAYCONFIG_RATIONAL { Numerator = Convert.ToUInt32(sm["hNum"]), Denominator = Convert.ToUInt32(sm["hDen"]) };
                    m.union.targetMode.vSyncFreq = new DISPLAYCONFIG_RATIONAL { Numerator = Convert.ToUInt32(sm["vNum"]), Denominator = Convert.ToUInt32(sm["vDen"]) };
                    m.union.targetMode.activeSize = new DISPLAYCONFIG_2DREGION { cx = Convert.ToUInt32(sm["activeCx"]), cy = Convert.ToUInt32(sm["activeCy"]) };
                    m.union.targetMode.totalSize = new DISPLAYCONFIG_2DREGION { cx = Convert.ToUInt32(sm["totalCx"]), cy = Convert.ToUInt32(sm["totalCy"]) };
                    m.union.targetMode.videoStandard = Convert.ToUInt32(sm["videoStd"]);
                    m.union.targetMode.scanLineOrdering = Convert.ToUInt32(sm["scanLine"]);
                }
                modes[i] = m;
            }

            int rc = SetDisplayConfig((uint)paths.Length, paths, (uint)modes.Length, modes, SDC_APPLY | SDC_USE_SUPPLIED_DISPLAY_CONFIG | SDC_ALLOW_CHANGES | SDC_SAVE_TO_DATABASE);
            if (rc != 0)
            {
                return new Dictionary<string, object> { { "ok", false }, { "error", "SetDisplayConfig restore failed with Win32 code " + rc }, { "win32Code", rc } };
            }

            var updated = HandleInspect(true);
            updated["restored"] = true;
            return updated;
        }

        // ── Apply Topology ─────────────────────────────────────────────────────
        static Dictionary<string, object> HandleApplyTopology()
        {
            string raw = Console.In.ReadToEnd();
            var payload = Json.Deserialize<Dictionary<string, object>>(raw);
            var reqList = (System.Collections.ArrayList)payload["monitors"];

            var enabledReqs = new List<Dictionary<string, object>>();
            for (int i = 0; i < reqList.Count; i++)
            {
                var item = (Dictionary<string, object>)reqList[i];
                bool enabled = item.ContainsKey("enabled") && Convert.ToBoolean(item["enabled"]);
                if (enabled) enabledReqs.Add(item);
            }

            if (enabledReqs.Count == 0)
            {
                return new Dictionary<string, object> { { "ok", false }, { "error", "At least one monitor must remain enabled." } };
            }

            DISPLAYCONFIG_PATH_INFO[] allPaths;
            DISPLAYCONFIG_MODE_INFO[] allModes;
            if (!QueryAllPaths(out allPaths, out allModes))
            {
                return new Dictionary<string, object> { { "ok", false }, { "error", "Failed to query current display paths." } };
            }

            // Build lookup from monitor key -> all candidate paths for that target
            var candidatesByKey = new Dictionary<string, List<DISPLAYCONFIG_PATH_INFO>>(StringComparer.OrdinalIgnoreCase);
            var currentActivePathByKey = new Dictionary<string, DISPLAYCONFIG_PATH_INFO>(StringComparer.OrdinalIgnoreCase);
            var nameCache = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            for (int i = 0; i < allPaths.Length; i++)
            {
                var p = allPaths[i];
                if (!p.targetInfo.targetAvailable) continue;
                string uid = p.targetInfo.adapterId.LowPart + ":" + p.targetInfo.adapterId.HighPart + ":" + p.targetInfo.id;
                if (!nameCache.ContainsKey(uid))
                {
                    var meta = GetTargetDeviceName(p.targetInfo.adapterId, p.targetInfo.id);
                    nameCache[uid] = TargetKey(p.targetInfo.adapterId, p.targetInfo.id, meta.monitorDevicePath);
                }
                string key = nameCache[uid];
                if (!candidatesByKey.ContainsKey(key)) candidatesByKey[key] = new List<DISPLAYCONFIG_PATH_INFO>();
                candidatesByKey[key].Add(p);

                if ((p.flags & DISPLAYCONFIG_PATH_ACTIVE) != 0)
                {
                    currentActivePathByKey[key] = p;
                }
            }

            // Find primary monitor so we normalize coordinates to (0, 0)
            Dictionary<string, object> primaryReq = null;
            foreach (var r in enabledReqs)
            {
                if (r.ContainsKey("isPrimary") && Convert.ToBoolean(r["isPrimary"]))
                {
                    primaryReq = r;
                    break;
                }
            }
            if (primaryReq == null) primaryReq = enabledReqs[0];

            int originX = primaryReq.ContainsKey("x") ? Convert.ToInt32(primaryReq["x"]) : 0;
            int originY = primaryReq.ContainsKey("y") ? Convert.ToInt32(primaryReq["y"]) : 0;

            var usedSourcesByAdapter = new Dictionary<string, HashSet<uint>>();
            var newPaths = new List<DISPLAYCONFIG_PATH_INFO>();
            var newModes = new List<DISPLAYCONFIG_MODE_INFO>();
            var dpiRequests = new List<KeyValuePair<DISPLAYCONFIG_PATH_INFO, int>>();

            // First pass: reserve sourceIds for targets that are already active and stay enabled
            var assignedSourcePerTarget = new Dictionary<string, uint>(StringComparer.OrdinalIgnoreCase);
            foreach (var r in enabledReqs)
            {
                string key = r["key"].ToString();
                if (currentActivePathByKey.ContainsKey(key))
                {
                    var activeP = currentActivePathByKey[key];
                    string adKey = activeP.sourceInfo.adapterId.LowPart + ":" + activeP.sourceInfo.adapterId.HighPart;
                    if (!usedSourcesByAdapter.ContainsKey(adKey)) usedSourcesByAdapter[adKey] = new HashSet<uint>();
                    if (!usedSourcesByAdapter[adKey].Contains(activeP.sourceInfo.id))
                    {
                        usedSourcesByAdapter[adKey].Add(activeP.sourceInfo.id);
                        assignedSourcePerTarget[key] = activeP.sourceInfo.id;
                    }
                }
            }

            // Build path + sourceMode for each enabled monitor
            foreach (var r in enabledReqs)
            {
                string key = r["key"].ToString();
                if (!candidatesByKey.ContainsKey(key) || candidatesByKey[key].Count == 0)
                {
                    return new Dictionary<string, object> { { "ok", false }, { "error", "Connected monitor not found: " + key } };
                }

                var candidates = candidatesByKey[key];
                DISPLAYCONFIG_PATH_INFO chosenPath = candidates[0];

                if (assignedSourcePerTarget.ContainsKey(key))
                {
                    uint wantedSrc = assignedSourcePerTarget[key];
                    var found = candidates.Find(c => c.sourceInfo.id == wantedSrc);
                    if (found.targetInfo.targetAvailable) chosenPath = found;
                }
                else
                {
                    bool foundFree = false;
                    foreach (var c in candidates)
                    {
                        string adKey = c.sourceInfo.adapterId.LowPart + ":" + c.sourceInfo.adapterId.HighPart;
                        if (!usedSourcesByAdapter.ContainsKey(adKey)) usedSourcesByAdapter[adKey] = new HashSet<uint>();
                        if (!usedSourcesByAdapter[adKey].Contains(c.sourceInfo.id))
                        {
                            usedSourcesByAdapter[adKey].Add(c.sourceInfo.id);
                            chosenPath = c;
                            foundFree = true;
                            break;
                        }
                    }
                    if (!foundFree)
                    {
                        return new Dictionary<string, object> { { "ok", false }, { "error", "No free display pipeline source available on GPU for " + key } };
                    }
                }

                chosenPath.flags = DISPLAYCONFIG_PATH_ACTIVE;
                if (chosenPath.targetInfo.scaling == 0) chosenPath.targetInfo.scaling = 128; // PREFERRED
                if (chosenPath.targetInfo.scanLineOrdering == 0) chosenPath.targetInfo.scanLineOrdering = 1; // PROGRESSIVE

                int rotDeg = r.ContainsKey("rotation") ? Convert.ToInt32(r["rotation"]) : RotationToDegrees(chosenPath.targetInfo.rotation);
                if (rotDeg == 0 && chosenPath.targetInfo.rotation == 0) rotDeg = 0;
                chosenPath.targetInfo.rotation = DegreesToRotation(rotDeg);

                uint reqWidth = r.ContainsKey("sourceWidth") && Convert.ToUInt32(r["sourceWidth"]) > 0
                    ? Convert.ToUInt32(r["sourceWidth"])
                    : (r.ContainsKey("width") ? Convert.ToUInt32(r["width"]) : 0);
                uint reqHeight = r.ContainsKey("sourceHeight") && Convert.ToUInt32(r["sourceHeight"]) > 0
                    ? Convert.ToUInt32(r["sourceHeight"])
                    : (r.ContainsKey("height") ? Convert.ToUInt32(r["height"]) : 0);
                int reqX = (r.ContainsKey("x") ? Convert.ToInt32(r["x"]) : 0) - originX;
                int reqY = (r.ContainsKey("y") ? Convert.ToInt32(r["y"]) : 0) - originY;

                // CCD sourceMode expects unrotated surface dimensions; if desktop portrait bounds were supplied without sourceWidth/sourceHeight, swap back for 90/270 deg
                if (!(r.ContainsKey("sourceWidth") && Convert.ToUInt32(r["sourceWidth"]) > 0) &&
                    (rotDeg == 90 || rotDeg == 270) && reqWidth > 0 && reqHeight > 0 && reqWidth < reqHeight)
                {
                    uint tmp = reqWidth;
                    reqWidth = reqHeight;
                    reqHeight = tmp;
                }

                if (r.ContainsKey("refreshNumerator") && r.ContainsKey("refreshDenominator") && Convert.ToUInt32(r["refreshDenominator"]) > 0)
                {
                    chosenPath.targetInfo.refreshRate = new DISPLAYCONFIG_RATIONAL
                    {
                        Numerator = Convert.ToUInt32(r["refreshNumerator"]),
                        Denominator = Convert.ToUInt32(r["refreshDenominator"])
                    };
                }
                else if (r.ContainsKey("refreshHz") && Convert.ToDouble(r["refreshHz"]) > 0)
                {
                    uint hz = (uint)Math.Round(Convert.ToDouble(r["refreshHz"]));
                    chosenPath.targetInfo.refreshRate = new DISPLAYCONFIG_RATIONAL { Numerator = hz * 1000, Denominator = 1000 };
                }

                // Reuse existing source mode dimensions if width/height omitted
                if ((reqWidth == 0 || reqHeight == 0) && chosenPath.sourceInfo.modeInfoIdx < allModes.Length && allModes[chosenPath.sourceInfo.modeInfoIdx].infoType == DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE)
                {
                    reqWidth = allModes[chosenPath.sourceInfo.modeInfoIdx].union.sourceMode.width;
                    reqHeight = allModes[chosenPath.sourceInfo.modeInfoIdx].union.sourceMode.height;
                }

                if (reqWidth > 0 && reqHeight > 0)
                {
                    var sm = new DISPLAYCONFIG_MODE_INFO();
                    sm.infoType = DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE;
                    sm.id = chosenPath.sourceInfo.id;
                    sm.adapterId = chosenPath.sourceInfo.adapterId;
                    sm.union.sourceMode.width = reqWidth;
                    sm.union.sourceMode.height = reqHeight;
                    sm.union.sourceMode.pixelFormat = DISPLAYCONFIG_PIXELFORMAT_32BPP;
                    sm.union.sourceMode.position = new POINTL { x = reqX, y = reqY };
                    chosenPath.sourceInfo.modeInfoIdx = (uint)newModes.Count;
                    newModes.Add(sm);
                }
                else
                {
                    chosenPath.sourceInfo.modeInfoIdx = DISPLAYCONFIG_PATH_MODE_IDX_INVALID;
                }

                // Let Windows negotiate exact target timing via SDC_ALLOW_CHANGES unless exact active targetMode matches
                chosenPath.targetInfo.modeInfoIdx = DISPLAYCONFIG_PATH_MODE_IDX_INVALID;
                newPaths.Add(chosenPath);

                if (r.ContainsKey("dpiPercent") && Convert.ToInt32(r["dpiPercent"]) >= 100)
                {
                    dpiRequests.Add(new KeyValuePair<DISPLAYCONFIG_PATH_INFO, int>(chosenPath, Convert.ToInt32(r["dpiPercent"])));
                }
            }

            var pathArr = newPaths.ToArray();
            var modeArr = newModes.ToArray();
            uint sdcFlags = SDC_APPLY | SDC_USE_SUPPLIED_DISPLAY_CONFIG | SDC_ALLOW_CHANGES | SDC_SAVE_TO_DATABASE;
            int rc = SetDisplayConfig((uint)pathArr.Length, pathArr, (uint)modeArr.Length, modeArr, sdcFlags);

            if (rc != 0)
            {
                // Retry 1: clear explicit refresh rate & use IDENTITY scaling so Windows resolves timing
                for (int i = 0; i < pathArr.Length; i++)
                {
                    pathArr[i].targetInfo.refreshRate = new DISPLAYCONFIG_RATIONAL { Numerator = 0, Denominator = 0 };
                    pathArr[i].targetInfo.modeInfoIdx = DISPLAYCONFIG_PATH_MODE_IDX_INVALID;
                    if (pathArr[i].targetInfo.scaling == 128) pathArr[i].targetInfo.scaling = 1;
                }
                rc = SetDisplayConfig((uint)pathArr.Length, pathArr, (uint)modeArr.Length, modeArr, sdcFlags);
            }

            if (rc != 0)
            {
                // Retry 2 (2-step wake-up): enable all desired paths with zero supplied modes so Windows initializes disabled pipelines, then apply layout/rotation/Hz
                var wakePaths = new DISPLAYCONFIG_PATH_INFO[pathArr.Length];
                for (int i = 0; i < pathArr.Length; i++)
                {
                    wakePaths[i] = pathArr[i];
                    wakePaths[i].sourceInfo.modeInfoIdx = DISPLAYCONFIG_PATH_MODE_IDX_INVALID;
                    wakePaths[i].targetInfo.modeInfoIdx = DISPLAYCONFIG_PATH_MODE_IDX_INVALID;
                    wakePaths[i].targetInfo.refreshRate = new DISPLAYCONFIG_RATIONAL { Numerator = 0, Denominator = 0 };
                    wakePaths[i].targetInfo.rotation = 1; // IDENTITY
                    wakePaths[i].targetInfo.scaling = 128; // PREFERRED
                    wakePaths[i].targetInfo.scanLineOrdering = 0;
                }
                rc = SetDisplayConfig((uint)wakePaths.Length, wakePaths, 0, null, sdcFlags);
                if (rc == 0)
                {
                    // Now that all requested targets are active, apply requested positions, rotation, and refresh rates
                    DISPLAYCONFIG_PATH_INFO[] activePaths;
                    DISPLAYCONFIG_MODE_INFO[] activeModes;
                    if (QueryAllPaths(out activePaths, out activeModes))
                    {
                        var activeMap = new Dictionary<string, DISPLAYCONFIG_PATH_INFO>(StringComparer.OrdinalIgnoreCase);
                        for (int i = 0; i < activePaths.Length; i++)
                        {
                            var ap = activePaths[i];
                            if ((ap.flags & DISPLAYCONFIG_PATH_ACTIVE) == 0) continue;
                            var m = GetTargetDeviceName(ap.targetInfo.adapterId, ap.targetInfo.id);
                            activeMap[TargetKey(ap.targetInfo.adapterId, ap.targetInfo.id, m.monitorDevicePath)] = ap;
                        }

                        var finalPaths = new List<DISPLAYCONFIG_PATH_INFO>();
                        var finalModes = new List<DISPLAYCONFIG_MODE_INFO>();
                        foreach (var r in enabledReqs)
                        {
                            string key = r["key"].ToString();
                            if (!activeMap.ContainsKey(key)) continue;
                            var fp = activeMap[key];
                            int rotDeg2 = r.ContainsKey("rotation") ? Convert.ToInt32(r["rotation"]) : 0;
                            fp.targetInfo.rotation = DegreesToRotation(rotDeg2);
                            if (r.ContainsKey("refreshNumerator") && r.ContainsKey("refreshDenominator") && Convert.ToUInt32(r["refreshDenominator"]) > 0)
                            {
                                fp.targetInfo.refreshRate = new DISPLAYCONFIG_RATIONAL { Numerator = Convert.ToUInt32(r["refreshNumerator"]), Denominator = Convert.ToUInt32(r["refreshDenominator"]) };
                            }
                            else if (r.ContainsKey("refreshHz") && Convert.ToDouble(r["refreshHz"]) > 0)
                            {
                                uint hz2 = (uint)Math.Round(Convert.ToDouble(r["refreshHz"]));
                                fp.targetInfo.refreshRate = new DISPLAYCONFIG_RATIONAL { Numerator = hz2 * 1000, Denominator = 1000 };
                            }
                            uint rw = r.ContainsKey("sourceWidth") && Convert.ToUInt32(r["sourceWidth"]) > 0 ? Convert.ToUInt32(r["sourceWidth"]) : (r.ContainsKey("width") ? Convert.ToUInt32(r["width"]) : 0);
                            uint rh = r.ContainsKey("sourceHeight") && Convert.ToUInt32(r["sourceHeight"]) > 0 ? Convert.ToUInt32(r["sourceHeight"]) : (r.ContainsKey("height") ? Convert.ToUInt32(r["height"]) : 0);
                            if (!(r.ContainsKey("sourceWidth") && Convert.ToUInt32(r["sourceWidth"]) > 0) && (rotDeg2 == 90 || rotDeg2 == 270) && rw > 0 && rh > 0 && rw < rh)
                            {
                                uint tmp2 = rw; rw = rh; rh = tmp2;
                            }
                            int rx = (r.ContainsKey("x") ? Convert.ToInt32(r["x"]) : 0) - originX;
                            int ry = (r.ContainsKey("y") ? Convert.ToInt32(r["y"]) : 0) - originY;
                            if (rw > 0 && rh > 0)
                            {
                                var sm2 = new DISPLAYCONFIG_MODE_INFO();
                                sm2.infoType = DISPLAYCONFIG_MODE_INFO_TYPE_SOURCE;
                                sm2.id = fp.sourceInfo.id;
                                sm2.adapterId = fp.sourceInfo.adapterId;
                                sm2.union.sourceMode.width = rw;
                                sm2.union.sourceMode.height = rh;
                                sm2.union.sourceMode.pixelFormat = DISPLAYCONFIG_PIXELFORMAT_32BPP;
                                sm2.union.sourceMode.position = new POINTL { x = rx, y = ry };
                                fp.sourceInfo.modeInfoIdx = (uint)finalModes.Count;
                                finalModes.Add(sm2);
                            }
                            fp.targetInfo.modeInfoIdx = DISPLAYCONFIG_PATH_MODE_IDX_INVALID;
                            finalPaths.Add(fp);
                        }
                        if (finalPaths.Count > 0)
                        {
                            var fpArr = finalPaths.ToArray();
                            var fmArr = finalModes.ToArray();
                            int rc2 = SetDisplayConfig((uint)fpArr.Length, fpArr, (uint)fmArr.Length, fmArr, sdcFlags);
                            if (rc2 != 0)
                            {
                                for (int i = 0; i < fpArr.Length; i++)
                                {
                                    fpArr[i].targetInfo.refreshRate = new DISPLAYCONFIG_RATIONAL { Numerator = 0, Denominator = 0 };
                                }
                                SetDisplayConfig((uint)fpArr.Length, fpArr, (uint)fmArr.Length, fmArr, sdcFlags);
                            }
                        }
                    }
                }
            }

            if (rc != 0)
            {
                return new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", "Windows rejected the display configuration (Win32 error " + rc + ")." },
                    { "win32Code", rc }
                };
            }

            // Apply DPI scale adjustments after topology commit
            foreach (var dpiReqPair in dpiRequests)
            {
                try
                {
                    var p = dpiReqPair.Key;
                    int desiredDpi = dpiReqPair.Value;
                    var getDpi = new DISPLAYCONFIG_SOURCE_DPI_SCALE_GET();
                    getDpi.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_DPI_SCALE;
                    getDpi.header.size = (uint)Marshal.SizeOf(typeof(DISPLAYCONFIG_SOURCE_DPI_SCALE_GET));
                    getDpi.header.adapterId = p.sourceInfo.adapterId;
                    getDpi.header.id = p.sourceInfo.id;
                    if (DisplayConfigGetDeviceInfo(ref getDpi) == 0)
                    {
                        int recIdx = Math.Max(0, Math.Abs(getDpi.minScaleRel));
                        int desiredIdx = Array.IndexOf(DPI_SCALE_VALUES, desiredDpi);
                        if (desiredIdx >= 0)
                        {
                            int targetRel = desiredIdx - recIdx;
                            if (targetRel >= getDpi.minScaleRel && targetRel <= getDpi.maxScaleRel && targetRel != getDpi.curScaleRel)
                            {
                                var setDpi = new DISPLAYCONFIG_SOURCE_DPI_SCALE_SET();
                                setDpi.header.type = DISPLAYCONFIG_DEVICE_INFO_SET_DPI_SCALE;
                                setDpi.header.size = (uint)Marshal.SizeOf(typeof(DISPLAYCONFIG_SOURCE_DPI_SCALE_SET));
                                setDpi.header.adapterId = p.sourceInfo.adapterId;
                                setDpi.header.id = p.sourceInfo.id;
                                setDpi.scaleRel = targetRel;
                                DisplayConfigSetDeviceInfo(ref setDpi);
                            }
                        }
                    }
                }
                catch { }
            }

            return HandleInspect(true);
        }

        // ── DDC / WMI Brightness, Contrast, Input ──────────────────────────────
        static HMonitorInfo FindActiveHMonitorByKey(string key)
        {
            uint pCount = 0, mCount = 0;
            if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, out pCount, out mCount) != 0 || pCount == 0)
            {
                return null;
            }
            var paths = new DISPLAYCONFIG_PATH_INFO[pCount];
            var modes = new DISPLAYCONFIG_MODE_INFO[mCount];
            if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, ref pCount, paths, ref mCount, modes, IntPtr.Zero) != 0)
            {
                return null;
            }

            var hMons = GetActiveHMonitors();
            for (int i = 0; i < pCount; i++)
            {
                var p = paths[i];
                var meta = GetTargetDeviceName(p.targetInfo.adapterId, p.targetInfo.id);
                string tKey = TargetKey(p.targetInfo.adapterId, p.targetInfo.id, meta.monitorDevicePath);
                if (string.Equals(tKey, key, StringComparison.OrdinalIgnoreCase))
                {
                    string gdiName = GetSourceGdiName(p.sourceInfo.adapterId, p.sourceInfo.id);
                    if (!string.IsNullOrEmpty(gdiName))
                    {
                        var found = hMons.Find(m => string.Equals(m.GdiDeviceName, gdiName, StringComparison.OrdinalIgnoreCase));
                        if (found != null) return found;
                    }
                }
            }
            return null;
        }

        static Dictionary<string, object> HandleSetBrightness(string key, int percent)
        {
            percent = Math.Max(0, Math.Min(100, percent));
            var hMon = FindActiveHMonitorByKey(key);
            if (hMon != null)
            {
                uint count = 0;
                if (GetNumberOfPhysicalMonitorsFromHMONITOR(hMon.Handle, out count) && count > 0)
                {
                    var phys = new PHYSICAL_MONITOR[count];
                    if (GetPhysicalMonitorsFromHMONITOR(hMon.Handle, count, phys))
                    {
                        try
                        {
                            uint minB, curB, maxB;
                            if (GetMonitorBrightness(phys[0].hPhysicalMonitor, out minB, out curB, out maxB) && maxB > minB)
                            {
                                uint target = (uint)Math.Round(minB + (percent / 100.0) * (maxB - minB));
                                if (SetMonitorBrightness(phys[0].hPhysicalMonitor, target))
                                {
                                    return new Dictionary<string, object> { { "ok", true }, { "brightness", percent }, { "sourceType", "ddc" } };
                                }
                            }
                        }
                        finally { DestroyPhysicalMonitors(count, phys); }
                    }
                }
            }

            // Fallback WMI for internal laptop display
            try
            {
                using (var searcher = new ManagementObjectSearcher(@"root\WMI", "SELECT * FROM WmiMonitorBrightnessMethods"))
                {
                    foreach (ManagementObject obj in searcher.Get())
                    {
                        obj.InvokeMethod("WmiSetBrightness", new object[] { 1, (byte)percent });
                        return new Dictionary<string, object> { { "ok", true }, { "brightness", percent }, { "sourceType", "wmi" } };
                    }
                }
            }
            catch { }

            return new Dictionary<string, object> { { "ok", false }, { "error", "Hardware brightness control (DDC/CI or WMI) is not supported on this monitor." } };
        }

        static Dictionary<string, object> HandleSetContrast(string key, int percent)
        {
            percent = Math.Max(0, Math.Min(100, percent));
            var hMon = FindActiveHMonitorByKey(key);
            if (hMon != null)
            {
                uint count = 0;
                if (GetNumberOfPhysicalMonitorsFromHMONITOR(hMon.Handle, out count) && count > 0)
                {
                    var phys = new PHYSICAL_MONITOR[count];
                    if (GetPhysicalMonitorsFromHMONITOR(hMon.Handle, count, phys))
                    {
                        try
                        {
                            uint minC, curC, maxC;
                            if (GetMonitorContrast(phys[0].hPhysicalMonitor, out minC, out curC, out maxC) && maxC > minC)
                            {
                                uint target = (uint)Math.Round(minC + (percent / 100.0) * (maxC - minC));
                                if (SetMonitorContrast(phys[0].hPhysicalMonitor, target))
                                {
                                    return new Dictionary<string, object> { { "ok", true }, { "contrast", percent } };
                                }
                            }
                        }
                        finally { DestroyPhysicalMonitors(count, phys); }
                    }
                }
            }
            return new Dictionary<string, object> { { "ok", false }, { "error", "Hardware contrast control (DDC/CI) is not supported on this monitor." } };
        }

        static Dictionary<string, object> HandleSetInput(string key, uint vcpValue)
        {
            var hMon = FindActiveHMonitorByKey(key);
            if (hMon != null)
            {
                uint count = 0;
                if (GetNumberOfPhysicalMonitorsFromHMONITOR(hMon.Handle, out count) && count > 0)
                {
                    var phys = new PHYSICAL_MONITOR[count];
                    if (GetPhysicalMonitorsFromHMONITOR(hMon.Handle, count, phys))
                    {
                        try
                        {
                            if (SetVCPFeature(phys[0].hPhysicalMonitor, 0x60, vcpValue))
                            {
                                return new Dictionary<string, object> { { "ok", true }, { "inputSource", (int)vcpValue }, { "inputSourceName", InputSourceName(vcpValue) } };
                            }
                        }
                        finally { DestroyPhysicalMonitors(count, phys); }
                    }
                }
            }
            return new Dictionary<string, object> { { "ok", false }, { "error", "DDC/CI input switching is not supported by this monitor." } };
        }

        // ── Software Gamma / Warmth ────────────────────────────────────────────
        static Dictionary<string, object> HandleSetGamma(string[] args)
        {
            string gdi = GetArg(args, "--gdi");
            if (string.IsNullOrEmpty(gdi))
            {
                return new Dictionary<string, object> { { "ok", false }, { "error", "--gdi device name is required." } };
            }

            bool reset = HasFlag(args, "--reset");
            double brightness = 1.0;
            double warmth = 0.0; // 0..100 (reduces blue & slightly green)
            double gamma = 1.0;

            if (!reset)
            {
                double.TryParse(GetArg(args, "--brightness") ?? "1", out brightness);
                double.TryParse(GetArg(args, "--warmth") ?? "0", out warmth);
                double.TryParse(GetArg(args, "--gamma") ?? "1", out gamma);
                brightness = Math.Max(0.25, Math.Min(1.0, brightness));
                warmth = Math.Max(0.0, Math.Min(100.0, warmth));
                gamma = Math.Max(0.5, Math.Min(2.0, gamma));
            }

            double rScale = brightness;
            double gScale = brightness * (1.0 - (warmth / 100.0) * 0.18);
            double bScale = brightness * (1.0 - (warmth / 100.0) * 0.52);

            var ramp = new RAMP();
            ramp.Red = new ushort[256];
            ramp.Green = new ushort[256];
            ramp.Blue = new ushort[256];

            for (int i = 0; i < 256; i++)
            {
                double norm = i / 255.0;
                double curved = Math.Pow(norm, 1.0 / gamma);
                ramp.Red[i] = (ushort)Math.Max(0, Math.Min(65535, Math.Round(curved * rScale * 65535.0)));
                ramp.Green[i] = (ushort)Math.Max(0, Math.Min(65535, Math.Round(curved * gScale * 65535.0)));
                ramp.Blue[i] = (ushort)Math.Max(0, Math.Min(65535, Math.Round(curved * bScale * 65535.0)));
            }

            IntPtr hdc = CreateDC("DISPLAY", gdi, null, IntPtr.Zero);
            if (hdc == IntPtr.Zero)
            {
                return new Dictionary<string, object> { { "ok", false }, { "error", "Could not open display DC for " + gdi } };
            }
            try
            {
                bool ok = SetDeviceGammaRamp(hdc, ref ramp);
                return new Dictionary<string, object>
                {
                    { "ok", ok },
                    { "error", ok ? null : "SetDeviceGammaRamp was rejected by the display driver." }
                };
            }
            finally
            {
                DeleteDC(hdc);
            }
        }

        // ── Window Snapshot / Restore / Gather / Always-On-Top ─────────────────
        static List<Dictionary<string, object>> EnumAppWindows()
        {
            var list = new List<Dictionary<string, object>>();
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hWnd)) return true;
                int exStyle = GetWindowLong(hWnd, GWL_EXSTYLE);
                if ((exStyle & WS_EX_TOOLWINDOW) != 0) return true;

                int len = GetWindowTextLength(hWnd);
                if (len <= 0) return true;
                var sb = new StringBuilder(len + 1);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();
                if (string.IsNullOrWhiteSpace(title)) return true;
                if (title == "Program Manager" || title == "Windows Input Experience") return true;

                RECT rc;
                if (!GetWindowRect(hWnd, out rc)) return true;
                int w = rc.right - rc.left;
                int h = rc.bottom - rc.top;
                if (w < 80 || h < 60) return true;

                var wp = new WINDOWPLACEMENT();
                wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
                GetWindowPlacement(hWnd, ref wp);

                uint pid = 0;
                GetWindowThreadProcessId(hWnd, out pid);
                string procName = "";
                try { procName = Process.GetProcessById((int)pid).ProcessName; } catch { }
                if (string.Equals(procName, "TextInputHost", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(procName, "ShellExperienceHost", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(procName, "StartMenuExperienceHost", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(procName, "SearchHost", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(procName, "LockApp", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }

                list.Add(new Dictionary<string, object>
                {
                    { "hwnd", hWnd.ToInt64() },
                    { "pid", (int)pid },
                    { "processName", procName },
                    { "title", title },
                    { "showCmd", wp.showCmd },
                    { "x", rc.left },
                    { "y", rc.top },
                    { "width", rc.right - rc.left },
                    { "height", rc.bottom - rc.top },
                    { "normalX", wp.rcNormalPosition.left },
                    { "normalY", wp.rcNormalPosition.top },
                    { "normalWidth", wp.rcNormalPosition.right - wp.rcNormalPosition.left },
                    { "normalHeight", wp.rcNormalPosition.bottom - wp.rcNormalPosition.top }
                });
                return true;
            }, IntPtr.Zero);
            return list;
        }

        static Dictionary<string, object> HandleSnapshotWindows()
        {
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "windows", EnumAppWindows() }
            };
        }

        static Dictionary<string, object> HandleRestoreWindows()
        {
            string raw = Console.In.ReadToEnd();
            var list = Json.Deserialize<System.Collections.ArrayList>(raw);
            var current = EnumAppWindows();
            int restoredCount = 0;

            foreach (var obj in list)
            {
                var saved = (Dictionary<string, object>)obj;
                long savedHwnd = Convert.ToInt64(saved["hwnd"]);
                string savedProc = (saved["processName"] ?? "").ToString();
                string savedTitle = (saved["title"] ?? "").ToString();

                var target = current.Find(w => Convert.ToInt64(w["hwnd"]) == savedHwnd);
                if (target == null && !string.IsNullOrEmpty(savedProc))
                {
                    target = current.Find(w =>
                        string.Equals((w["processName"] ?? "").ToString(), savedProc, StringComparison.OrdinalIgnoreCase) &&
                        string.Equals((w["title"] ?? "").ToString(), savedTitle, StringComparison.OrdinalIgnoreCase)
                    );
                }
                if (target == null) continue;

                IntPtr hWnd = new IntPtr(Convert.ToInt64(target["hwnd"]));
                var wp = new WINDOWPLACEMENT();
                wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
                if (GetWindowPlacement(hWnd, ref wp))
                {
                    int x = Convert.ToInt32(saved["x"]);
                    int y = Convert.ToInt32(saved["y"]);
                    int w = Convert.ToInt32(saved["width"]);
                    int h = Convert.ToInt32(saved["height"]);
                    wp.rcNormalPosition = new RECT { left = x, top = y, right = x + w, bottom = y + h };
                    wp.showCmd = Convert.ToInt32(saved["showCmd"]);
                    if (SetWindowPlacement(hWnd, ref wp)) restoredCount++;
                }
            }

            return new Dictionary<string, object> { { "ok", true }, { "restoredCount", restoredCount } };
        }

        static Dictionary<string, object> HandleSnapWindows()
        {
            string raw = Console.In.ReadToEnd();
            var list = Json.Deserialize<System.Collections.ArrayList>(raw);
            var current = EnumAppWindows();
            int snappedCount = 0;

            foreach (var obj in list)
            {
                var req = (Dictionary<string, object>)obj;
                long reqHwnd = req.ContainsKey("hwnd") ? Convert.ToInt64(req["hwnd"]) : 0;
                string reqProc = req.ContainsKey("processName") ? (req["processName"] ?? "").ToString() : "";
                string reqTitle = req.ContainsKey("title") ? (req["title"] ?? "").ToString() : "";

                var target = reqHwnd != 0 ? current.Find(w => Convert.ToInt64(w["hwnd"]) == reqHwnd) : null;
                if (target == null && !string.IsNullOrEmpty(reqProc))
                {
                    target = current.Find(w =>
                        string.Equals((w["processName"] ?? "").ToString(), reqProc, StringComparison.OrdinalIgnoreCase) &&
                        (string.IsNullOrEmpty(reqTitle) || string.Equals((w["title"] ?? "").ToString(), reqTitle, StringComparison.OrdinalIgnoreCase))
                    );
                    if (target == null)
                    {
                        target = current.Find(w => string.Equals((w["processName"] ?? "").ToString(), reqProc, StringComparison.OrdinalIgnoreCase));
                    }
                }
                if (target == null) continue;

                IntPtr hWnd = new IntPtr(Convert.ToInt64(target["hwnd"]));
                int zx = Convert.ToInt32(req["x"]);
                int zy = Convert.ToInt32(req["y"]);
                int zw = Math.Max(160, Convert.ToInt32(req["width"]));
                int zh = Math.Max(120, Convert.ToInt32(req["height"]));

                if (SnapHwndToRect(hWnd, zx, zy, zw, zh))
                {
                    snappedCount++;
                }
            }

            return new Dictionary<string, object> { { "ok", true }, { "snappedCount", snappedCount } };
        }

        static Dictionary<string, object> HandleGatherWindows()
        {
            var hMons = GetActiveHMonitors();
            var primary = hMons.Find(m => m.IsPrimary);
            if (primary == null && hMons.Count > 0) primary = hMons[0];
            if (primary == null) return new Dictionary<string, object> { { "ok", false }, { "error", "No primary monitor found." } };

            int workLeft = primary.WorkArea.left;
            int workTop = primary.WorkArea.top;
            int workW = Math.Max(400, primary.WorkArea.right - primary.WorkArea.left);
            int workH = Math.Max(300, primary.WorkArea.bottom - primary.WorkArea.top);

            int moved = 0;
            var windows = EnumAppWindows();
            int offset = 0;

            foreach (var win in windows)
            {
                IntPtr hWnd = new IntPtr(Convert.ToInt64(win["hwnd"]));
                int showCmd = Convert.ToInt32(win["showCmd"]);
                if (showCmd == 2) continue; // minimized

                RECT rc;
                if (!GetWindowRect(hWnd, out rc)) continue;
                IntPtr mon = MonitorFromWindow(hWnd, MONITOR_DEFAULTTONULL);
                if (mon == primary.Handle) continue;

                int curW = Math.Min(workW - 40, Math.Max(320, rc.right - rc.left));
                int curH = Math.Min(workH - 40, Math.Max(240, rc.bottom - rc.top));
                int targetX = workLeft + 24 + ((offset * 28) % Math.Max(40, workW - curW - 48));
                int targetY = workTop + 24 + ((offset * 24) % Math.Max(40, workH - curH - 48));

                if (showCmd == 3) // maximized on another monitor -> restore then move
                {
                    var wp = new WINDOWPLACEMENT();
                    wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
                    if (GetWindowPlacement(hWnd, ref wp))
                    {
                        wp.showCmd = 1;
                        wp.rcNormalPosition = new RECT { left = targetX, top = targetY, right = targetX + curW, bottom = targetY + curH };
                        SetWindowPlacement(hWnd, ref wp);
                        moved++;
                        offset++;
                        continue;
                    }
                }

                if (SetWindowPos(hWnd, IntPtr.Zero, targetX, targetY, curW, curH, SWP_NOZORDER | SWP_NOACTIVATE))
                {
                    moved++;
                    offset++;
                }
            }

            return new Dictionary<string, object> { { "ok", true }, { "movedCount", moved } };
        }

        static Dictionary<string, object> HandleToggleTopmost()
        {
            IntPtr hWnd = GetForegroundWindow();
            if (hWnd == IntPtr.Zero)
            {
                return new Dictionary<string, object> { { "ok", false }, { "error", "No active foreground window." } };
            }
            int len = GetWindowTextLength(hWnd);
            var sb = new StringBuilder(Math.Max(1, len + 1));
            if (len > 0) GetWindowText(hWnd, sb, sb.Capacity);

            int exStyle = GetWindowLong(hWnd, GWL_EXSTYLE);
            bool currentlyTop = (exStyle & WS_EX_TOPMOST) != 0;
            bool ok = SetWindowPos(hWnd, currentlyTop ? HWND_NOTOPMOST : HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            return new Dictionary<string, object>
            {
                { "ok", ok },
                { "title", sb.ToString() },
                { "isTopmost", !currentlyTop }
            };
        }

        static Dictionary<string, object> HandleCursorPixel()
        {
            POINTL pt;
            GetCursorPos(out pt);
            IntPtr hdc = GetDC(IntPtr.Zero);
            uint pixel = 0;
            if (hdc != IntPtr.Zero)
            {
                pixel = GetPixel(hdc, pt.x, pt.y);
                ReleaseDC(IntPtr.Zero, hdc);
            }
            int r = (int)(pixel & 0xFF);
            int g = (int)((pixel >> 8) & 0xFF);
            int b = (int)((pixel >> 16) & 0xFF);
            string hex = string.Format("#{0:X2}{1:X2}{2:X2}", r, g, b);
            return new Dictionary<string, object>
            {
                { "ok", true },
                { "x", pt.x },
                { "y", pt.y },
                { "r", r },
                { "g", g },
                { "b", b },
                { "hex", hex }
            };
        }

        // ── Native Shift + Drag FancyZones Overlay (0% Idle CPU) ───────────────

        delegate void WinEventDelegate(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);
        delegate IntPtr WndProcDelegate(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct WNDCLASSEX
        {
            public uint cbSize;
            public uint style;
            public IntPtr lpfnWndProc;
            public int cbClsExtra;
            public int cbWndExtra;
            public IntPtr hInstance;
            public IntPtr hIcon;
            public IntPtr hCursor;
            public IntPtr hbrBackground;
            public string lpszMenuName;
            public string lpszClassName;
            public IntPtr hIconSm;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct MSG
        {
            public IntPtr hwnd;
            public uint message;
            public UIntPtr wParam;
            public IntPtr lParam;
            public uint time;
            public POINTL pt;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct SIZE
        {
            public int cx;
            public int cy;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct BLENDFUNCTION
        {
            public byte BlendOp;
            public byte BlendFlags;
            public byte SourceConstantAlpha;
            public byte AlphaFormat;
        }

        [DllImport("dwmapi.dll")]
        static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("user32.dll")]
        static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll")]
        static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);

        [DllImport("user32.dll")]
        static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmodWinEventProc, WinEventDelegate lpfnWinEventProc, uint idProcess, uint idThread, uint dwFlags);

        [DllImport("user32.dll")]
        static extern bool UnhookWinEvent(IntPtr hWinEventHook);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern ushort RegisterClassEx(ref WNDCLASSEX lpwcx);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr CreateWindowEx(uint dwExStyle, string lpClassName, string lpWindowName, uint dwStyle, int x, int y, int nWidth, int nHeight, IntPtr hWndParent, IntPtr hMenu, IntPtr hInstance, IntPtr lpParam);

        [DllImport("user32.dll")]
        static extern bool DestroyWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        static extern IntPtr DefWindowProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        static extern UIntPtr SetTimer(IntPtr hWnd, UIntPtr nIDEvent, uint uElapse, IntPtr lpTimerFunc);

        [DllImport("user32.dll")]
        static extern bool KillTimer(IntPtr hWnd, UIntPtr uIDEvent);

        [DllImport("user32.dll")]
        static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

        [DllImport("user32.dll")]
        static extern bool TranslateMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        static extern IntPtr DispatchMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        static extern bool PostThreadMessage(uint idThread, uint msg, UIntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll")]
        static extern uint GetCurrentThreadId();

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("user32.dll")]
        static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref POINTL pptDst, ref SIZE psize, IntPtr hdcSrc, ref POINTL pptSrc, uint crKey, ref BLENDFUNCTION pblend, uint dwFlags);

        [DllImport("gdi32.dll")]
        static extern IntPtr CreateCompatibleDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        static extern IntPtr SelectObject(IntPtr hdc, IntPtr hgdiobj);

        [DllImport("gdi32.dll")]
        static extern bool DeleteObject(IntPtr hObject);

        const uint EVENT_SYSTEM_MOVESIZESTART = 0x000A;
        const uint EVENT_SYSTEM_MOVESIZEEND = 0x000B;
        const uint WINEVENT_OUTOFCONTEXT = 0x0000;
        const uint WS_POPUP = 0x80000000;
        const uint WS_EX_LAYERED = 0x00080000;
        const uint WS_EX_TRANSPARENT = 0x00000020;
        const uint WS_EX_NOACTIVATE = 0x08000000;
        const uint SWP_SHOWWINDOW = 0x0040;
        const uint ULW_ALPHA = 0x00000002;
        const int SW_HIDE = 0;
        const int VK_SHIFT = 0x10;
        const int VK_ESCAPE = 0x1B;
        const uint WM_TIMER = 0x0113;
        const uint WM_NCHITTEST = 0x0084;
        const uint SMTO_ABORTIFHUNG = 0x0002;
        const uint WM_QUIT = 0x0012;
        const uint WM_APP_RELOAD_ZONES = 0x8001;
        static readonly UIntPtr TIMER_DRAG_POLL = new UIntPtr(101);

        class WatcherZoneRect
        {
            public int Index;
            public int X;
            public int Y;
            public int Width;
            public int Height;
        }

        class WatcherMonitorConfig
        {
            public string Key;
            public int DisplayNumber;
            public string DisplayLabel;
            public string TemplateName;
            public int BoundsX;
            public int BoundsY;
            public int BoundsW;
            public int BoundsH;
            public List<WatcherZoneRect> Zones;
        }

        static readonly object _watcherLock = new object();
        static List<WatcherMonitorConfig> _watcherMonitors = new List<WatcherMonitorConfig>();
        static IntPtr _overlayHwnd = IntPtr.Zero;
        static uint _watcherThreadId = 0;
        static WinEventDelegate _winEventKeepAlive;
        static WndProcDelegate _wndProcKeepAlive;

        static IntPtr _dragHwnd = IntPtr.Zero;
        static RECT _dragStartRect;
        static bool _dragIsResize = false;
        static bool _shiftPrevDown = false;
        static bool _shiftLocked = false;
        static uint _shiftPressTick = 0;
        static bool _overlayVisible = false;
        static int _drawnMonitorIdx = -1;
        static int _drawnZoneIdx = -1;
        static WatcherZoneRect _pendingSnapZone = null;

        static bool SnapHwndToRect(IntPtr hWnd, int zx, int zy, int zw, int zh)
        {
            if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return false;
            int w = Math.Max(160, zw);
            int h = Math.Max(120, zh);

            var wp = new WINDOWPLACEMENT();
            wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
            if (GetWindowPlacement(hWnd, ref wp))
            {
                wp.showCmd = 1; // SW_SHOWNORMAL so maximized/minimized windows snap cleanly
                wp.rcNormalPosition = new RECT { left = zx, top = zy, right = zx + w, bottom = zy + h };
                if (!SetWindowPlacement(hWnd, ref wp)) return false;
            }

            if (!SetWindowPos(hWnd, IntPtr.Zero, zx, zy, w, h, SWP_NOZORDER | SWP_NOACTIVATE))
            {
                return false;
            }

            // Compensate for invisible Windows 10/11 DWM drop-shadow borders so adjacent zones sit flush
            try
            {
                RECT winRc;
                RECT extRc;
                if (GetWindowRect(hWnd, out winRc) && DwmGetWindowAttribute(hWnd, 9, out extRc, Marshal.SizeOf(typeof(RECT))) == 0)
                {
                    int padLeft = extRc.left - winRc.left;
                    int padTop = extRc.top - winRc.top;
                    int padRight = winRc.right - extRc.right;
                    int padBottom = winRc.bottom - extRc.bottom;
                    if (padLeft >= 0 && padLeft <= 24 && padTop >= 0 && padTop <= 24 && padRight >= 0 && padRight <= 24 && padBottom >= 0 && padBottom <= 24)
                    {
                        if (padLeft != 0 || padTop != 0 || padRight != 0 || padBottom != 0)
                        {
                            SetWindowPos(
                                hWnd,
                                IntPtr.Zero,
                                zx - padLeft,
                                zy - padTop,
                                w + padLeft + padRight,
                                h + padTop + padBottom,
                                SWP_NOZORDER | SWP_NOACTIVATE
                            );
                        }
                    }
                }
            }
            catch { }

            return true;
        }

        static void ParseZoneWatcherConfigLine(string jsonLine)
        {
            if (string.IsNullOrWhiteSpace(jsonLine)) return;
            try
            {
                var root = Json.Deserialize<Dictionary<string, object>>(jsonLine);
                if (root == null) return;
                var rawList = root.ContainsKey("monitors") ? root["monitors"] as System.Collections.ArrayList : null;
                var next = new List<WatcherMonitorConfig>();
                if (rawList != null)
                {
                    foreach (object item in rawList)
                    {
                        var md = item as Dictionary<string, object>;
                        if (md == null) continue;
                        var b = md.ContainsKey("bounds") ? md["bounds"] as Dictionary<string, object> : null;
                        var zArr = md.ContainsKey("zones") ? md["zones"] as System.Collections.ArrayList : null;
                        if (b == null || zArr == null || zArr.Count == 0) continue;

                        var zones = new List<WatcherZoneRect>();
                        for (int i = 0; i < zArr.Count; i++)
                        {
                            var zd = zArr[i] as Dictionary<string, object>;
                            if (zd == null) continue;
                            zones.Add(new WatcherZoneRect
                            {
                                Index = zd.ContainsKey("zoneIndex") ? Convert.ToInt32(zd["zoneIndex"]) : i,
                                X = Convert.ToInt32(zd["x"]),
                                Y = Convert.ToInt32(zd["y"]),
                                Width = Math.Max(40, Convert.ToInt32(zd["width"])),
                                Height = Math.Max(40, Convert.ToInt32(zd["height"]))
                            });
                        }
                        if (zones.Count == 0) continue;

                        next.Add(new WatcherMonitorConfig
                        {
                            Key = md.ContainsKey("key") ? (md["key"] ?? "").ToString() : "",
                            DisplayNumber = md.ContainsKey("displayNumber") ? Convert.ToInt32(md["displayNumber"]) : 1,
                            DisplayLabel = md.ContainsKey("displayLabel") ? (md["displayLabel"] ?? "Display").ToString() : "Display",
                            TemplateName = md.ContainsKey("templateName") ? (md["templateName"] ?? "Zones").ToString() : "Zones",
                            BoundsX = Convert.ToInt32(b["x"]),
                            BoundsY = Convert.ToInt32(b["y"]),
                            BoundsW = Math.Max(100, Convert.ToInt32(b["width"])),
                            BoundsH = Math.Max(100, Convert.ToInt32(b["height"])),
                            Zones = zones
                        });
                    }
                }
                lock (_watcherLock)
                {
                    _watcherMonitors = next;
                }
            }
            catch { }
        }

        static bool IsEligibleDragWindow(IntPtr hWnd)
        {
            if (hWnd == IntPtr.Zero || hWnd == _overlayHwnd || !IsWindow(hWnd) || !IsWindowVisible(hWnd)) return false;
            var cls = new StringBuilder(128);
            GetClassName(hWnd, cls, cls.Capacity);
            string className = cls.ToString();
            if (className == "Shell_TrayWnd" || className == "Shell_SecondaryTrayWnd" || className == "Progman" || className == "WorkerW" || className == "LabDisplayZoneOverlay")
            {
                return false;
            }
            RECT rc;
            if (!GetWindowRect(hWnd, out rc)) return false;
            return (rc.right - rc.left) >= 80 && (rc.bottom - rc.top) >= 50;
        }

        static GraphicsPath CreateRoundedRectPath(Rectangle rect, int radius)
        {
            var path = new GraphicsPath();
            int d = Math.Max(2, Math.Min(radius * 2, Math.Min(rect.Width, rect.Height)));
            path.AddArc(rect.X, rect.Y, d, d, 180, 90);
            path.AddArc(rect.Right - d, rect.Y, d, d, 270, 90);
            path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
            path.AddArc(rect.X, rect.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        static void HideZoneOverlay()
        {
            if (_overlayVisible && _overlayHwnd != IntPtr.Zero)
            {
                ShowWindow(_overlayHwnd, SW_HIDE);
            }
            _overlayVisible = false;
            _drawnMonitorIdx = -1;
            _drawnZoneIdx = -1;
            _pendingSnapZone = null;
        }

        static void RenderZoneOverlay(WatcherMonitorConfig mon, int monitorIdx, int hoveredZoneIdx)
        {
            if (_overlayHwnd == IntPtr.Zero || mon == null) return;
            if (_overlayVisible && _drawnMonitorIdx == monitorIdx && _drawnZoneIdx == hoveredZoneIdx) return;

            int w = Math.Max(100, mon.BoundsW);
            int h = Math.Max(100, mon.BoundsH);

            using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb))
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.FromArgb(46, 6, 12, 10));

                // Top-center floating badge showing monitor + template + quick hint
                string headerText = string.Format("#{0} {1} · {2}   (Drop while holding Shift)", mon.DisplayNumber, mon.DisplayLabel, mon.TemplateName);
                using (var badgeFont = new Font("Segoe UI", 12f, FontStyle.Bold, GraphicsUnit.Pixel))
                {
                    SizeF textSize = g.MeasureString(headerText, badgeFont);
                    int bw = Math.Min(w - 32, (int)textSize.Width + 28);
                    int bh = 30;
                    var badgeRect = new Rectangle((w - bw) / 2, 14, bw, bh);
                    using (var badgePath = CreateRoundedRectPath(badgeRect, 15))
                    using (var badgeFill = new SolidBrush(Color.FromArgb(220, 12, 22, 20)))
                    using (var badgeBorder = new Pen(Color.FromArgb(190, 64, 138, 113), 1.5f))
                    using (var badgeTextBrush = new SolidBrush(Color.FromArgb(245, 226, 248, 240)))
                    using (var sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                    {
                        g.FillPath(badgeFill, badgePath);
                        g.DrawPath(badgeBorder, badgePath);
                        g.DrawString(headerText, badgeFont, badgeTextBrush, badgeRect, sf);
                    }
                }

                using (var numFont = new Font("Segoe UI", 28f, FontStyle.Bold, GraphicsUnit.Pixel))
                using (var sfCenter = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                {
                    for (int i = 0; i < mon.Zones.Count; i++)
                    {
                        var z = mon.Zones[i];
                        bool isHovered = (i == hoveredZoneIdx);
                        int lx = z.X - mon.BoundsX;
                        int ly = z.Y - mon.BoundsY;
                        var zRect = new Rectangle(lx, ly, z.Width, z.Height);

                        using (var zPath = CreateRoundedRectPath(zRect, 12))
                        using (var zFill = new SolidBrush(isHovered ? Color.FromArgb(95, 56, 189, 248) : Color.FromArgb(48, 16, 185, 129)))
                        using (var zBorder = new Pen(isHovered ? Color.FromArgb(245, 56, 189, 248) : Color.FromArgb(170, 64, 138, 113), isHovered ? 3f : 1.5f))
                        using (var numBrush = new SolidBrush(isHovered ? Color.FromArgb(255, 240, 249, 255) : Color.FromArgb(200, 176, 228, 204)))
                        {
                            g.FillPath(zFill, zPath);
                            g.DrawPath(zBorder, zPath);
                            g.DrawString((i + 1).ToString(), numFont, numBrush, zRect, sfCenter);
                        }
                    }
                }

                IntPtr screenDc = GetDC(IntPtr.Zero);
                IntPtr memDc = CreateCompatibleDC(screenDc);
                IntPtr hBmp = bmp.GetHbitmap(Color.FromArgb(0, 0, 0, 0));
                IntPtr oldBmp = SelectObject(memDc, hBmp);
                try
                {
                    POINTL ptDst = new POINTL { x = mon.BoundsX, y = mon.BoundsY };
                    SIZE size = new SIZE { cx = w, cy = h };
                    POINTL ptSrc = new POINTL { x = 0, y = 0 };
                    BLENDFUNCTION blend = new BLENDFUNCTION
                    {
                        BlendOp = 0,
                        BlendFlags = 0,
                        SourceConstantAlpha = 255,
                        AlphaFormat = 1 // AC_SRC_ALPHA
                    };
                    bool ulwOk = UpdateLayeredWindow(_overlayHwnd, screenDc, ref ptDst, ref size, memDc, ref ptSrc, 0, ref blend, ULW_ALPHA);
                    LogWatcher("UpdateLayeredWindow ok=" + ulwOk + " err=" + Marshal.GetLastWin32Error() + " dst=" + mon.BoundsX + "," + mon.BoundsY + " " + w + "x" + h);
                }
                finally
                {
                    SelectObject(memDc, oldBmp);
                    DeleteObject(hBmp);
                    DeleteDC(memDc);
                    ReleaseDC(IntPtr.Zero, screenDc);
                }
            }

            SetWindowPos(_overlayHwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
            _overlayVisible = true;
            _drawnMonitorIdx = monitorIdx;
            _drawnZoneIdx = hoveredZoneIdx;
        }

        static bool IsResizeHitTestAtCursor(IntPtr hWnd)
        {
            try
            {
                POINTL pt;
                if (!GetCursorPos(out pt)) return false;
                IntPtr lParam = new IntPtr(((pt.y & 0xFFFF) << 16) | (pt.x & 0xFFFF));
                IntPtr hit = IntPtr.Zero;
                IntPtr sent = SendMessageTimeout(hWnd, WM_NCHITTEST, IntPtr.Zero, lParam, SMTO_ABORTIFHUNG, 40, out hit);
                if (sent == IntPtr.Zero) return false;
                long code = hit.ToInt64();
                return code >= 10 && code <= 17; // HTLEFT..HTBOTTOMRIGHT
            }
            catch
            {
                return false;
            }
        }

        static void EvaluateActiveDragZones()
        {
            if (_dragHwnd == IntPtr.Zero || !IsWindow(_dragHwnd))
            {
                KillTimer(_overlayHwnd, TIMER_DRAG_POLL);
                _dragHwnd = IntPtr.Zero;
                _shiftLocked = false;
                _shiftPrevDown = false;
                HideZoneOverlay();
                return;
            }

            if (_dragIsResize)
            {
                HideZoneOverlay();
                return;
            }

            bool shiftDown = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
            bool escDown = (GetAsyncKeyState(VK_ESCAPE) & 0x8000) != 0;
            if (escDown)
            {
                _shiftLocked = false;
                _shiftPrevDown = shiftDown;
                HideZoneOverlay();
                return;
            }

            // Support BOTH Hold-Shift while dragging AND quick click/tap-Shift to toggle zone lock during a drag
            if (shiftDown && !_shiftPrevDown)
            {
                _shiftPressTick = unchecked((uint)Environment.TickCount);
            }
            else if (!shiftDown && _shiftPrevDown)
            {
                uint heldMs = unchecked((uint)Environment.TickCount - _shiftPressTick);
                if (heldMs <= 420)
                {
                    _shiftLocked = !_shiftLocked;
                }
                else
                {
                    _shiftLocked = false;
                }
            }
            _shiftPrevDown = shiftDown;

            if (!shiftDown && !_shiftLocked)
            {
                HideZoneOverlay();
                return;
            }

            POINTL pt;
            if (!GetCursorPos(out pt))
            {
                HideZoneOverlay();
                return;
            }

            List<WatcherMonitorConfig> snapshot;
            lock (_watcherLock)
            {
                snapshot = _watcherMonitors;
            }
            if (snapshot == null || snapshot.Count == 0)
            {
                HideZoneOverlay();
                return;
            }

            int monIdx = -1;
            for (int i = 0; i < snapshot.Count; i++)
            {
                var m = snapshot[i];
                if (pt.x >= m.BoundsX && pt.x < m.BoundsX + m.BoundsW && pt.y >= m.BoundsY && pt.y < m.BoundsY + m.BoundsH)
                {
                    monIdx = i;
                    break;
                }
            }
            if (monIdx < 0)
            {
                HideZoneOverlay();
                return;
            }

            WatcherMonitorConfig targetMon = snapshot[monIdx];
            int hoveredIdx = -1;
            double bestDist = double.MaxValue;
            for (int i = 0; i < targetMon.Zones.Count; i++)
            {
                var z = targetMon.Zones[i];
                if (pt.x >= z.X && pt.x < z.X + z.Width && pt.y >= z.Y && pt.y < z.Y + z.Height)
                {
                    hoveredIdx = i;
                    break;
                }
                // Handle cursor resting inside the gap between zones by picking closest zone edge within 32px
                int dx = pt.x < z.X ? (z.X - pt.x) : (pt.x > z.X + z.Width ? pt.x - (z.X + z.Width) : 0);
                int dy = pt.y < z.Y ? (z.Y - pt.y) : (pt.y > z.Y + z.Height ? pt.y - (z.Y + z.Height) : 0);
                double dist = Math.Sqrt(dx * dx + dy * dy);
                if (dist <= 32.0 && dist < bestDist)
                {
                    bestDist = dist;
                    hoveredIdx = i;
                }
            }

            _pendingSnapZone = hoveredIdx >= 0 ? targetMon.Zones[hoveredIdx] : null;
            RenderZoneOverlay(targetMon, monIdx, hoveredIdx);
        }

        static void ZoneWinEventCallback(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime)
        {
            if (idObject != 0) return;

            if (eventType == EVENT_SYSTEM_MOVESIZESTART)
            {
                bool elig = IsEligibleDragWindow(hwnd);
                LogWatcher("MOVESIZESTART hwnd=" + hwnd + " eligible=" + elig);
                if (!elig) return;
                RECT startRc;
                if (!GetWindowRect(hwnd, out startRc)) return;

                _dragHwnd = hwnd;
                _dragStartRect = startRc;
                _dragIsResize = IsResizeHitTestAtCursor(hwnd);
                _shiftPrevDown = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
                _shiftPressTick = unchecked((uint)Environment.TickCount);
                _shiftLocked = false;
                _pendingSnapZone = null;
                LogWatcher("MOVESIZESTART resize=" + _dragIsResize + " shift=" + _shiftPrevDown);
                SetTimer(_overlayHwnd, TIMER_DRAG_POLL, 20, IntPtr.Zero);
                EvaluateActiveDragZones();
            }
            else if (eventType == EVENT_SYSTEM_MOVESIZEEND)
            {
                LogWatcher("MOVESIZEEND hwnd=" + hwnd + " visible=" + _overlayVisible + " locked=" + _shiftLocked + " resize=" + _dragIsResize);
                KillTimer(_overlayHwnd, TIMER_DRAG_POLL);
                IntPtr finishedHwnd = _dragHwnd;
                WatcherZoneRect snapTarget = null;
                bool shiftDown = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
                bool escDown = (GetAsyncKeyState(VK_ESCAPE) & 0x8000) != 0;

                if (finishedHwnd != IntPtr.Zero && _overlayVisible && !_dragIsResize && (shiftDown || _shiftLocked) && !escDown)
                {
                    snapTarget = _pendingSnapZone;
                }

                HideZoneOverlay();
                _dragHwnd = IntPtr.Zero;
                _dragIsResize = false;
                _shiftLocked = false;
                _shiftPrevDown = false;

                if (snapTarget != null && finishedHwnd == hwnd)
                {
                    SnapHwndToRect(finishedHwnd, snapTarget.X, snapTarget.Y, snapTarget.Width, snapTarget.Height);
                }
            }
        }

        static IntPtr ZoneOverlayWndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
        {
            if (msg == WM_TIMER && wParam.ToInt64() == 101)
            {
                EvaluateActiveDragZones();
                return IntPtr.Zero;
            }
            if (msg == WM_APP_RELOAD_ZONES)
            {
                if (_overlayVisible && _dragHwnd != IntPtr.Zero)
                {
                    _drawnMonitorIdx = -1;
                    _drawnZoneIdx = -1;
                    EvaluateActiveDragZones();
                }
                return IntPtr.Zero;
            }
            return DefWindowProc(hWnd, msg, wParam, lParam);
        }

        static bool _watcherDebug = false;

        static void LogWatcher(string msg)
        {
            if (_watcherDebug) Console.Error.WriteLine("[zone-watcher] " + msg);
        }

        static void RunZoneWatcher(bool debug)
        {
            _watcherDebug = debug;
            _watcherThreadId = GetCurrentThreadId();
            LogWatcher("started tid=" + _watcherThreadId);

            string firstLine = Console.ReadLine();
            if (firstLine == null) { LogWatcher("firstLine null"); return; }
            ParseZoneWatcherConfigLine(firstLine);
            LogWatcher("parsed monitors=" + _watcherMonitors.Count);

            _wndProcKeepAlive = new WndProcDelegate(ZoneOverlayWndProc);
            IntPtr hInstance = GetModuleHandle(null);
            var wcx = new WNDCLASSEX
            {
                cbSize = (uint)Marshal.SizeOf(typeof(WNDCLASSEX)),
                style = 0,
                lpfnWndProc = Marshal.GetFunctionPointerForDelegate(_wndProcKeepAlive),
                cbClsExtra = 0,
                cbWndExtra = 0,
                hInstance = hInstance,
                hIcon = IntPtr.Zero,
                hCursor = IntPtr.Zero,
                hbrBackground = IntPtr.Zero,
                lpszMenuName = null,
                lpszClassName = "LabDisplayZoneOverlay",
                hIconSm = IntPtr.Zero
            };
            ushort atom = RegisterClassEx(ref wcx);
            LogWatcher("RegisterClassEx atom=" + atom + " err=" + Marshal.GetLastWin32Error());

            _overlayHwnd = CreateWindowEx(
                WS_EX_LAYERED | WS_EX_TRANSPARENT | (uint)WS_EX_TOPMOST | (uint)WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                "LabDisplayZoneOverlay",
                "LabDisplay Zone Overlay",
                WS_POPUP,
                0,
                0,
                100,
                100,
                IntPtr.Zero,
                IntPtr.Zero,
                hInstance,
                IntPtr.Zero
            );
            LogWatcher("CreateWindowEx hwnd=" + _overlayHwnd + " err=" + Marshal.GetLastWin32Error());

            _winEventKeepAlive = new WinEventDelegate(ZoneWinEventCallback);
            IntPtr hook = SetWinEventHook(
                EVENT_SYSTEM_MOVESIZESTART,
                EVENT_SYSTEM_MOVESIZEEND,
                IntPtr.Zero,
                _winEventKeepAlive,
                0,
                0,
                WINEVENT_OUTOFCONTEXT
            );
            LogWatcher("SetWinEventHook hook=" + hook + " err=" + Marshal.GetLastWin32Error());

            var readerThread = new Thread(delegate()
            {
                try
                {
                    string line;
                    while ((line = Console.ReadLine()) != null)
                    {
                        ParseZoneWatcherConfigLine(line);
                        if (_overlayHwnd != IntPtr.Zero)
                        {
                            PostMessage(_overlayHwnd, WM_APP_RELOAD_ZONES, IntPtr.Zero, IntPtr.Zero);
                        }
                    }
                }
                catch { }
                PostThreadMessage(_watcherThreadId, WM_QUIT, UIntPtr.Zero, IntPtr.Zero);
            });
            readerThread.IsBackground = true;
            readerThread.Start();

            MSG msg;
            while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
            {
                TranslateMessage(ref msg);
                DispatchMessage(ref msg);
            }

            if (hook != IntPtr.Zero) UnhookWinEvent(hook);
            if (_overlayHwnd != IntPtr.Zero)
            {
                DestroyWindow(_overlayHwnd);
                _overlayHwnd = IntPtr.Zero;
            }
        }
    }
}
