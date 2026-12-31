#import "MurlanReactNativeFlags.h"

#import <React/RCTEnhancedScrollView.h>
#import <memory>
#import <objc/runtime.h>
#import <react/featureflags/ReactNativeFeatureFlags.h>
#import <react/featureflags/ReactNativeFeatureFlagsOverridesOSSStable.h>

using namespace facebook::react;

namespace {
// The stable release level `ExpoReactNativeFactory` chose (app.json sets none), and this one flag.
class StableWithSwiftUIFilters : public ReactNativeFeatureFlagsOverridesOSSStable {
 public:
  bool enableSwiftUIBasedFilters() override
  {
    return true;
  }
};
} // namespace

@implementation MurlanReactNativeFlags

+ (void)enableSwiftUIFilters
{
  ReactNativeFeatureFlags::dangerouslyForceOverride(std::make_unique<StableWithSwiftUIFilters>());
}

+ (void)hideScrollEdgeEffects
{
#if defined(__IPHONE_OS_VERSION_MAX_ALLOWED) && __IPHONE_OS_VERSION_MAX_ALLOWED >= 260000
  if (@available(iOS 26.0, *)) {
    SEL selector = @selector(didMoveToWindow);
    Method inherited = class_getInstanceMethod(RCTEnhancedScrollView.class, selector);
    void (*original)(id, SEL) = (void (*)(id, SEL))method_getImplementation(inherited);
    IMP hides = imp_implementationWithBlock(^(UIScrollView *scroller) {
      original(scroller, selector);
      scroller.topEdgeEffect.hidden = YES;
      scroller.bottomEdgeEffect.hidden = YES;
      scroller.leftEdgeEffect.hidden = YES;
      scroller.rightEdgeEffect.hidden = YES;
    });
    // Adds or replaces it on React Native's own class alone, never on UIKit's.
    class_replaceMethod(RCTEnhancedScrollView.class, selector, hides, method_getTypeEncoding(inherited));
  }
#endif
}

@end
