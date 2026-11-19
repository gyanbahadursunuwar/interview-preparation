# Interview Preparation Kit

Static HTML guides for algorithms, system design, object-oriented design, and C#/.NET. Open `index.html` to study offline. Completion marks stay in your browser.

## Checks

Run with Node.js 24. After changing inline JavaScript, run `node scripts/site.mjs --update-csp` and commit the refreshed page hashes.

```sh
node scripts/site.mjs
node --test tests/security.test.mjs
```

## Deployment

Push `main` to `https://github.com/gyanbahadursunuwar/interview-preparation.git`. GitHub-hosted CI checks pull requests and pushes. With the repository Actions variable `DEPLOY_ENABLED=true`, successful checks on `main` trigger a versioned release under `/var/www/interview`. The workflow also supports manual runs from `main`.

Use a Linux runner on the web server with `curl` and `flock` installed. Run it under a dedicated account that owns `/var/www/interview` and has no sudo access. Give Nginx read access and keep the runner workspace outside the web root. Deployment uses local file permissions and requires no SSH secrets.

Register a repository runner at `https://github.com/gyanbahadursunuwar/interview-preparation/settings/actions/runners` and add the `interview-deploy` label. The workflow matches `self-hosted`, `Linux`, and `interview-deploy`. Create the `production` environment and restrict it to `main`.

This public repository shares its runner with production. Set Actions fork-workflow approval to require approval for all outside collaborators, inspect the complete workflow changes before approving any run, and protect `main`. Labels, environment rules, and the job's branch condition do not isolate the machine from a malicious pull request that changes the workflow to target the runner directly. GitHub recommends private repositories for self-hosted runners. Strong isolation requires a separate private deployment repository or a restricted organization runner group. See [GitHub runner security](https://docs.github.com/en/actions/reference/security/secure-use).

Before enabling deployment, preserve the existing live pages as the baseline. From a checkout outside the web root, run this as the deployment account. The eight current pages must still be directly under /var/www/interview.

```sh
bash scripts/release.sh seed baseline
```

In the existing HTTPS Nginx location for /interview/, change the alias to /var/www/interview/current/. Allow Nginx to follow the current symlink if your configuration restricts symlinks. Preserve existing security headers and run sudo nginx -t before reloading.

```nginx
alias /var/www/interview/current/;
index index.html;
autoindex off;
limit_except GET { deny all; }
add_header X-Content-Type-Options nosniff always;
add_header X-Frame-Options DENY always;
add_header Cache-Control no-cache always;
open_file_cache off;
```

The workflow stores each complete release under releases/<commit-sha>. A copy or comparison failure leaves the active release untouched. After switching current atomically, it checks the public HTTPS response and compares the bytes of all eight pages. If verification fails, it restores the previous pointer and fails the job. A host crash or forced kill can interrupt automatic rollback. Releases are retained until you remove them.

To restore a release, run these commands on the server as the deployment account from a checkout containing the release script. The workflow log also prints the active and previous versions on success.

```sh
readlink /var/www/interview/current
ls -1 /var/www/interview/releases
# Select a saved version interactively, then pass it to the script:
read -r -p 'Version from the list above: ' version
bash scripts/release.sh rollback "$version"
# Or restore the version captured during setup:
bash scripts/release.sh rollback baseline
```

Check the site after a manual rollback. Nginx does not need a reload for a version switch.
