# File Cloud — local release candidate
Not a published release. No operational storage, credentials, or deployment target. Release of owned sources requires a confirmed LICENSE; see package notices and generated demo THIRD_PARTY_LICENSES.md.
Install from clean tree: cd packages/file-cloud-demo && npm ci --ignore-scripts --no-audit --no-fund && npm run build && npm run lint.
The lock references the checked-in private preview tarball. For a build from source (including repack), install the demo first for tsc, use its tsc to build ../file-cloud/tsconfig.file-access.json, then npm pack --ignore-scripts inside ../file-cloud, refresh the demo's lock/integrity and repeat npm ci.
Static output dist hosts only synthetic memory fixtures, works under a subpath, and can be served locally using npm run preview. Do not select real files for this demo.
