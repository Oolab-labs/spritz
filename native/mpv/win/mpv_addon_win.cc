// Spritz — libmpv Node-API addon for Windows (C++ / Win32).
//
// In win/, not beside mpv_addon.mm: build/preflight-dist.js takes every source file directly inside native/mpv
// for an input of the Mac addon (its age, and the names it exports), and this file is neither.
//
// The same JavaScript surface as the macOS addon (mpv_addon.mm), so src/main/main.js drives both alike:
//
//   attachTestSurface(handle)     create the video host window UNDER the web contents
//   setEventListener(fn)          mpv events to JS, from a dedicated pump thread through a ThreadSafeFunction
//   startPlayer()                 create and initialise the mpv core
//   command()/setProperty()/playerStat()/mediaStats()    control and read-back
//   detach()                      tear everything down
//
// and two that only exist here, for diagnostics and for the Windows smoke test:
//
//   surfaceInfo()                 the child windows of the BrowserWindow in z-order, and where the video is
//   screenPixel(x, y)             the colour the screen shows at a point of the window's client area
//
// What differs from the Mac. There is no render API here and no OpenGL: mpv draws for itself, with its own
// Direct3D 11 output, into a window that this addon creates (mpv's "wid" embedding). That window (the "host")
// is a window of its own on the desktop, with no frame, kept exactly under the BrowserWindow: same place, same
// size, next below it in the z-order. The BrowserWindow is transparent, so the desktop compositor draws the
// page over the video with per-pixel alpha: where the page is transparent, the film shows. The host is
// disabled and never activated, so it never takes the mouse or the keyboard from the page.
//
// Why not a child window of the BrowserWindow, under Chromium's own child windows. That was the first design,
// and it passed every check on a machine that draws in software (Microsoft Basic Render Driver). On the first
// real graphics card it met (Intel UHD 620, Windows 10 22H2) the film showed and the page never did: no home
// screen, no controls. How sibling child windows that each present for themselves are layered is up to the
// driver and the compositor; how two windows of the desktop are layered is not.
//
// libmpv is not linked: libmpv-2.dll is loaded at run time from this addon's own folder, so a package with
// the DLL missing still loads the addon and startPlayer() says exactly what is missing.
//
// Threads: every exported function, the window procedures and the teardown run on the JS (main) thread,
// which is also the thread that owns the BrowserWindow. The pump thread is the sole caller of
// mpv_wait_event. mpv creates its own window on a thread of its own.

#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <commctrl.h>
#include <dwmapi.h>

#include <napi.h>
#include <mpv/client.h>

#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <string>
#include <thread>
#include <vector>

namespace {

// ----------------------------------------------------------------------------
// libmpv, loaded at run time.
// ----------------------------------------------------------------------------
struct MpvApi {
  unsigned long (*client_api_version)(void) = nullptr;
  const char* (*error_string)(int) = nullptr;
  void (*free)(void*) = nullptr;
  mpv_handle* (*create)(void) = nullptr;
  int (*initialize)(mpv_handle*) = nullptr;
  void (*terminate_destroy)(mpv_handle*) = nullptr;
  int (*set_option)(mpv_handle*, const char*, mpv_format, void*) = nullptr;
  int (*set_option_string)(mpv_handle*, const char*, const char*) = nullptr;
  int (*command)(mpv_handle*, const char**) = nullptr;
  int (*set_property)(mpv_handle*, const char*, mpv_format, void*) = nullptr;
  int (*set_property_string)(mpv_handle*, const char*, const char*) = nullptr;
  int (*get_property)(mpv_handle*, const char*, mpv_format, void*) = nullptr;
  char* (*get_property_string)(mpv_handle*, const char*) = nullptr;
  int (*observe_property)(mpv_handle*, uint64_t, const char*, mpv_format) = nullptr;
  int (*request_log_messages)(mpv_handle*, const char*) = nullptr;
  mpv_event* (*wait_event)(mpv_handle*, double) = nullptr;
  void (*wakeup)(mpv_handle*) = nullptr;
};

MpvApi M;
HMODULE gLib = nullptr;          // never freed: mpv hooks this thread while a window is embedded
std::string gLibPath;            // UTF-8, for surfaceInfo() and error messages

mpv_handle* gMpv = nullptr;
HWND gParent = nullptr;          // the BrowserWindow
HWND gHost = nullptr;            // our child window; mpv puts its own window inside it
bool gClassRegistered = false;

Napi::ThreadSafeFunction gTsfn;
std::thread gPumpThread;
std::atomic<bool> gPumpStop{false};
std::atomic<bool> gHasTsfn{false};

const wchar_t kHostClass[] = L"SpritzVideoHost";
const UINT_PTR kSubclassId = 0x53505A31; // "SPZ1"

// Value snapshot copied out of the mpv event BEFORE the next wait_event (mpv frees the data after that),
// then turned into a JS object on the main thread.
struct JsEv {
  std::string type;     // 'property-change' | 'file-loaded' | 'end-file' | 'log'
  std::string name;
  int valKind = 0;      // 0 null, 1 number, 2 bool, 3 string
  double num = 0;
  bool flag = false;
  std::string str;
  int endReason = 0;
};

std::string Narrow(const std::wstring& w) {
  if (w.empty()) return std::string();
  int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
  if (n <= 0) return std::string();
  std::string s((size_t)n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), &s[0], n, nullptr, nullptr);
  return s;
}

