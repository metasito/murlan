// The three smaller landscape phones of tests/e2e/helpers/handFit.ts.
import { handFitTests, LANDSCAPE } from "./helpers/handFit";

handFitTests(LANDSCAPE.filter((p) => p.width < 870));
