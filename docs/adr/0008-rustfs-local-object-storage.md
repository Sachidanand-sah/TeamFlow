# ADR 0008: RustFS replaces MinIO for local object storage

- Status: Accepted
- Date: 2026-12-19
- Supersedes: the MinIO choice for local development in ADR 0005

## Context

Local development ran MinIO from `minio/minio:latest` in docker-compose. That image
can no longer be pulled: Docker Hub reports the repository as missing, and
`quay.io/minio/minio` requires authentication. A fresh machine could not start the
stack, so attachments could not be developed or tested locally.

The app only talks to storage through the S3 API (`StorageService`), so any
S3-compatible server works if it supports what ADR 0005 relies on:

- path-style addressing (`host/bucket/key`);
- presigned PUT with signed `Content-Type`, `Content-Length` and `Content-Disposition`;
- presigned GET that returns the stored `Content-Disposition`;
- CORS restricted to the web origin, because browsers upload and download directly.

## Decision

Use **RustFS** (`rustfs/rustfs`, Apache-2.0), pinned to `1.1.0`, as the compose
service `storage`.

- Its root credentials come from `S3_ACCESS_KEY` / `S3_SECRET_KEY`, the same keys the
  API signs with, so `.env` has one source of truth (the `MINIO_ROOT_*` variables are gone).
- `RUSTFS_CORS_ALLOWED_ORIGINS` is set from `CORS_ORIGIN`. Verified: a preflight from
  `http://localhost:4200` is allowed; one from another origin gets no
  `Access-Control-Allow-Origin` header, so browsers block it.
- Same ports as before (API `9000`, console `9001`), so `S3_ENDPOINT` is unchanged.
- The image is pinned rather than `latest`, so a silent upstream change cannot break
  the stack again.

Verified end to end through the web proxy: create attachment, browser-style PUT with
an `Origin` header, complete, download, contents and `Content-Disposition` match.

## Alternatives considered

- **SeaweedFS**: mature, but S3 credentials and CORS need a separate JSON config file.
- **Garage**: needs a cluster layout and key creation step before first use.
- **Community MinIO rebuilds** (e.g. `pgsty/minio`): drop-in, but a third-party
  rebuild of a project that stopped publishing images is a supply-chain risk.

## Consequences

- Production is unaffected (it uses Supabase Storage, ADR 0007).
- Existing local MinIO data is not migrated. On machines that ran MinIO before, the
  old volume can be removed with `docker volume rm teamflow_minio-data`; dev
  attachments are disposable.
- RustFS is younger than MinIO. If it misbehaves, the S3-only `StorageService`
  boundary means swapping the compose service is the whole change.