HMODULE SelfModule() {
  HMODULE self = nullptr;
  GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                     reinterpret_cast<LPCWSTR>(&SelfModule), &self);
  return self;
}

// The folder this .node file is in. libmpv-2.dll ships beside it (build.asarUnpack keeps both on disk).
std::wstring ModuleDir() {
  HMODULE self = SelfModule();
  if (!self) return std::wstring();
  std::wstring path(512, L'\0');
  for (;;) {
    DWORD n = GetModuleFileNameW(self, &path[0], (DWORD)path.size());
    if (n == 0) return std::wstring();
    if (n < path.size()) { path.resize(n); break; }
    if (path.size() > 32768) return std::wstring();
    path.resize(path.size() * 2);
  }
  size_t slash = path.find_last_of(L"\\/");
  return slash == std::wstring::npos ? std::wstring() : path.substr(0, slash);
}

// "a\\..\\b" to "b": LoadLibraryEx with an altered search path wants a plain absolute path.
std::wstring FullPath(const std::wstring& p) {
  wchar_t buf[1024];
  DWORD n = GetFullPathNameW(p.c_str(), 1024, buf, nullptr);
  return (n > 0 && n < 1024) ? std::wstring(buf, n) : p;
}

// Load libmpv once. On failure `err` says which file was looked for and what was wrong with it.
bool LoadMpv(std::string& err) {
  if (gLib) return true;
  // Beside this .node first; then <app>\vendor\mpv, which is where build/fetch-win-deps.js puts it and where
  // it ships (vendor/mpv is in build.files and build.asarUnpack). The addon is at <app>\native\mpv\build\Release,
  // so the app root is four folders up, in a checkout and in app.asar.unpacked alike.
  const std::wstring dir = ModuleDir();
  std::vector<std::wstring> candidates;
  if (!dir.empty()) {
    candidates.push_back(dir + L"\\libmpv-2.dll");
    candidates.push_back(dir + L"\\mpv-2.dll");
    candidates.push_back(FullPath(dir + L"\\..\\..\\..\\..\\vendor\\mpv\\libmpv-2.dll"));
  }
  HMODULE lib = nullptr;
  std::wstring used;
  DWORD lastError = 0;
  for (const std::wstring& c : candidates) {
    // ALTERED_SEARCH_PATH: anything libmpv itself depends on is looked for beside libmpv, not beside the
    // executable. Absolute paths only: no search of the current directory or PATH for a DLL of this name.
    lib = LoadLibraryExW(c.c_str(), nullptr, LOAD_WITH_ALTERED_SEARCH_PATH);
    if (lib) { used = c; break; }
    lastError = GetLastError();
  }
  if (!lib) {
    err = "libmpv-2.dll could not be loaded: looked beside the addon (" + Narrow(dir) + ") and in vendor\\mpv (Windows error " +
          std::to_string(lastError) + "). Run: node build/fetch-win-deps.js";
    return false;
  }
  MpvApi api;
  const char* missing = nullptr;
#define SPRITZ_MPV_SYM(field, symbol)                                                                     \
  api.field = reinterpret_cast<decltype(api.field)>(reinterpret_cast<void*>(GetProcAddress(lib, symbol))); \
  if (!api.field && !missing) missing = symbol;
  SPRITZ_MPV_SYM(client_api_version, "mpv_client_api_version")
  SPRITZ_MPV_SYM(error_string, "mpv_error_string")
  SPRITZ_MPV_SYM(free, "mpv_free")
  SPRITZ_MPV_SYM(create, "mpv_create")
  SPRITZ_MPV_SYM(initialize, "mpv_initialize")
  SPRITZ_MPV_SYM(terminate_destroy, "mpv_terminate_destroy")
  SPRITZ_MPV_SYM(set_option, "mpv_set_option")
  SPRITZ_MPV_SYM(set_option_string, "mpv_set_option_string")
  SPRITZ_MPV_SYM(command, "mpv_command")
  SPRITZ_MPV_SYM(set_property, "mpv_set_property")
  SPRITZ_MPV_SYM(set_property_string, "mpv_set_property_string")
  SPRITZ_MPV_SYM(get_property, "mpv_get_property")
  SPRITZ_MPV_SYM(get_property_string, "mpv_get_property_string")
  SPRITZ_MPV_SYM(observe_property, "mpv_observe_property")
  SPRITZ_MPV_SYM(request_log_messages, "mpv_request_log_messages")
  SPRITZ_MPV_SYM(wait_event, "mpv_wait_event")
  SPRITZ_MPV_SYM(wakeup, "mpv_wakeup")
#undef SPRITZ_MPV_SYM
  if (missing) {
    err = Narrow(used) + " has no " + missing + ": it is not a libmpv this addon can use";
    FreeLibrary(lib);
    return false;
  }
  // The structures this file reads (mpv_event, mpv_node) are those of client API 2.x.
  const unsigned long version = api.client_api_version();
  if ((version >> 16) != 2) {
    err = Narrow(used) + " speaks client API " + std::to_string(version >> 16) + "." +
          std::to_string(version & 0xffff) + "; this addon needs 2.x";
    FreeLibrary(lib);
    return false;
  }
  M = api;
  gLib = lib;
  gLibPath = Narrow(used);
  return true;
}

