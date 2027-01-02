import { requireOptionalNativeModule } from "expo";

export interface MurlanAgeFeatures {
  /** Android, for what expo-age-range leaves out: whether the law where this player lives makes Google Play share their age. Shows nothing. */
  mandatorySharingAsync(): Promise<boolean>;
  /** iOS: running on Vision Pro, where calling DeclaredAgeRange crashes the app. */
  onVision?: boolean;
}

export default requireOptionalNativeModule<MurlanAgeFeatures>("MurlanAgeFeatures");
