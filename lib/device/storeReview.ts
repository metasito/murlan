import * as StoreReview from "expo-store-review";

/** The system's own rating prompt. The OS decides whether it shows and says nothing back, so it is never retried. */
export function askForRating(): void {
  StoreReview.isAvailableAsync()
    .then((available) => (available ? StoreReview.requestReview() : undefined))
    .catch(() => {});
}