// ----------------------------------------------------------------------------
// The host window, under the web contents.
// ----------------------------------------------------------------------------
void WatchHost(); // fwd
const UINT_PTR kWatchTimer = 1;

LRESULT CALLBACK HostProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  switch (msg) {
    case WM_TIMER:
      if (wParam == kWatchTimer) WatchHost();
      return 0;
    case WM_NCHITTEST:
      return HTTRANSPARENT; // never a target for the mouse: the page above owns all input
    case WM_MOUSEACTIVATE:
      return MA_NOACTIVATE;
    case WM_ERASEBKGND: {
      RECT r;
      GetClientRect(hwnd, &r);
      FillRect(reinterpret_cast<HDC>(wParam), &r, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
      return 1;
    }
    default:
      return DefWindowProcW(hwnd, msg, wParam, lParam);
  }
}

// Keep the host exactly under the BrowserWindow: over its client area, next below it in the z-order, and
// out of sight whenever the BrowserWindow is (hidden, or minimized). Called on every change of the
// BrowserWindow's place, size, order or visibility.
//
// Cloaked: still "visible", but not drawn. Windows does that to every window of a virtual desktop that is not the
// one on screen. It does not do it to the host, which belongs to no desktop.
bool IsCloaked(HWND hwnd) {
  DWORD cloaked = 0;
  return SUCCEEDED(DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &cloaked, sizeof(cloaked))) && cloaked != 0;
}
bool IsTopmost(HWND hwnd) { return (GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0; }

void FitHost() {
  if (!gParent || !gHost || !IsWindow(gParent) || !IsWindow(gHost)) return;
  if (!IsWindowVisible(gParent) || IsIconic(gParent) || IsCloaked(gParent)) {
    if (IsWindowVisible(gHost)) ShowWindow(gHost, SW_HIDE);
    return;
  }
  RECT rc;
  if (!GetClientRect(gParent, &rc)) return;
  POINT tl = { 0, 0 };
  if (!ClientToScreen(gParent, &tl)) return;
  // Going behind a topmost window does not by itself make the host topmost, and any ordinary window that is clicked
  // would then come up between the two.
  if (IsTopmost(gParent) && !IsTopmost(gHost)) SetWindowPos(gHost, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
  // hWndInsertAfter = the BrowserWindow: the host goes directly behind it.
  SetWindowPos(gHost, gParent, tl.x, tl.y, rc.right - rc.left, rc.bottom - rc.top, SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER);
}

// What the BrowserWindow is not told of, looked for four times a second: another window put between it and the host
// (Windows places a window that may not take the front just behind the one that has it), and a change of virtual
// desktop. Nothing is moved while all is well.
void WatchHost() {
  if (!gParent || !gHost || !IsWindow(gParent) || !IsWindow(gHost)) return;
  const bool wanted = IsWindowVisible(gParent) && !IsIconic(gParent) && !IsCloaked(gParent);
  if (wanted != (IsWindowVisible(gHost) != 0)) { FitHost(); return; }
  if (!wanted) return;
  HWND next = GetWindow(gParent, GW_HWNDNEXT);
  while (next && next != gHost && !IsWindowVisible(next)) next = GetWindow(next, GW_HWNDNEXT);
  if (next != gHost) FitHost();
}

void DetachCore(); // fwd

// Subclass of the BrowserWindow, on its own thread: follow its size, and take the player down BEFORE the
// window's children are destroyed. Electron's 'closed' event arrives after the native window is gone, which
// would leave mpv drawing into a destroyed window until main.js calls detach().
LRESULT CALLBACK ParentProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam, UINT_PTR id, DWORD_PTR) {
  if (msg == WM_DESTROY) {
    DetachCore(); // removes this subclass too
    return DefSubclassProc(hwnd, msg, wParam, lParam);
  }
  if (msg == WM_NCDESTROY) {
    RemoveWindowSubclass(hwnd, ParentProc, id);
    if (hwnd == gParent) { gParent = nullptr; gHost = nullptr; }
    return DefSubclassProc(hwnd, msg, wParam, lParam);
  }
  LRESULT r = DefSubclassProc(hwnd, msg, wParam, lParam);
  // Moved, sized, raised (a click on it brings it up, and the host must come up behind it), shown, hidden,
  // minimized or restored.
  if (msg == WM_WINDOWPOSCHANGED || msg == WM_SHOWWINDOW || msg == WM_ACTIVATE || msg == WM_SIZE) FitHost();
  return r;
}

bool EnsureHostClass() {
  if (gClassRegistered) return true;
  WNDCLASSEXW wc;
  ZeroMemory(&wc, sizeof(wc));
  wc.cbSize = sizeof(wc);
  wc.lpfnWndProc = HostProc;
  wc.hInstance = SelfModule();
  wc.hbrBackground = static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
  wc.lpszClassName = kHostClass;
  if (!RegisterClassExW(&wc) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return false;
  gClassRegistered = true;
  return true;
}

// ----------------------------------------------------------------------------
// mpv events to JS.
// ----------------------------------------------------------------------------
void JsonEscape(const char* s, std::string& out) {
  if (!s) return;
  for (; *s; ++s) {
    unsigned char c = (unsigned char)*s;
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) { char b[8]; snprintf(b, sizeof(b), "\\u%04x", c); out += b; }
        else out += (char)c;
    }
  }
}

