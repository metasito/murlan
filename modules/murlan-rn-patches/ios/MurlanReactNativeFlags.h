#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface MurlanReactNativeFlags : NSObject

/**
 * Turns on React Native's SwiftUI view filters, which draw `grayscale()` on iOS. Call it on the main
 * thread after the React Native factory exists and before it starts: it swaps the flag store, which
 * nothing else may be reading then.
 */
+ (void)enableSwiftUIFilters;

/**
 * Turns off the blur iOS 26 lays over a scroller's edge once its content is moved past it. React Native has no prop
 * for it, and the app's own fades say that a list goes on. Call it once, before the first scroller is made.
 */
+ (void)hideScrollEdgeEffects;

@end

NS_ASSUME_NONNULL_END
