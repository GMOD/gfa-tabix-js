# Commit messages and release notes

`pnpm version` runs git-cliff, which writes each commit since the last tag into
CHANGELOG.md as one bullet: the subject line, then the body indented under it.
The GitHub release shows that section, so a commit message is read by users of
the package.

- Write a subject of at most 72 characters in conventional form, such as
  `feat: counts take unabridged`. It says what a caller can now do, or what
  changed for them
- Put the details in the body as a bullet list, one change per bullet, with API
  names in backticks
- For a breaking change, use `feat!:` and give each removed or changed name a
  bullet that says what to use in its place
- Define a term the first time a release note uses it. A reader of the notes has
  not read the code
- Leave out how the code got there: retries of an approach, internal class names
  and measurements that belong in `docs/`

```
feat!: unabridged reads as many walks in full as fit

- `unabridged` defaults to `"auto"`, which was `false`
- `expand` is removed. Pass the names to `unabridged`
- The result's `abridged` lists the walks left hollow
```

After a release, a section of CHANGELOG.md can be edited by hand. git-cliff
prepends new sections and leaves the old ones as they are.
