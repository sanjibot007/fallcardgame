# Automatic asset Worker updates

These files belong in the asset repository's `worker` folder, alongside the
repository's `windows` and `webgl` folders. Commit the template, generator,
Wrangler configuration and this guide. Generated worker.mjs is ignored.

## One-time Cloudflare setup

1. Push the `worker` folder and any pending bundle/catalog changes to GitHub.
2. Open the EXISTING asset Worker `v8k2r6m4` in Workers & Pages.
3. Go to Settings > Builds > Connect and authorize the asset repository.
4. Configure:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `worker` |
| Build command | `node generate.mjs` |
| Deploy command | `npx wrangler@4 deploy --keep-vars` |

Keep build watch paths at their default (all files), so changes to `windows/`
and `webgl/` trigger builds even though they are outside the Worker directory.
Disable non-production branch preview builds if you do not need them.

5. Retain the existing runtime variables GITHUB_OWNER, GITHUB_REPO, GITHUB_REF
   and the runtime secret GITHUB_TOKEN. keep_vars preserves dashboard variables;
   deployment preserves existing secrets. No GitHub PAT is needed in build code
   or build variables. Cloudflare's Git integration authorizes the checkout.
6. Keep the Workers Free plan. Do not create R2 or enable paid services.
7. Trigger the first build and check its deployment status. Verify HD and SD
   downloads before publishing a game that references new bundles.

## Future updates

Export assets normally, then commit/push the updated bundles and catalogs to main.
Cloudflare checks out that commit, validates every HD/SD/model reference, generates
an exact allowlist from all platform bundle files and deploys the existing Worker.
No manual source pasting is needed. Missing bundles, Git LFS pointer files or
invalid paths fail the build; the previously deployed Worker remains active.

Only Worker source is uploaded by Wrangler. The bundle folders are not Cloudflare
static assets; the Worker continues streaming them from the existing upstream.
The endpoint, game settings, credentials and telemetry Worker stay unchanged.
Do not delete older versioned bundles needed by previously released games.

Local generator check: `node worker/generate.mjs` from the repository root.

Workers Builds currently includes 3,000 build minutes/month on Free, with one
concurrent build and a 20-minute build timeout. This is not unlimited; check the
Cloudflare build status before shipping. No paid fallback is configured here.

References:
- https://developers.cloudflare.com/workers/ci-cd/builds/
- https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/
- https://developers.cloudflare.com/workers/wrangler/configuration/
