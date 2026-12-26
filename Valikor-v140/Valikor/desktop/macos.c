#include <dlfcn.h>
#include <stdbool.h>
#include <stddef.h>

typedef void *Obj;
typedef void *Sel;
typedef struct { double x, y, width, height; } Rect;

static void *send;
static Obj (*get_class)(const char *);
static Sel (*get_selector)(const char *);
#define CALL(type, ...) ((type (*)(Obj, Sel, ##__VA_ARGS__))send)
#define S(name) get_selector(name)
#define C(name) get_class(name)

static Obj string(const char *value) {
  return CALL(Obj, const char *)(C("NSString"), S("stringWithUTF8String:"), value);
}
static bool terminate_after_close(Obj delegate, Sel command, Obj application) {
  return true;
}

int main(void) {
  if (!dlopen("/System/Library/Frameworks/AppKit.framework/AppKit",RTLD_NOW|RTLD_GLOBAL) ||
      !dlopen("/System/Library/Frameworks/WebKit.framework/WebKit",RTLD_NOW|RTLD_GLOBAL)) return 1;
  send = dlsym(RTLD_DEFAULT,"objc_msgSend");
  get_class = dlsym(RTLD_DEFAULT,"objc_getClass");
  get_selector = dlsym(RTLD_DEFAULT,"sel_registerName");
  Obj (*allocate_class)(Obj,const char *,size_t) = dlsym(RTLD_DEFAULT,"objc_allocateClassPair");
  void (*register_class)(Obj) = dlsym(RTLD_DEFAULT,"objc_registerClassPair");
  bool (*add_method)(Obj,Sel,void *,const char *) = dlsym(RTLD_DEFAULT,"class_addMethod");
  if (!send || !get_class || !get_selector || !allocate_class || !register_class || !add_method) return 1;

  Obj pool = CALL(Obj)(C("NSAutoreleasePool"),S("new"));
  Obj app = CALL(Obj)(C("NSApplication"),S("sharedApplication"));
  CALL(bool,long)(app,S("setActivationPolicy:"),0);
  Obj delegate_class = allocate_class(C("NSObject"),"TaviGameDelegate",0);
  add_method(delegate_class,S("applicationShouldTerminateAfterLastWindowClosed:"),terminate_after_close,"B@:@");
  register_class(delegate_class);
  Obj delegate = CALL(Obj)(delegate_class,S("new"));
  CALL(void,Obj)(app,S("setDelegate:"),delegate);
  CALL(void)(app,S("finishLaunching"));

  Rect frame = {0,0,1060,740};
  Obj window = CALL(Obj)(C("NSWindow"),S("alloc"));
  window = CALL(Obj,Rect,unsigned long,unsigned long,bool)(window,
    S("initWithContentRect:styleMask:backing:defer:"),frame,15,2,false);
  CALL(void,Obj)(window,S("setTitle:"),string("תביא את החפץ!"));
  CALL(void)(window,S("center"));

  Obj config = CALL(Obj)(C("WKWebViewConfiguration"),S("new"));
  Obj web = CALL(Obj)(C("WKWebView"),S("alloc"));
  web = CALL(Obj,Rect,Obj)(web,S("initWithFrame:configuration:"),frame,config);
  CALL(void,Obj)(window,S("setContentView:"),web);
  Obj url = CALL(Obj,Obj)(C("NSURL"),S("URLWithString:"),
    string("https://tofesu-et-hahafetz.stellarcargo8.chatgpt.site/"));
  Obj request = CALL(Obj,Obj)(C("NSURLRequest"),S("requestWithURL:"),url);
  CALL(Obj,Obj)(web,S("loadRequest:"),request);
  CALL(void,Obj)(window,S("makeKeyAndOrderFront:"),NULL);
  CALL(void,bool)(app,S("activateIgnoringOtherApps:"),true);
  CALL(void)(app,S("run"));
  CALL(void)(pool,S("drain"));
  return 0;
}