// Serialize an mpv_node (the track-list array) to JSON on the pump thread: N-API objects cannot be built
// off the JS thread, and the node dies at the next mpv_wait_event. The renderer JSON.parses it.
void NodeToJson(const mpv_node* n, std::string& out) {
  switch (n->format) {
    case MPV_FORMAT_STRING: out += '"'; JsonEscape(n->u.string, out); out += '"'; break;
    case MPV_FORMAT_FLAG:   out += (n->u.flag ? "true" : "false"); break;
    case MPV_FORMAT_INT64:  out += std::to_string(n->u.int64); break;
    case MPV_FORMAT_DOUBLE:
      // "nan" and "inf" are not JSON: one of them would make the whole list unreadable.
      if (std::isfinite(n->u.double_)) out += std::to_string(n->u.double_); else out += "null";
      break;
    case MPV_FORMAT_NODE_ARRAY:
      out += '[';
      for (int i = 0; i < n->u.list->num; i++) { if (i) out += ','; NodeToJson(&n->u.list->values[i], out); }
      out += ']'; break;
    case MPV_FORMAT_NODE_MAP:
      out += '{';
      for (int i = 0; i < n->u.list->num; i++) {
        if (i) out += ',';
        out += '"'; JsonEscape(n->u.list->keys[i], out); out += "\":";
        NodeToJson(&n->u.list->values[i], out);
      }
      out += '}'; break;
    default: out += "null"; break; // MPV_FORMAT_NONE / unknown
  }
}

// Runs on the JS thread: build the event object and call the listener.
void EmitToJs(Napi::Env env, Napi::Function fn, JsEv* e) {
  std::unique_ptr<JsEv> ev(e); // freed on every path: normal, env == null (finalizing), or a throw
  if (env == nullptr || fn == nullptr) return;
  Napi::HandleScope scope(env);
  Napi::Object o = Napi::Object::New(env);
  o.Set("type", ev->type);
  if (!ev->name.empty()) o.Set("name", ev->name);
  switch (ev->valKind) {
    case 1: o.Set("value", Napi::Number::New(env, ev->num)); break;
    case 2: o.Set("value", Napi::Boolean::New(env, ev->flag)); break;
    case 3: o.Set("value", Napi::String::New(env, ev->str)); break;
    default: o.Set("value", env.Null()); break;
  }
  if (ev->type == "end-file") o.Set("reason", Napi::Number::New(env, ev->endReason));
  // A throwing JS listener must not escape the TSFN callback (it would leave a pending exception).
  try { fn.Call({ o }); }
  catch (const Napi::Error& err) { fprintf(stderr, "[mpv] event listener threw: %s\n", err.what()); }
}

// Dedicated mpv event pump. Blocks in mpv_wait_event(-1); woken for teardown by mpv_wakeup() + gPumpStop.
void EventPumpLoop(mpv_handle* mpv) {
  while (!gPumpStop.load()) {
    mpv_event* ev = M.wait_event(mpv, -1.0);
    if (!ev) continue;
    if (ev->event_id == MPV_EVENT_NONE) { if (gPumpStop.load()) break; else continue; }
    if (ev->event_id == MPV_EVENT_SHUTDOWN) break;
    if (!gHasTsfn.load()) continue;

    JsEv* e = nullptr;
    if (ev->event_id == MPV_EVENT_PROPERTY_CHANGE) {
      auto* p = static_cast<mpv_event_property*>(ev->data);
      if (!p) continue;
      e = new JsEv();
      e->type = "property-change";
      e->name = p->name ? p->name : "";
      switch (p->format) {
        case MPV_FORMAT_DOUBLE: if (p->data) { e->valKind = 1; e->num = *static_cast<double*>(p->data); } break;
        case MPV_FORMAT_INT64:  if (p->data) { e->valKind = 1; e->num = (double)*static_cast<int64_t*>(p->data); } break;
        case MPV_FORMAT_FLAG:   if (p->data) { e->valKind = 2; e->flag = (*static_cast<int*>(p->data)) != 0; } break;
        case MPV_FORMAT_STRING:
        case MPV_FORMAT_OSD_STRING: {
          char** s = static_cast<char**>(p->data);
          e->valKind = 3; e->str = (s && *s) ? *s : "";
          break;
        }
        case MPV_FORMAT_NODE: { // track-list: a JSON string the renderer parses
          mpv_node* node = static_cast<mpv_node*>(p->data);
          e->valKind = 3;
          if (node) NodeToJson(node, e->str);
          break;
        }
        default: e->valKind = 0; break; // MPV_FORMAT_NONE: the property is unavailable
      }
    } else if (ev->event_id == MPV_EVENT_LOG_MESSAGE) {
      // Error level only (requested after init). Copied here: the event data dies at the next wait.
      auto* lm = static_cast<mpv_event_log_message*>(ev->data);
      if (lm && lm->text) {
        e = new JsEv(); e->type = "log";
        e->name = lm->prefix ? lm->prefix : "";
        e->valKind = 3; e->str = lm->text;
      }
    } else if (ev->event_id == MPV_EVENT_FILE_LOADED) {
      e = new JsEv(); e->type = "file-loaded";
    } else if (ev->event_id == MPV_EVENT_END_FILE) {
      auto* ef = static_cast<mpv_event_end_file*>(ev->data);
      e = new JsEv(); e->type = "end-file"; e->endReason = ef ? (int)ef->reason : 0;
    }
    if (e) {
      napi_status st = gTsfn.NonBlockingCall(e, EmitToJs);
      if (st != napi_ok) delete e; // queue closing or full: drop it (the next event supersedes)
    }
  }
}

