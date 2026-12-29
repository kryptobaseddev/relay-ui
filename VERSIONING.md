# Managing Relay releases

The kit uses `main` for the working release line. The Git tag `v1.0.0` preserves the original library. The tag `v1.1.0` adds the shared PIN experience.

## Connect a private repository

Extract the entire kit, keeping the hidden `.git` and `.github` directories. In the folder containing `package.json`, inspect the local history and remotes.

```sh
git status --short --branch
git log --oneline --decorate -5
git tag --list
git remote -v
```

If the tags are missing, check that the archive tool retained hidden folders before continuing. Preserve the existing Git history.

For a new repository, sign in with the GitHub CLI and confirm the account. Replace `OWNER` with the user or organization that will own Relay. Run the creation command once, in a checkout without an existing `origin`.

```sh
gh auth login --hostname github.com --web
gh auth status --hostname github.com
gh repo create OWNER/Relay-Card-Kit --private --source=. --remote=origin
```

If you already created an empty repository in GitHub, skip `gh repo create` and add its URL with `git remote add origin https://github.com/OWNER/Relay-Card-Kit.git`. If the remote has commits, review its history before merging.

Verify the remote URL. Push the branch and the two existing tags.

```sh
git remote get-url origin
git push --set-upstream origin main
git push origin refs/tags/v1.0.0 refs/tags/v1.1.0
```

## Check changes

Use Node.js 24 and the checked-in lockfile. Run these checks before merging a change.

```sh
npm ci
npm test
npm run build
npm run reference
git diff -- reference/
```

Review reference changes and commit intentional updates alongside the source. Open `dist/index.html` in a browser and try the changed interaction with test data.

**Relay checks** runs on pull requests targeting `main`, pushes to `main`, version tag pushes and manual runs. It checks for a nonempty build and compares the generated reference with the tracked files. This workflow has read-only repository permissions.

## Tag and release

Use a patch release for a compatible fix, a minor release for a compatible feature, and a major release for breaking integration changes. Keep existing tags unchanged.

For example, to prepare version 1.1.1 on a release branch, run `npm version 1.1.1 --no-git-tag-version`. Review the package and lockfile changes, update release notes, rerun the checks and merge the reviewed changes into `main`.

After confirming the intended commit on `main`, tag it and draft a GitHub release.

```sh
git switch main
git pull --ff-only
git status --short --branch
git log -1 --oneline
git tag -a v1.1.1 -m "Relay 1.1.1"
git push origin refs/tags/v1.1.1
gh release create v1.1.1 --verify-tag --draft --generate-notes --title "Relay 1.1.1"
```

For the included version, push the existing tags first and use `gh release create v1.1.0 --verify-tag --draft --generate-notes --title "Relay 1.1.0"`. Attach the matching HTML, guide and kit to the draft. Review the release notes and successful checks before publishing.

## Host the static demo

Publishing is optional. **A private repository can still produce a publicly visible Pages site.** Review the intended audience, plan and organization policy before enabling it. Publish only synthetic data. Keep real users, household PINs, tokens and device endpoints outside the demo. A browser PIN prompt cannot enforce access to a physical device.

1. In the GitHub repository, open **Settings → Pages**. Under **Build and deployment**, choose **GitHub Actions** as the source.
2. In **Settings → Environments**, review the `github-pages` environment. Restrict deployments to `main` and configure reviewers if desired.
3. Open **Actions → Publish Relay demo → Run workflow** and choose `main`.
4. After deployment succeeds, open the environment URL shown on the workflow run. Confirm the expected version and test enrollment with a disposable PIN.

The manual workflow accepts the `main` branch only. It runs the tests and build, then stages only `dist/index.html` for Pages. The deploy job receives the Pages and identity-token write permissions. Pushing commits and tags or publishing a GitHub release does not trigger this deployment.

To inspect an earlier release, run `git worktree add --detach ../Relay-review v1.0.0` from a checkout with a free sibling path. To roll back a hosted change, review a revert on `main`, rerun checks and manually publish the corrected build.

## GitHub references

- [Create a repository from local source](https://cli.github.com/manual/gh_repo_create)
- [Draft a release from an existing tag](https://cli.github.com/manual/gh_release_create)
- [Choose a Pages publishing source and review visibility](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [Use a custom Pages workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
