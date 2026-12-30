/**
 * GitHub over `gh api`: every issue, pull request and CI run the tools read or write, and whose words
 * they trust. The label set is `docs/agents/issue-tracker.md`'s.
 *
 * REST only: `gh issue` and `gh pr` go through GraphQL, which a Claude Code cloud session is refused.
 */
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { gh as ghCli, REPO } from "../../scripts/lib/cli.mjs";

export const TRUSTED_AUTHORS = ["OWNER", "COLLABORATOR"];

/** The repo is public: every marker parser reads only what this keeps. Either API's spelling. */
export const isTrusted = (/** @type {{authorAssociation?: string, author_association?: string}} */ x) =>
  TRUSTED_AUTHORS.includes(x?.authorAssociation ?? x?.author_association ?? "");

const AUTOMATION = "github-actions[bot]";

/** @template {{authorAssociation?: string, author_association?: string}} T @param {T[]} comments */
export const trustedComments = (comments) => comments.filter(isTrusted);

/** Rule 25's read, keeping only trusted authors' comments: a later comment overrides the body. */
export const readIssue = (n) => `node tools/agent/tracker.mjs read ${n}`;

export const OUTSIDER_BODY = "(opened from outside the repo, body not shown)";

/** What rule 25's read prints: the title, the body (an outsider's is withheld, the repo's own automation's is not), then each trusted comment as `--- login: body`. */
export function issueText(n, tracker = ghTracker()) {
  const issue = tracker.read(n);
  return [issue.title, isTrusted(issue) || issue.user?.login === AUTOMATION ? (issue.body ?? "") : OUTSIDER_BODY, ...tracker.comments(n).map((c) => `--- ${c.author.login}: ${c.body}`)].join("\n");
}

const upper = (s) => (s ? String(s).toUpperCase() : null);

/** @typedef {{body: string, authorAssociation: string, author: {login: string}, createdAt: string}} Comment */
/** @returns {Comment} */
const commentOf = (c) => ({
  body: c.body ?? "",
  authorAssociation: c.author_association ?? "",
  author: { login: c.user?.login ?? "" },
  createdAt: c.created_at ?? "",
});

/** @typedef {{number: number, state: string, headRefName: string|null, headRefOid: string|null, mergedAt: string|null, changedFiles?: number}} Pr */
/** @returns {Pr} */
const prOf = (p) => ({
  number: p.number,
  state: p.merged_at ? "MERGED" : upper(p.state),
  headRefName: p.head?.ref ?? null,
  headRefOid: p.head?.sha ?? null,
  mergedAt: p.merged_at ?? null,
  ...(p.changed_files === undefined ? {} : { changedFiles: p.changed_files }),
});

/**
 * @typedef {{number: number, title: string, author_association?: string, labels: {name: string}[], milestone: {title: string}|null, blocked: boolean}} OpenIssue
 */
const openIssueOf = (i) => ({
  number: i.number,
  title: i.title,
  author_association: i.author_association,
  labels: (i.labels ?? []).map((l) => ({ name: l.name })),
  milestone: i.milestone ? { title: i.milestone.title } : null,
  blocked: (i.issue_dependencies_summary?.blocked_by ?? 0) > 0,
});

/** @typedef {{databaseId: number, status: string, conclusion: string|null, headSha: string, attempt: number, url: string, event: string, branch: string, createdAt: string}} CiRun */
/** @returns {CiRun} */
const runOf = (r) => ({ databaseId: r.id, status: r.status, conclusion: r.conclusion ?? null, headSha: r.head_sha, attempt: r.run_attempt, url: r.html_url, event: r.event, branch: r.head_branch, createdAt: r.created_at });

/** @typedef {{number: number, title: string, url: string, state: string, createdAt: string}} Labelled */