// ----------------------------------------------------------------------------
// Teardown. Main thread only.
// ----------------------------------------------------------------------------
void DetachCore() {
  // Stop the pump BEFORE destroying mpv: mpv_wait_event(-1) is unblocked by mpv_wakeup().
  if (gPumpThread.joinable()) {
    gPumpStop = true;
    if (gMpv) M.wakeup(gMpv);
    gPumpThread.join();
  }
  if (gHasTsfn.exchange(false)) gTsfn.Release(); // lets the Node loop finish
  // mpv destroys its own window on its own thread here, while its parent (the host) still exists.
  if (gMpv) { M.terminate_destroy(gMpv); gMpv = nullptr; }
  if (gParent) {
    if (IsWindow(gParent)) RemoveWindowSubclass(gParent, ParentProc, kSubclassId);
    gParent = nullptr;
  }
  if (gHost) {
    if (IsWindow(gHost)) DestroyWindow(gHost);
    gHost = nullptr;
  }
}

void SetOpt(const char* name, const char* value) {
  // Options a given libmpv does not know are skipped, not fatal: the builds differ in what they carry.
  int rc = M.set_option_string(gMpv, name, value);
  if (rc < 0) fprintf(stderr, "[mpv] option %s=%s not applied: %s\n", name, value, M.error_string(rc));
}

// ----------------------------------------------------------------------------
// Exports.
// ----------------------------------------------------------------------------

// attachTestSurface(handle: Buffer) — create the host window under the web contents. The name is the Mac
// addon's (there it is the production path too); main.js calls it with getNativeWindowHandle().
Napi::Value AttachTestSurface(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBuffer()) {
    Napi::TypeError::New(env, "expected getNativeWindowHandle() Buffer").ThrowAsJavaScriptException();
    return env.Null();
  }
  Napi::Buffer<char> buf = info[0].As<Napi::Buffer<char>>();
  if (buf.Length() < sizeof(HWND)) {
    Napi::TypeError::New(env, "window handle Buffer is too short").ThrowAsJavaScriptException();
    return env.Null();
  }
  HWND parent = *reinterpret_cast<HWND*>(buf.Data());
  if (!parent || !IsWindow(parent)) {
    Napi::Error::New(env, "not a window handle").ThrowAsJavaScriptException();
    return env.Null();
  }
  // Subclassing and child creation must happen on the thread that owns the window.
  if (GetWindowThreadProcessId(parent, nullptr) != GetCurrentThreadId()) {
    Napi::Error::New(env, "the window belongs to another thread").ThrowAsJavaScriptException();
    return env.Null();
  }
  DetachCore(); // re-attach: take the previous surface and player down completely first
  if (!EnsureHostClass()) {
    Napi::Error::New(env, "could not register the video window class (Windows error " + std::to_string(GetLastError()) + ")").ThrowAsJavaScriptException();
    return env.Null();
  }
  RECT rc;
  GetClientRect(parent, &rc);
  POINT tl = { 0, 0 };
  ClientToScreen(parent, &tl);
  // A window of the desktop with no frame and no owner. Made hidden: FitHost() shows it behind the BrowserWindow.
  // WS_DISABLED: no mouse or keyboard for this window or for mpv's window inside it.
  // WS_CLIPCHILDREN: its own (black) background never paints over mpv's window.
  // WS_EX_TOOLWINDOW: no button in the taskbar and no place in Alt+Tab. WS_EX_NOACTIVATE: never the active window.
  HWND host = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, kHostClass, L"", WS_POPUP | WS_DISABLED | WS_CLIPCHILDREN,
                              tl.x, tl.y, rc.right - rc.left, rc.bottom - rc.top, nullptr, nullptr, SelfModule(), nullptr);
  if (!host) {
    Napi::Error::New(env, "could not create the video window (Windows error " + std::to_string(GetLastError()) + ")").ThrowAsJavaScriptException();
    return env.Null();
  }
  gParent = parent;
  gHost = host;
  FitHost();
  SetWindowSubclass(parent, ParentProc, kSubclassId, 0);
  SetTimer(host, kWatchTimer, 250, nullptr); // ends with the window
  Napi::Object out = Napi::Object::New(env);
  out.Set("attached", Napi::Boolean::New(env, true));
  return out;
}

