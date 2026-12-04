# Production deployment

Production runs on Debian 13. Caddy 2.6.2, PostgreSQL 17, Node 20 and Git are installed from Debian repositories. .NET SDK 10 is installed from Microsoft's Debian 13 repository. The API itself is published as a self-contained Linux x64 executable.

`todo-inn-deploy.timer` checks GitHub `master` every ten minutes. The server clones `https://github.com/Daniar-cmd/To-Do-Inn.git` at the current `master` commit, installs locked npm dependencies, runs the TypeScript and frontend checks, builds the frontend and API, backs up the active release and `todo_inn` database, applies versioned schema migrations, then atomically switches `/opt/todo-inn/current`. It restarts `todo-inn-api.service` and checks `/ready`. A failed health check switches back to the previous release. Database migrations must remain backward compatible with the previous release; database restoration is a separate manual recovery operation.

The deploy program is [tools/deploy/deploy-from-github.sh](../../tools/deploy/deploy-from-github.sh). The unit and timer are in [infra/systemd](../../infra/systemd). Install them on the server as `/usr/local/sbin/todo-inn-deploy` and `/etc/systemd/system/todo-inn-deploy.{service,timer}`, then run `systemctl daemon-reload` and `systemctl enable --now todo-inn-deploy.timer`. Run `systemctl start todo-inn-deploy.service` for an immediate deployment and inspect `journalctl -u todo-inn-deploy.service` for results.

Only reviewed changes merged into `master` enter production. Keep feature work in `development`. The deploy lock prevents overlapping runs. Backups are root-only files in `/var/backups/todo-inn/`; the previous release remains in `/opt/todo-inn/releases/`.
