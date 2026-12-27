// Trial only. Says which OpenGL this Mac offers for the pixel formats mpv_addon.mm asks for, in the same order.
//   clang -framework Cocoa -framework OpenGL gl-info.m -o gl-info && ./gl-info
#define GL_SILENCE_DEPRECATION
#import <Cocoa/Cocoa.h>
#import <OpenGL/gl3.h>
static void say(const char* name, NSOpenGLPixelFormatAttribute* a) {
  NSOpenGLPixelFormat* p = [[NSOpenGLPixelFormat alloc] initWithAttributes:a];
  if (!p) { printf("info  gl %s: not offered\n", name); return; }
  NSOpenGLContext* c = [[NSOpenGLContext alloc] initWithFormat:p shareContext:nil];
  [c makeCurrentContext];
  printf("info  gl %s: %s, %s\n", name, (const char*)glGetString(GL_RENDERER), (const char*)glGetString(GL_VERSION));
}
int main(void) {
  NSOpenGLPixelFormatAttribute hdr[] = { NSOpenGLPFAOpenGLProfile, NSOpenGLProfileVersion3_2Core, NSOpenGLPFADoubleBuffer, NSOpenGLPFAAccelerated, NSOpenGLPFAColorFloat, NSOpenGLPFAColorSize, 64, 0 };
  NSOpenGLPixelFormatAttribute sdr[] = { NSOpenGLPFAOpenGLProfile, NSOpenGLProfileVersion3_2Core, NSOpenGLPFADoubleBuffer, NSOpenGLPFAAccelerated, NSOpenGLPFAColorSize, 24, NSOpenGLPFAAlphaSize, 8, 0 };
  NSOpenGLPixelFormatAttribute soft[] = { NSOpenGLPFAOpenGLProfile, NSOpenGLProfileVersion3_2Core, NSOpenGLPFADoubleBuffer, NSOpenGLPFAColorSize, 24, NSOpenGLPFAAlphaSize, 8, 0 };
  @autoreleasepool { say("accelerated, float", hdr); say("accelerated, 8 bit", sdr); say("any, 8 bit", soft); }
  return 0;
}
