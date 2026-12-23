#!/usr/bin/env bash
set -Eeuo pipefail

# Run as root on the production host. Only the GitHub master branch is deployed.
[[ $(id -u) -eq 0 ]] || { echo 'Run as root' >&2; exit 1; }
exec 9>/run/lock/todo-inn-deploy.lock
flock -n 9 || { echo 'Another deployment is running' >&2; exit 1; }

repo=https://github.com/Daniar-cmd/To-Do-Inn.git
root=/opt/todo-inn
backups=/var/backups/todo-inn
work=$(mktemp -d /tmp/todo-inn-deploy.XXXXXXXX)
previous=$(readlink -f "$root/current")
switched=0

cleanup() {
    code=$?
    trap - EXIT
    if (( code != 0 && switched )); then
        ln -s "$previous" "$root/current.rollback"
        mv -Tf "$root/current.rollback" "$root/current"
        systemctl restart todo-inn-api.service || true
        echo "Deployment failed; restored $previous" >&2
    fi
    rm -rf "$work"
    exit "$code"
}
trap cleanup EXIT

git clone --quiet --depth 1 --branch master "$repo" "$work/source"
commit=$(git -C "$work/source" rev-parse HEAD)
release="$root/releases/release-${commit:0:12}"
if [[ $(readlink -f "$root/current") == "$release" ]]; then
    echo "Already running $commit"
    exit 0
fi
[[ ! -e $release ]] || { echo "Release path already exists: $release" >&2; exit 1; }

cd "$work/source"
npm ci --no-audit --no-fund
npm run typecheck
npm run test:frontend
npm run build
dotnet publish backend/src/Workspace.Api/Workspace.Api.csproj -c Release -r linux-x64 --self-contained true \
    -o "$work/release/api" /p:UseAppHost=true
cp -a dist "$work/release/dist"
mkdir -p "$work/release/public"
cp public/favicon.svg "$work/release/public/"

install -d -m 0700 "$backups"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
tar -C "$root/releases" -czf "$backups/release-before-$stamp.tar.gz" "$(basename "$previous")"
database_name=$(sed -n 's/^ConnectionStrings__Workspace=.*Database=\([^;]*\).*/\1/p' /etc/todo-inn/aspnet.env)
[[ $database_name =~ ^[A-Za-z0-9_]+$ ]] || { echo 'Workspace database name is missing or invalid' >&2; exit 1; }
runuser -u postgres -- pg_dump --format=custom --dbname="$database_name" > "$work/database.dump"
mv "$work/database.dump" "$backups/database-before-$stamp.dump"
chmod 0600 "$backups"/*-before-"$stamp".*
pg_restore --list "$backups/database-before-$stamp.dump" >/dev/null

mv "$work/release" "$release"
chown -R root:root "$release"
find "$release" -type d -exec chmod 0755 {} +
find "$release" -type f -exec chmod 0644 {} +
chmod 0755 "$release/api/Workspace.Api"
printf '%s\n' "$commit" > "$release/commit.txt"

systemd-run --quiet --wait --pipe --collect \
    -p EnvironmentFile=/etc/todo-inn/aspnet.env \
    -p 'Environment=DOTNET_ENVIRONMENT=Production ASPNETCORE_ENVIRONMENT=Production PublicApi__Enabled=true PublicApi__SessionKeyDirectory=/var/lib/todo-inn/keys' \
    "$release/api/Workspace.Api" schema:migrate
ln -s "$release" "$root/current.next"
mv -Tf "$root/current.next" "$root/current"
switched=1
systemctl restart todo-inn-api.service
curl --fail --silent --show-error --retry 8 --retry-delay 2 --retry-connrefused \
    http://127.0.0.1:8002/ready >/dev/null
switched=0
echo "Deployed $commit; backup: $backups/database-before-$stamp.dump"
