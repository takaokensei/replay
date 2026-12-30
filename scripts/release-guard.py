"""Fail closed on missing approvals, candidate checks, telemetry or rollback targets."""
import argparse
from datetime import datetime, timezone
import json
import os
import re
import signal
import subprocess
import sys
import time
from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.parse import urlsplit


def require(ok):
    if not ok:
        raise RuntimeError("release condition not met")


def output(*command):
    return subprocess.check_output(command, stderr=subprocess.DEVNULL, text=True, timeout=120)


def github(endpoint):
    repo = os.environ["GITHUB_REPOSITORY"]
    return json.loads(output("gh", "api", f"repos/{repo}/actions/{endpoint}"))


def gate(environment):
    sha = os.environ["GITHUB_SHA"]
    require(re.fullmatch("[0-9a-f]{40}", sha))
    runs = github(f"workflows/candidate.yml/runs?event=workflow_dispatch&branch=main&head_sha={sha}")
    latest = runs["workflow_runs"][0]
    require(latest["head_sha"] == sha and latest["conclusion"] == "success"
            and latest["event"] == "workflow_dispatch" and latest["head_branch"] == "main")
    if environment:
        reviews = github(f"runs/{os.environ['GITHUB_RUN_ID']}/approvals")
        require(any(review["state"] == "approved"
                    and review["user"]["login"] != os.environ["GITHUB_ACTOR"]
                    and any(env["name"] == environment for env in review["environments"])
                    for review in reviews))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def probe(origin, token=None):
    parts = urlsplit(origin)
    require(parts.scheme == "https" and parts.hostname and not parts.username
            and not parts.query and not parts.fragment and parts.path in ("", "/"))
    headers = {"Authorization": "Bearer " + token} if token else {}
    for path in ("/api/health", "/api/media/ready"):
        request = Request(origin.rstrip("/") + path, headers=headers)
        with build_opener(NoRedirect).open(request, timeout=10) as response:
            require(response.status == 200)
            if path.endswith("/ready"):
                require(json.load(response)["ready"] is True)


def traffic(service, region, candidate, stable, percent):
    split = f"{stable}=100" if not percent else f"{candidate}={percent}"
    if 0 < percent < 100:
        split += f",{stable}={100-percent}"
    output("gcloud", "run", "services", "update-traffic", service, "--region", region,
           "--to-revisions", split, "--quiet")


def observe(origin, region, service, revision):
    start = datetime.now(timezone.utc).isoformat()
    for _ in range(6):
        probe(origin)
        time.sleep(15)
    # Only request status codes leave Cloud Logging. Silence is not a green signal.
    query = (f'resource.type="cloud_run_revision" AND resource.labels.location="{region}" '
             f'AND resource.labels.service_name="{service}" '
             f'AND resource.labels.revision_name="{revision}" '
             f'AND timestamp>="{start}" AND httpRequest.status>=100')
    codes = output("gcloud", "logging", "read", query, "--limit=1000",
                   "--format=value(httpRequest.status)").split()
    require(len(codes) >= 5 and all(100 <= int(code) < 500 for code in codes))


def rollout():
    service, region, revision = (os.environ[k] for k in ("SERVICE", "REGION", "REVISION"))
    require(all(re.fullmatch("[a-z][a-z0-9-]{0,62}", s) for s in (service, region, revision)))
    require(os.environ["DATA_COMPATIBLE"] == "true")
    desc = json.loads(output("gcloud", "run", "services", "describe", service,
                             "--region", region, "--format=json"))
    routes = desc["status"]["traffic"]
    stable, = [r["revisionName"] for r in routes if r.get("percent") == 100]
    require(stable != revision)
    canary, = [r for r in routes if r.get("revisionName") == revision and r.get("tag") == "candidate"]
    metadata = json.loads(output("gcloud", "run", "revisions", "describe", revision,
                                 "--region", region, "--format=json"))["metadata"]
    require(metadata["labels"]["replay-sha"] == os.environ["GITHUB_SHA"])
    require(metadata["labels"]["serving.knative.dev/service"] == service)
    probe(desc["status"]["url"])
    probe(canary["url"])
    print("Verified rollback target", stable, flush=True)
    try:
        for percent in (5, 25, 50, 100):
            traffic(service, region, revision, stable, percent)
            observe(canary["url"], region, service, revision)
            print("Verified traffic percentage", percent, flush=True)
    except BaseException:
        print("Attempting rollback", file=sys.stderr)
        traffic(service, region, revision, stable, 0)
        probe(desc["status"]["url"])
        print("Restored previous revision", file=sys.stderr)
        raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["staging", "production", "desktop", "approval"])
    mode = parser.parse_args().mode
    gate({"staging": None, "approval": "production"}.get(mode, mode))
    if mode == "staging":
        require(os.environ["STAGING_TOKEN"])
        probe(os.environ["STAGING_URL"], os.environ["STAGING_TOKEN"])
    if mode == "production":
        rollout()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    try:
        main()
    except Exception:
        raise SystemExit("Release blocked. Verify approvals, health and traffic.") from None
