# Contributing

Thank you for your interest in contributing to React-Mentions!
This project is made possible by contributors like you, and we welcome any contributions to the code-base and the documentation.

## Environment

- Ensure you have Node 22 or later.
- Enable [Corepack](https://nodejs.org/api/corepack.html) and activate the pnpm version pinned by this repository with `corepack enable && corepack install`.
- Run `pnpm install` to install all needed dev dependencies.

## Layout

The repository is a pnpm workspace that publishes two packages, always at the same version:

- `packages/core` is `react-mentions-ts-core`: the components, the editing engine and their tests. It adds no classes.
- `packages/react-mentions-ts` is `react-mentions-ts`: the default Tailwind classes, wrappers that apply them to the core's components, the stylesheet and the codemods.

Scripts, configs and dev dependencies are in the root. Tests, the demo and the type-checks read both packages from source, so only the size and packaging checks need `pnpm build`.

To release, set the same version in both `package.json` files and in the `react-mentions-ts-core` dependency of `packages/react-mentions-ts/package.json`, then run `pnpm install` to update the lockfile.

Give the version a `## <version>` section in `CHANGELOG.md` too. Once it is on `master`, the `Draft release` workflow drafts a GitHub Release with that section as its notes (if a draft is deleted, run `Draft release` manually on `master` from the Actions tab to recreate it). The draft appears before CI on `master` finishes, so confirm CI is green before publishing — `release.yml` re-runs unit tests and packaging checks, but not browser tests. Publishing the draft sends both packages to npm, where a version can't be used twice. Until then, or until the next version, each merge moves the draft forward to the newest commit. Its notes stay as they are, so edit them by hand if the changelog changes later.

## Making Changes

Pull requests are encouraged. If you want to add a feature or fix a bug:

1. [Fork](https://docs.github.com/en/github/getting-started-with-github/fork-a-repo) and [clone](https://docs.github.com/en/github/creating-cloning-and-archiving-repositories/cloning-a-repository) the [repository](https://github.com/hbmartin/react-mentions-ts)
2. [Create a separate branch](https://docs.github.com/en/desktop/contributing-and-collaborating-using-github-desktop/managing-branches) for your changes
3. Make your changes, and ensure that it is formatted by oxfmt
4. Write tests that validate your change and/or fix.
5. Run `pnpm fmt && pnpm lint && pnpm typecheck && pnpm test && pnpm dupes && pnpm knip`
6. If coding a new feature, please add the examples to the example app (`/demo/src/examples`) and add the docs to the `README.md` file.
7. Push your branch and open a PR 🚀

## Performance Notes

The repository tracks deterministic perf results in Git notes under `refs/notes/perf`.

- Run `pnpm perf:check` to compare your current branch against the nearest recorded baseline on `origin/master`.
- Run `pnpm perf:record` only when you intend to attach a perf note to the current `HEAD` commit.

Optional local Git setup for maintainers:

```bash
git config --add remote.origin.fetch +refs/notes/perf:refs/notes/perf
git config --add notes.displayRef refs/notes/perf
git config --add notes.rewriteRef refs/notes/perf
```

With that config in place, `git log --notes=perf` and `git show --notes=perf <commit>` will display recorded perf notes locally.