// setEventListener(fn) — register the JS callback for mpv events. Call BEFORE startPlayer so the initial
// values of the observed properties are delivered.
Napi::Value SetEventListener(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsFunction()) {
    Napi::TypeError::New(env, "expected a function").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // Re-registering while the pump is live would race its reads of gTsfn. (detach() ends the pump, so
  // registering again after a detach is fine.)
  if (gMpv != nullptr || gPumpThread.joinable()) {
    Napi::Error::New(env, "setEventListener must be called before startPlayer").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (gHasTsfn.exchange(false)) gTsfn.Release();
  gTsfn = Napi::ThreadSafeFunction::New(env, info[0].As<Napi::Function>(), "mpvEvents", 0, 1);
  gHasTsfn = true;
  return env.Undefined();
}

// startPlayer() — create and initialise the mpv core, drawing into the host window.
Napi::Value StartPlayer(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (gMpv) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("started", Napi::Boolean::New(env, true));
    return o;
  }
  if (!gHost || !IsWindow(gHost)) {
    Napi::Error::New(env, "startPlayer needs attachTestSurface first").ThrowAsJavaScriptException();
    return env.Null();
  }
  std::string err;
  if (!LoadMpv(err)) {
    Napi::Error::New(env, err).ThrowAsJavaScriptException();
    return env.Null();
  }
  gMpv = M.create();
  if (!gMpv) {
    Napi::Error::New(env, "mpv_create failed").ThrowAsJavaScriptException();
    return env.Null();
  }
  SetOpt("terminal", "no");
  SetOpt("msg-level", "all=error");

  // mpv's own window, inside the host. It follows the host's size by itself.
  int64_t wid = (int64_t)(intptr_t)gHost;
  M.set_option(gMpv, "wid", MPV_FORMAT_INT64, &wid);
  // Keep that window up while nothing is playing. The page above is transparent wherever the film should
  // show, and nothing but mpv's own Direct3D surface is opaque there: plain GDI painting on a transparent
  // BrowserWindow shows the desktop through. "yes", not "immediate": with "immediate" the window is created
  // inside mpv_initialize(), on this thread; with "yes" mpv's own thread creates it as it goes idle.
  SetOpt("force-window", "yes");
  SetOpt("idle", "yes");
  // The page handles every key and click. The host is disabled as well; this is the second lock.
  SetOpt("input-default-bindings", "no");
  SetOpt("input-builtin-bindings", "no");
  SetOpt("input-vo-keyboard", "no");
  SetOpt("input-cursor", "no");
  SetOpt("input-media-keys", "no");
  SetOpt("cursor-autohide", "no");
  SetOpt("osc", "no");

  SetOpt("vo", "gpu-next,gpu");
  SetOpt("gpu-api", "d3d11");
  SetOpt("hwdec", "auto-safe"); // D3D11VA where the GPU decodes the codec, software otherwise
  // The same picture settings as the Mac build (see mpv_addon.mm for the reasoning).
  SetOpt("profile", "high-quality");
  SetOpt("target-colorspace-hint", "yes"); // HDR10 through to an HDR display; tone-mapped on an SDR one
  SetOpt("tone-mapping", "bt.2390");
  SetOpt("gamut-mapping-mode", "perceptual");

  int rc = M.initialize(gMpv);
  if (rc < 0) {
    std::string why = M.error_string(rc);
    M.terminate_destroy(gMpv);
    gMpv = nullptr;
    Napi::Error::New(env, "mpv_initialize failed: " + why).ThrowAsJavaScriptException();
    return env.Null();
  }

  M.request_log_messages(gMpv, "error"); // delivered as 'log' events; see src/main/mpv-log.js
  // The properties the player UI needs: the same list, in the same formats, as the Mac addon.
  M.observe_property(gMpv, 0, "duration",         MPV_FORMAT_DOUBLE);
  M.observe_property(gMpv, 0, "time-pos",         MPV_FORMAT_DOUBLE);
  M.observe_property(gMpv, 0, "pause",            MPV_FORMAT_FLAG);
  M.observe_property(gMpv, 0, "eof-reached",      MPV_FORMAT_FLAG);
  M.observe_property(gMpv, 0, "seekable",         MPV_FORMAT_FLAG);
  M.observe_property(gMpv, 0, "seeking",          MPV_FORMAT_FLAG);
  M.observe_property(gMpv, 0, "paused-for-cache", MPV_FORMAT_FLAG);
  M.observe_property(gMpv, 0, "dwidth",           MPV_FORMAT_INT64);
  M.observe_property(gMpv, 0, "dheight",          MPV_FORMAT_INT64);
  M.observe_property(gMpv, 0, "hwdec-current",    MPV_FORMAT_STRING);
  M.observe_property(gMpv, 0, "track-list",       MPV_FORMAT_NODE);
  M.observe_property(gMpv, 0, "aid",              MPV_FORMAT_STRING);
  M.observe_property(gMpv, 0, "sid",              MPV_FORMAT_STRING);

  gPumpStop = false;
  gPumpThread = std::thread(EventPumpLoop, gMpv);

  Napi::Object out = Napi::Object::New(env);
  out.Set("started", Napi::Boolean::New(env, true));
  out.Set("initRc", Napi::Number::New(env, rc));
  out.Set("renderCtxRc", Napi::Number::New(env, 0)); // the Mac addon reports its render context here
  out.Set("libmpv", Napi::String::New(env, gLibPath));
  return out;
}

// command(name, ...args) — mpv_command passthrough. Arguments are turned into strings as the Mac addon does.
Napi::Value Command(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!gMpv) return env.Undefined();
  std::vector<std::string> args;
  for (size_t i = 0; i < info.Length(); i++) {
    Napi::Value v = info[i];
    if (v.IsString())       args.push_back(v.As<Napi::String>().Utf8Value());
    else if (v.IsNumber())  args.push_back(std::to_string(v.As<Napi::Number>().DoubleValue()));
    else if (v.IsBoolean()) args.push_back(v.As<Napi::Boolean>().Value() ? "yes" : "no");
  }
  if (args.empty()) return env.Undefined();
  std::vector<const char*> argv;
  argv.reserve(args.size() + 1);
  for (auto& s : args) argv.push_back(s.c_str());
  argv.push_back(nullptr);
  int rc = M.command(gMpv, argv.data());
  return Napi::Number::New(env, rc);
}