/** @typedef {(args: string[], opts?: import("../../scripts/lib/cli.mjs").RunOptions) => string} Gh */
/** @param {Gh} [gh] */
export function ghTracker(gh = ghCli, repo = REPO) {
  const issues = `repos/${repo}/issues`;
  const pulls = `repos/${repo}/pulls`;
  const actions = `repos/${repo}/actions`;
  const get = (path, opts) => JSON.parse(gh(["api", path], opts));
  // `--slurp` wraps each page, so a listing past one page is read whole rather than cut at its first.
  const all = (path, opts) => JSON.parse(gh(["api", "--paginate", "--slurp", path], opts)).flat();
  const headOf = (branch) => encodeURIComponent(`${repo.split("/")[0]}:${branch}`);

  // One replace of the whole set, so a transition lands whole or not at all: an add and a remove sent
  // apart leave both sets on when the second fails. Labels the transition does not name are kept.
  /** @type {(n: number, change: {add?: string[], remove?: string[]}) => void} */
  const relabel = (n, { add = [], remove = [] }) => {
    const now = get(`${issues}/${n}`).labels.map((l) => l.name);
    const target = [...new Set([...now.filter((l) => !remove.includes(l)), ...add])];
    if (target.length === now.length && target.every((l) => now.includes(l))) return;
    if (target.length === 0) gh(["api", "-X", "DELETE", `${issues}/${n}/labels`]);
    else gh(["api", "-X", "PUT", `${issues}/${n}/labels`, ...target.flatMap((l) => ["-f", `labels[]=${l}`])]);
  };
  /** @type {(n: number, opts?: {all?: boolean} & import("../../scripts/lib/cli.mjs").RunOptions) => Comment[]} */
  const comments = (n, { all: everyone = false, ...opts } = {}) => {
    const got = all(`${issues}/${n}/comments?per_page=100`, opts).map(commentOf);
    return everyone ? got : trustedComments(got);
  };

  return {
    relabel,
    comment: (n, bodyFile) => void gh(["api", "-X", "POST", `${issues}/${n}/comments`, "-F", `body=@${bodyFile}`]),
    /** The issue as REST has it: body, labels and `issue_dependencies_summary`. */
    read: (n, opts) => get(`${issues}/${n}`, opts),
    /** Trusted comments only, unless `all`. Throws on failure; the caller decides what that means. */
    comments,
    /** Every state, newest first: with a branch, its own; without, the newest hundred. @returns {Pr[]} */
    prsFor: ({ branch }, opts) =>
      get(branch ? `${pulls}?state=all&head=${headOf(branch)}&per_page=20` : `${pulls}?state=all&per_page=100`, opts).map(prOf),
    /** @type {(o: {head: string, title: string, body?: string, bodyFile?: string, draft?: boolean}, opts?: import("../../scripts/lib/cli.mjs").RunOptions) => string} the new pull request's URL */
    createPr: ({ head, title, body, bodyFile, draft = false }, opts) =>
      JSON.parse(
        gh(["api", "-X", "POST", pulls, "-f", "base=main", "-f", `head=${head}`, "-f", `title=${title}`, ...(body === undefined ? ["-F", `body=@${bodyFile}`] : ["-f", `body=${body}`]), ...(draft ? ["-F", "draft=true"] : [])], opts),
      ).html_url,
    editPr: (n, bodyFile, opts) => void gh(["api", "-X", "PATCH", `${pulls}/${n}`, "-F", `body=@${bodyFile}`], opts),
    /**
     * Rule 14's merge of the head read here, a draft marked ready first. GitHub refuses it until `CI gate`
     * is green, and deletes the branch. Marking ready is GraphQL: a cloud session has a REST route of its own.
     */
    mergePr: (n, opts) => {
      const pr = get(`${pulls}/${n}`, opts);
      if (pr.draft) {
        try {
          gh(["api", "-X", "POST", `${pulls}/${n}/ccr/ready_for_review`], opts);
        } catch {
          gh(["pr", "ready", String(n), "--repo", repo], opts);
        }
      }
      return JSON.parse(gh(["api", "-X", "PUT", `${pulls}/${n}/merge`, "-f", "merge_method=merge", "-f", `sha=${pr.head.sha}`], opts)).sha;
    },
    /** @returns {OpenIssue[]} */
    openIssues: (opts) => all(`${issues}?state=open&per_page=100`, opts).filter((i) => !i.pull_request).map(openIssueOf),
    /** @type {(o: {title: string, bodyFile?: string, body?: string, labels?: string[]}, opts?: import("../../scripts/lib/cli.mjs").RunOptions) => string} the new issue's URL */
    createIssue: ({ title, bodyFile, body, labels = [] }, opts) =>
      JSON.parse(
        gh(["api", "-X", "POST", issues, "-f", `title=${title}`, ...(body === undefined ? ["-F", `body=@${bodyFile}`] : ["-f", `body=${body}`]), ...labels.flatMap((l) => ["-f", `labels[]=${l}`])], opts),
      ).html_url,
    /**
     * Issues carrying `label`, newest first: every page, or the newest `limit` alone. REST lists pull
     * requests among issues; they are dropped.
     * @type {(label: string, o?: {state?: "open"|"closed"|"all", limit?: number}, opts?: import("../../scripts/lib/cli.mjs").RunOptions) => Labelled[]}
     */
    labelled: (label, { state = "open", limit } = {}, opts) => {
      const path = `${issues}?labels=${encodeURIComponent(label)}&state=${state}&per_page=${limit ?? 100}`;
      return (limit ? get(path, opts) : all(path, opts))
        .filter((i) => !i.pull_request)
        .map((i) => ({ number: i.number, title: i.title, url: i.html_url, state: upper(i.state), createdAt: i.created_at }));
    },
    /** One workflow's runs, ci.yml's unless asked — `main` carries others on their own schedule — newest first. */
    /** @type {(q: {workflow?: string, branch?: string, commit?: string, status?: string, event?: string, limit?: number}, opts?: import("../../scripts/lib/cli.mjs").RunOptions) => CiRun[]} */
    ciRuns: ({ workflow = "ci.yml", branch, commit, status, event, limit = 1 }, opts) => {
      const query = [branch && `branch=${encodeURIComponent(branch)}`, commit && `head_sha=${commit}`, status && `status=${status}`, event && `event=${event}`, `per_page=${limit}`];
      return get(`${actions}/workflows/${workflow}/runs?${query.filter(Boolean).join("&")}`, opts).workflow_runs.map(runOf);
    },
    /** @type {(id: number, o?: {attempt?: number}, opts?: import("../../scripts/lib/cli.mjs").RunOptions) => CiRun} */
    run: (id, { attempt } = {}, opts) => runOf(get(`${actions}/runs/${id}${attempt ? `/attempts/${attempt}` : ""}`, opts)),
    /** Every job of the run, or of one attempt, in the shape `gh run view --json jobs` gave them. */
    /** @type {(id: number, o?: {attempt?: number}, opts?: import("../../scripts/lib/cli.mjs").RunOptions) => {name: string, status: string, conclusion: string|null, databaseId: number, steps: {name: string, conclusion: string|null}[]}[]} */
    runJobs: (id, { attempt } = {}, opts) =>
      JSON.parse(gh(["api", "--paginate", "--slurp", `${actions}/runs/${id}${attempt ? `/attempts/${attempt}` : ""}/jobs?per_page=100`], opts))
        .flatMap((page) => page.jobs ?? [])
        .map((j) => ({
          name: j.name,
          status: j.status,
          conclusion: j.conclusion,
          databaseId: j.id,
          steps: (j.steps ?? []).map((s) => ({ name: s.name, conclusion: s.conclusion })),
        })),
    /** @returns {string[]} */
    annotations: (checkRunId, opts) => get(`repos/${repo}/check-runs/${checkRunId}/annotations`, opts).map((a) => a.message),
    /** @returns {{file: string, state: string}[]} every workflow GitHub knows, by the file's basename. */
    workflows: (opts) =>
      JSON.parse(gh(["api", "--paginate", "--slurp", `${actions}/workflows?per_page=100`], opts))
        .flatMap((page) => page.workflows ?? [])
        .map((w) => ({ file: w.path.split("/").pop(), state: w.state })),
    /**
     * Every issue body and comment written since `since` by the repo's own automation or a trusted author.
     * @type {(since: string, opts?: import("../../scripts/lib/cli.mjs").RunOptions) => string[]}
     */
    writtenSince: (since, opts) =>
      [`${issues}?state=all&since=${since}&per_page=100`, `${issues}/comments?since=${since}&per_page=100`]
        .flatMap((path) => all(path, opts))
        .filter((w) => isTrusted(w) || w.user?.login === AUTOMATION)
        .map((w) => w.body ?? ""),
    /** Closed as completed, with `why`, when given, as its last comment. */
    closeIssue: (n, why, opts) => {
      if (why) gh(["api", "-X", "POST", `${issues}/${n}/comments`, "-f", `body=${why}`], opts);
      gh(["api", "-X", "PATCH", `${issues}/${n}`, "-f", "state=closed", "-f", "state_reason=completed"], opts);
    },
    /** News on an open issue: `comment` posted, then its title moved, when given one. */
    /** @type {(n: number, news: {comment: string, title?: string}, opts?: import("../../scripts/lib/cli.mjs").RunOptions) => void} */
    followUp: (n, { comment, title }, opts) => {
      gh(["api", "-X", "POST", `${issues}/${n}/comments`, "-f", `body=${comment}`], opts);
      if (title) gh(["api", "-X", "PATCH", `${issues}/${n}`, "-f", `title=${title}`], opts);
    },
  };
}

