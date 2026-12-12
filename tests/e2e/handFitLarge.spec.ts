// The two larger landscape phones of tests/e2e/helpers/handFit.ts, and the portrait ones.
import { handFitTests, LANDSCAPE, portraitTests } from "./helpers/handFit";

handFitTests(LANDSCAPE.filter((p) => p.width >= 870));
portraitTests();