// playerStat() — position, pause, tracks and the audio output that started.
Napi::Value PlayerStat(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  if (!gMpv) return out;
  double tp = 0, dur = 0;
  int paused = 0;
  M.get_property(gMpv, "time-pos", MPV_FORMAT_DOUBLE, &tp);
  M.get_property(gMpv, "duration", MPV_FORMAT_DOUBLE, &dur);
  M.get_property(gMpv, "pause", MPV_FORMAT_FLAG, &paused);
  auto str = [&](const char* prop, const char* key) {
    char* v = M.get_property_string(gMpv, prop);
    out.Set(key, Napi::String::New(env, v ? v : ""));
    if (v) M.free(v);
  };
  str("aid", "aid");
  str("sid", "sid");
  str("current-ao", "currentAo");
  out.Set("timePos", Napi::Number::New(env, tp));
  out.Set("duration", Napi::Number::New(env, dur));
  out.Set("paused", Napi::Boolean::New(env, paused != 0));
  return out;
}

// mediaStats() — diagnostics for the stats overlay.
Napi::Value MediaStats(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object o = Napi::Object::New(env);
  if (!gMpv) return o;
  auto str = [&](const char* prop, const char* key) {
    char* v = M.get_property_string(gMpv, prop);
    o.Set(key, Napi::String::New(env, v ? v : ""));
    if (v) M.free(v);
  };
  auto num = [&](const char* prop, const char* key) {
    double d = 0;
    M.get_property(gMpv, prop, MPV_FORMAT_DOUBLE, &d);
    o.Set(key, Napi::Number::New(env, d));
  };
  auto i64 = [&](const char* prop, const char* key) {
    int64_t n = 0;
    M.get_property(gMpv, prop, MPV_FORMAT_INT64, &n);
    o.Set(key, Napi::Number::New(env, (double)n));
  };
  str("video-codec", "vcodec"); str("audio-codec", "acodec");
  str("hwdec-current", "hwdec"); str("video-format", "vformat");
  i64("video-bitrate", "vbitrate"); i64("audio-bitrate", "abitrate");
  num("estimated-vf-fps", "fps"); num("container-fps", "containerFps");
  i64("frame-drop-count", "drops"); i64("decoder-frame-drop-count", "decoderDrops");
  i64("dwidth", "width"); i64("dheight", "height");
  num("demuxer-cache-duration", "cacheSecs");
  return o;
}

// setProperty(name, value) — the type sent to mpv follows the JS value (boolean, number, string).
Napi::Value SetProperty(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!gMpv) return env.Undefined();
  if (info.Length() < 2 || !info[0].IsString()) return env.Undefined();
  std::string name = info[0].As<Napi::String>().Utf8Value();
  Napi::Value v = info[1];
  if (v.IsBoolean()) {
    int f = v.As<Napi::Boolean>().Value() ? 1 : 0;
    M.set_property(gMpv, name.c_str(), MPV_FORMAT_FLAG, &f);
  } else if (v.IsNumber()) {
    double d = v.As<Napi::Number>().DoubleValue();
    // A whole number goes as one: mpv refuses a double for a size in bytes (demuxer-max-bytes).
    int rc = -1;
    if (d >= -9007199254740991.0 && d <= 9007199254740991.0 && d == (double)(int64_t)d) {
      int64_t n = (int64_t)d;
      rc = M.set_property(gMpv, name.c_str(), MPV_FORMAT_INT64, &n);
    }
    if (rc < 0) rc = M.set_property(gMpv, name.c_str(), MPV_FORMAT_DOUBLE, &d);
    if (rc < 0 && rc != MPV_ERROR_PROPERTY_UNAVAILABLE) fprintf(stderr, "[mpv] property %s=%g not set: %s\n", name.c_str(), d, M.error_string(rc));
  } else if (v.IsString()) {
    std::string s = v.As<Napi::String>().Utf8Value();
    M.set_property_string(gMpv, name.c_str(), s.c_str());
  }
  return env.Undefined();
}

Napi::Value Detach(const Napi::CallbackInfo& info) {
  DetachCore();
  return info.Env().Undefined();
}

Napi::Array RectOf(Napi::Env env, HWND hwnd, HWND relativeTo) {
  RECT r;
  ZeroMemory(&r, sizeof(r));
  GetWindowRect(hwnd, &r);
  POINT tl = { r.left, r.top };
  if (relativeTo) ScreenToClient(relativeTo, &tl);
  Napi::Array a = Napi::Array::New(env, 4);
  a.Set((uint32_t)0, Napi::Number::New(env, tl.x));
  a.Set((uint32_t)1, Napi::Number::New(env, tl.y));
  a.Set((uint32_t)2, Napi::Number::New(env, r.right - r.left));
  a.Set((uint32_t)3, Napi::Number::New(env, r.bottom - r.top));
  return a;
}

