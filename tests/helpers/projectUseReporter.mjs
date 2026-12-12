// Prints each project's `use` as Playwright resolved it: the top-level `use` merged under the project's own.
export default class ProjectUseReporter {
  onBegin(config) {
    process.stdout.write(`${JSON.stringify(config.projects.map((p) => ({ name: p.name, use: p.use })))}\n`);
  }
  printsToStdio() {
    return true;
  }
}
