import { requireOptionalNativeModule } from "expo";

/** What expo-age-range leaves out on Android; goes once it answers `isEligibleForAgeFeaturesAsync` there. */
export interface MurlanAgeFeatures {
  /** Whether the law where this player lives makes Google Play share their age. Shows nothing. */
  mandatorySharingAsync(): Promise<boolean>;
}

export default requireOptionalNativeModule<MurlanAgeFeatures>("MurlanAgeFeatures");
