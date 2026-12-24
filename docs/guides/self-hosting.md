# Self-hosting

Huvela runs as one Node.js process and one PostgreSQL database. It needs no other service.

> [!WARNING]
> Huvela is an early release. Read [Known limitations](known-limitations.md) before you put real personal
> data in it, and keep backups.

## What you need

- PostgreSQL 16 or newer. For a trial, leave the database out: an embedded one runs inside the process.
- A persistent folder for uploaded files, or a private S3 bucket.
- HTTPS in front of the server (Caddy, nginx, a load balancer).
- To build: about 12 GB of free memory. The server itself needs far less, so build on another machine if
  yours is small.

## With Docker

```sh
git clone --branch v0.1.0 --depth 1 https://github.com/imans-ai/huvela.git
cd huvela
docker build -t huvela .

docker run -d --name huvela -p 3000:3000 \
  -e NUXT_DATABASE_URL='postgres://user:password@db.example.com:5432/huvela' \
  -e NUXT_BETTER_AUTH_SECRET="$(openssl rand -base64 32)" \
  -e NUXT_BETTER_AUTH_URL='https://hr.example.com' \
  -v huvela-data:/data \
  huvela
```

Keep the value of `NUXT_BETTER_AUTH_SECRET`: a new one signs everybody out. Without `NUXT_DATABASE_URL`
the embedded database is stored in the `/data` volume.

## Without Docker

```sh
pnpm install --frozen-lockfile
NODE_OPTIONS=--max-old-space-size=12288 pnpm build
```

Copy `apps/standalone/.output/` to the server and start it with the settings below in its environment (the
built server does not read `.env`):

```sh
node .output/server/index.mjs
```

## First sign-in

Migrations run by themselves at start. **Keep the site private until you register the first account: it
becomes the owner.** Registration then closes. Add people in Team › Users.

## Settings

| Variable | What it does |
| --- | --- |
| `NUXT_DATABASE_URL` | PostgreSQL connection string. Empty: embedded database |
| `NUXT_PGLITE_DIR` | Folder of the embedded database |
| `NUXT_BETTER_AUTH_SECRET` | Secret that signs sessions. Required in production |
| `NUXT_BETTER_AUTH_URL` | Public address of the site, for example `https://hr.example.com` |
| `NUXT_HOST_SIGNUP` | `first-run` (default), `closed`, or `open` |
| `NUXT_HOST_ORGANIZATION_NAME` | Name of the Organization the first account creates |
| `NUXT_ASSETS_DIR` | Folder for uploaded files |
| `NUXT_HOST_STORAGE` | `s3` to keep files in a bucket, with `NUXT_HOST_STORAGE_S3_BUCKET` and `NUXT_HOST_STORAGE_S3_REGION`. Credentials come from the AWS SDK's default chain |
| `NUXT_HOST_JOBS` | `in-process` (default), or `off` on extra instances that should not run background jobs |

[`.env.example`](../../.env.example) explains each one.

## Security checklist

- [ ] HTTPS only, and `NUXT_BETTER_AUTH_URL` set to the public address
- [ ] `NUXT_HOST_SIGNUP` is not `open`
- [ ] The database accepts connections only from the server
- [ ] The files folder or bucket is private
- [ ] Backups of the database **and** the files, kept encrypted, and a restore you have tested
- [ ] The proxy does not log request bodies: survey answers travel in them
- [ ] You have read [Known limitations](known-limitations.md)

## Upgrading

1. Read the [changelog](../../CHANGELOG.md), above all **Breaking**.
2. Back up the database and the files.
3. Build the new version and start it. Migrations run at start. There is no way back except the backup.

## A demo installation

To show Huvela with the fictional company, use a **separate** database and file folder, build with
`HUVELA_DEMO_BUILD=1 pnpm build`, and start the server with `NUXT_HUVELA_DEMO=on`. Both are required, so a
normal build can never load demo data. Sign in as the owner to load the story, which takes a few minutes,
and choose whom to act as in the Personas card on Home. More in
[ADR 0177](../adr/0177-a-demo-installation.md).