// Rule 25 names this entry, so a session reads an issue the same way wherever gh can reach REST.
/** `--flag value` pairs, repeatable flags gathered: what the CLI below reads. */
export function flagsOf(args) {
  /** @type {Record<string, string[]>} */
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const m = /^--([\w-]+)$/.exec(args[i]);
    if (m && i + 1 < args.length) (out[m[1]] ??= []).push(args[++i]);
    else out._.push(args[i]);
  }
  return out;
}

const USAGE = `usage: node tools/agent/tracker.mjs <verb> …
  read <n>                                       rule 25: title, body, trusted comments
  comment <n> --body-file <file>
  label <n> [--add <label>]… [--remove <label>]…
  create --title <title> --body-file <file> [--label <label>]…   prints the issue's URL
  close <n> [--comment <why>]                    closed as completed
  list [--label <label>] [--state open|closed|all]   open issues as JSON
  pr-create --head <branch> --title <title> --body-file <file>  a draft; prints its URL
  pr-edit <pr> --body-file <file>
  pr-merge <pr>                                  marks it ready and merges it; prints the merge commit`;

/**
 * The tracker as a session's commands: every write a session makes on an issue or pull request,
 * over REST. `gh issue` and `gh pr` are GraphQL, which a Claude Code cloud session is refused.
 */
