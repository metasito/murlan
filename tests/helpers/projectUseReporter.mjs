// The configs cannot be imported by plain node (extensionless imports, `__dirname`), so their
// resolved `use` is read through Playwright's own loader with `--list`.
export default class ProjectUseReporter {
  onBegin(config) {
    process.stdout.write(`${JSON.stringify(config.projects.map((p) => ({ name: p.name, use: p.use })))}\n`);
  }
  printsToStdio() {
    return true;
  }
}