// surfaceInfo() — where the video window is. `hostIsBelow`: it is the next window under the BrowserWindow on the
// desktop. `children` are the BrowserWindow's own child windows (Chromium's), top first; the host is not one of
// them. Read by the diagnostics overlay and by the Windows smoke test.
Napi::Value SurfaceInfo(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  out.Set("attached", Napi::Boolean::New(env, gHost != nullptr && IsWindow(gHost)));
  out.Set("started", Napi::Boolean::New(env, gMpv != nullptr));
  out.Set("libmpv", Napi::String::New(env, gLibPath));
  if (!gParent || !IsWindow(gParent)) return out;
  RECT pc;
  GetClientRect(gParent, &pc);
  Napi::Array client = Napi::Array::New(env, 2);
  client.Set((uint32_t)0, Napi::Number::New(env, pc.right - pc.left));
  client.Set((uint32_t)1, Napi::Number::New(env, pc.bottom - pc.top));
  out.Set("client", client);
  out.Set("parentExStyle", Napi::Number::New(env, (double)(DWORD)GetWindowLongPtrW(gParent, GWL_EXSTYLE)));
  out.Set("parentStyle", Napi::Number::New(env, (double)(DWORD)GetWindowLongPtrW(gParent, GWL_STYLE)));
  Napi::Array children = Napi::Array::New(env);
  uint32_t n = 0;
  for (HWND c = GetWindow(gParent, GW_CHILD); c && n < 64; c = GetWindow(c, GW_HWNDNEXT)) {
    wchar_t cls[128];
    cls[0] = 0;
    GetClassNameW(c, cls, 128);
    Napi::Object o = Napi::Object::New(env);
    o.Set("className", Napi::String::New(env, Narrow(cls)));
    o.Set("isHost", Napi::Boolean::New(env, c == gHost));
    o.Set("visible", Napi::Boolean::New(env, IsWindowVisible(c) != 0));
    o.Set("enabled", Napi::Boolean::New(env, IsWindowEnabled(c) != 0));
    o.Set("exStyle", Napi::Number::New(env, (double)(DWORD)GetWindowLongPtrW(c, GWL_EXSTYLE)));
    o.Set("rect", RectOf(env, c, gParent));
    children.Set(n++, o);
  }
  out.Set("children", children);
  if (gHost && IsWindow(gHost)) {
    out.Set("hostIsBelow", Napi::Boolean::New(env, GetWindow(gParent, GW_HWNDNEXT) == gHost));
    out.Set("hostTopmost", Napi::Boolean::New(env, IsTopmost(gHost)));
    out.Set("hostHandle", Napi::Number::New(env, (double)(intptr_t)gHost)); // for the smoke test, to put a window above it
    out.Set("hostVisible", Napi::Boolean::New(env, IsWindowVisible(gHost) != 0));
    out.Set("hostIsChild", Napi::Boolean::New(env, GetAncestor(gHost, GA_PARENT) == gParent));
    HWND video = GetWindow(gHost, GW_CHILD); // mpv's own window, once mpv has created it
    out.Set("mpvWindow", Napi::Boolean::New(env, video != nullptr));
    if (video) {
      wchar_t cls[128];
      cls[0] = 0;
      GetClassNameW(video, cls, 128);
      out.Set("mpvWindowClass", Napi::String::New(env, Narrow(cls)));
      out.Set("mpvWindowRect", RectOf(env, video, gParent));
      out.Set("mpvWindowVisible", Napi::Boolean::New(env, IsWindowVisible(video) != 0));
    }
  }
  return out;
}

// screenPixel(x, y) — the colour on screen at a point given in the BrowserWindow's client coordinates
// (physical pixels): what the desktop compositor actually shows there, video and page together.
// Returns [r, g, b], or null when the point cannot be read.
Napi::Value ScreenPixel(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!gParent || !IsWindow(gParent) || info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) return env.Null();
  POINT p = { (LONG)info[0].As<Napi::Number>().Int32Value(), (LONG)info[1].As<Napi::Number>().Int32Value() };
  if (!ClientToScreen(gParent, &p)) return env.Null();
  HDC dc = GetDC(nullptr);
  if (!dc) return env.Null();
  COLORREF c = GetPixel(dc, p.x, p.y);
  ReleaseDC(nullptr, dc);
  if (c == CLR_INVALID) return env.Null();
  Napi::Array a = Napi::Array::New(env, 3);
  a.Set((uint32_t)0, Napi::Number::New(env, GetRValue(c)));
  a.Set((uint32_t)1, Napi::Number::New(env, GetGValue(c)));
  a.Set((uint32_t)2, Napi::Number::New(env, GetBValue(c)));
  return a;
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  exports.Set("attachTestSurface", Napi::Function::New(env, AttachTestSurface));
  exports.Set("setEventListener", Napi::Function::New(env, SetEventListener));
  exports.Set("startPlayer", Napi::Function::New(env, StartPlayer));
  exports.Set("command", Napi::Function::New(env, Command));
  exports.Set("playerStat", Napi::Function::New(env, PlayerStat));
  exports.Set("mediaStats", Napi::Function::New(env, MediaStats));
  exports.Set("setProperty", Napi::Function::New(env, SetProperty));
  exports.Set("detach", Napi::Function::New(env, Detach));
  exports.Set("surfaceInfo", Napi::Function::New(env, SurfaceInfo));
  exports.Set("screenPixel", Napi::Function::New(env, ScreenPixel));
  // Safety net: tear down at environment shutdown even if the window's handlers were bypassed.
  napi_add_env_cleanup_hook(env, [](void*) { DetachCore(); }, nullptr);
  return exports;
}

} // namespace

NODE_API_MODULE(mpv_render, Init)
