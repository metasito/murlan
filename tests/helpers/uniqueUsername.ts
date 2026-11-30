// Lives with the e2e navigation helper, which the parity targets already reach as plumbing
// (tests/tooling/targetFreeze.test.ts); tests/tooling/inlineUsernames.test.ts refuses an
// integration test building a name from the clock instead.
export { uniqueUsername } from "../e2e/helpers/navigation.ts";
