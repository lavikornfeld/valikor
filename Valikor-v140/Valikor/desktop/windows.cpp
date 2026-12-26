#include <windows.h>
#include <webview/webview.h>
#include <string>

int WINAPI WinMain(HINSTANCE instance, HINSTANCE, LPSTR, int) {
  wchar_t localAppData[MAX_PATH];
  DWORD length = GetEnvironmentVariableW(L"LOCALAPPDATA", localAppData, MAX_PATH);
  if (length && length < MAX_PATH) {
    std::wstring profile(localAppData);
    profile += L"\\TaviEtHaHafetz-WebView";
    SetEnvironmentVariableW(L"WEBVIEW2_USER_DATA_FOLDER",profile.c_str());
  }
  webview_t game = webview_create(0, nullptr);
  if (!game) {
    MessageBoxW(nullptr, L"Microsoft Edge WebView2 Runtime is required to open the game.", L"Tavi Et HaHafetz", MB_ICONERROR);
    return 1;
  }
  HWND window = static_cast<HWND>(webview_get_window(game));
  HICON icon = LoadIconW(instance, MAKEINTRESOURCEW(1));
  if (icon) {
    SendMessageW(window, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(icon));
    SendMessageW(window, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(icon));
  }
  webview_set_title(game, u8"תביא את החפץ!");
  webview_set_size(game, 1080, 760, WEBVIEW_HINT_NONE);
  webview_set_size(game, 360, 470, WEBVIEW_HINT_MIN);
  webview_navigate(game, "https://tofesu-et-hahafetz.stellarcargo8.chatgpt.site/");
  webview_run(game);
  webview_destroy(game);
  return 0;
}