export function runCli(argv, tracker = ghTracker(), say = console.log) {
  const [verb, ...rest] = argv;
  const f = flagsOf(rest);
  const n = Number(f._[0]);
  const one = (name) => f[name]?.[0];
  const need = (...names) => {
    for (const name of names) if (!one(name)) throw new Error(`${verb} needs --${name}\n${USAGE}`);
  };
  const numbered = () => {
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${verb} needs an issue or pull request number\n${USAGE}`);
  };
  switch (verb) {
    case "read":
      numbered();
      return say(issueText(n, tracker));
    case "comment":
      numbered();
      need("body-file");
      return tracker.comment(n, one("body-file"));
    case "label":
      numbered();
      return tracker.relabel(n, { add: f.add ?? [], remove: f.remove ?? [] });
    case "create":
      need("title", "body-file");
      return say(tracker.createIssue({ title: one("title"), bodyFile: one("body-file"), labels: f.label ?? [] }));
    case "close":
      numbered();
      return tracker.closeIssue(n, one("comment"));
    case "list": {
      const state = /** @type {"open"|"closed"|"all"} */ (one("state") ?? "open");
      const rows = one("label") ? tracker.labelled(one("label"), { state }) : tracker.openIssues();
      return say(JSON.stringify(rows.map((i) => ({ number: i.number, title: i.title, ...("labels" in i ? { author: i.author_association, labels: i.labels.map((l) => l.name), milestone: i.milestone?.title, blocked: i.blocked } : {}) }))));
    }
    case "pr-create":
      need("head", "title", "body-file");
      return say(tracker.createPr({ head: one("head"), title: one("title"), bodyFile: one("body-file"), draft: true }));
    case "pr-merge":
      numbered();
      return say(tracker.mergePr(n));
    case "pr-edit":
      numbered();
      need("body-file");
      return tracker.editPr(n, one("body-file"));
    default:
      throw new Error(USAGE);
  }
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  try {
    runCli(process.argv.slice(2));
  } catch (err) {
    console.error(String(err?.stderr?.trim() || err?.message || err));
    process.exit(2);
  }
}
