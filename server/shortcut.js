// Adds CatMail to the Start menu, with its own icon. Windows then shows that icon in the taskbar too, because the shortcut
// carries the same app id that Chrome gives CatMail's window. Done once, and again only if the folder is moved.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP_ID = 'Chrome.127.0.0.1_/';
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices; using System.Runtime.InteropServices.ComTypes;
public static class CatMailLink {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class Link {}
  [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ILink {
    void GetPath(IntPtr a, int b, IntPtr c, uint d); void GetIDList(out IntPtr a); void SetIDList(IntPtr a); void GetDescription(IntPtr a, int b); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetWorkingDirectory(IntPtr a, int b); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s); void GetArguments(IntPtr a, int b); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetHotkey(out short a); void SetHotkey(short a); void GetShowCmd(out int a); void SetShowCmd(int a); void GetIconLocation(IntPtr a, int b, out int c); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r); void Resolve(IntPtr a, uint b); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s); }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Key { public Guid g; public uint id; }
  [StructLayout(LayoutKind.Sequential)] struct Val { public ushort t, a, b, c; public IntPtr p, q; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IStore { void GetCount(out uint c); void GetAt(uint i, out Key k); void GetValue(ref Key k, out Val v); void SetValue(ref Key k, ref Val v); void Commit(); }
  [DllImport("shell32.dll")] static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b);
  public static void Make(string file, string target, string args, string dir, string icon, string id) {
    var o = new Link(); var l = (ILink)o; l.SetPath(target); l.SetArguments(args); l.SetWorkingDirectory(dir); l.SetIconLocation(icon, 0); l.SetShowCmd(7); l.SetDescription("CatMail");
    var k = new Key { g = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), id = 5 }; var v = new Val { t = 31, p = Marshal.StringToCoTaskMemUni(id) }; var s = (IStore)o; s.SetValue(ref k, ref v); s.Commit(); Marshal.FreeCoTaskMem(v.p);
    ((IPersistFile)o).Save(file, true); SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); }
}
'@
[CatMailLink]::Make($env:CM_FILE, $env:CM_TARGET, $env:CM_ARGS, $env:CM_DIR, $env:CM_ICON, $env:CM_ID)`;

export function addShortcut(root, data, folder = join(process.env.APPDATA || '', 'Microsoft/Windows/Start Menu/Programs')) {
  if (process.platform !== 'win32' || !existsSync(folder)) return Promise.resolve(false);
  const file = join(folder, 'CatMail.lnk'), note = join(data, 'shortcut.txt'), want = `2 ${root}`; let had = ''; try { had = readFileSync(note, 'utf8'); } catch {}
  // Someone who deleted the shortcut does not want it back.
  if (had === want) return Promise.resolve(false);
  const env = { ...process.env, CM_FILE: file, CM_TARGET: join(process.env.SystemRoot || 'C:/Windows', 'System32/cmd.exe'), CM_ARGS: `/c ""${join(root, 'Start CatMail.cmd')}""`, CM_DIR: root, CM_ICON: join(root, 'web/icon.ico'), CM_ID: APP_ID };
  return new Promise(k => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { env, windowsHide: true, timeout: 30000 }, e => { if (e) console.error('shortcut', e.message.slice(-300)); else writeFileSync(note, want); k(!e); }));
}
