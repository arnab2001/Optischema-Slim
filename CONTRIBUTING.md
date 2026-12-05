# Contributing

Thanks for helping. OptiSchema is maintained by one person, so small, focused changes are easiest to review.

## Get set up

Follow [Local development](docs/setup.md#local-development). It covers installing dependencies, running the backend and frontend, and running the tests.

## Issues

- Search [existing issues](https://github.com/arnab2001/Optischema-Slim/issues) first.
- For a bug, include what you ran, what you expected, what happened, where OptiSchema runs and where PostgreSQL runs. Leave out passwords and private host names.

## Pull requests

- Link the issue the change addresses.
- Keep one topic per pull request. Cleanup goes in its own pull request.
- Add an entry under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md): what changed, from a user's point of view, under Added, Changed, Fixed, Removed or Security. CI checks for it. For changes with nothing to tell users, such as CI-only edits, add the `skip-changelog` label.
- Before opening it, run the backend tests and the frontend checks:

  ```sh
  cd backend && ./venv/bin/python -m pytest -q tests
  cd frontend && npx tsc --noEmit -p . && npm run build
  ```

- If you add or update a dependency, follow [Dependencies](docs/setup.md#dependencies): edit the requirements or `package.json`, then commit the regenerated lock file.
- If the change affects reports or tracking, also run `./demo/query-outcome.sh --check` and include its output.
