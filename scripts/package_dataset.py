"""Package the exports and verify every archive member against its SHA-256."""

import hashlib
import json
import tempfile
import zipfile
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
files = [ROOT / "README.md", ROOT / "pyproject.toml", ROOT / "uv.lock"]
files += [
    DATA / name
    for name in [
        "README.md",
        "snu.duckdb",
        "curation.json",
        "research_curation.json",
        "research_sources.json",
        "review_baseline.json",
    ]
]
files += sorted(p for p in (DATA / "processed").iterdir() if p.is_file())
files += sorted((ROOT / "scripts").glob("*.py"))
files += sorted((ROOT / "docs").glob("*.md"))
records = [
    dict(
        path=str(p.relative_to(ROOT)),
        bytes=p.stat().st_size,
        sha256=hashlib.sha256(p.read_bytes()).hexdigest(),
    )
    for p in files
]
manifest = DATA / "export_manifest.json"
manifest.write_text(
    json.dumps(
        dict(
            files=records,
            scope="Normalized exports, evidence decisions, scripts and docs. Full raw source cache stays in the workspace.",
        ),
        ensure_ascii=False,
        indent=2,
    )
    + "\n"
)
files.append(manifest)
archive = DATA / "snu-campus-data.zip"
with zipfile.ZipFile(
    archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6
) as package:
    for path in files:
        package.write(path, str(path.relative_to(ROOT)))
checks = []
with zipfile.ZipFile(archive) as package:
    if package.testzip():
        raise ValueError("Archive CRC failed")
    checks.append("All ZIP CRCs passed")
    names = package.namelist()
    expected = {r["path"] for r in records} | {"data/export_manifest.json"}
    if len(names) != len(set(names)) or set(names) != expected:
        raise ValueError("Archive membership differs from manifest")
    checks.append("ZIP membership equals the export manifest; no duplicate paths")
    for r in records:
        body = package.read(r["path"])
        if len(body) != r["bytes"] or hashlib.sha256(body).hexdigest() != r["sha256"]:
            raise ValueError(
                "Archive member differs from SHA-256 manifest: " + r["path"]
            )
    checks.append(f"All {len(records)} member byte counts and SHA-256 hashes passed")
    if package.read("data/export_manifest.json") != manifest.read_bytes():
        raise ValueError("Embedded manifest differs")
    checks.append("Embedded and external manifests agree")
    # Open the actual packaged database and compare its catalog, not the live file.
    with tempfile.TemporaryDirectory(prefix="snu-package-") as tmp:
        path = Path(tmp) / "snu.duckdb"
        path.write_bytes(package.read("data/snu.duckdb"))
        catalog = json.loads(package.read("data/processed/catalog.json"))
        with duckdb.connect(str(path), read_only=True) as db:
            for table in catalog["tables"]:
                if (
                    db.execute(
                        'SELECT count(*) FROM "' + table["table"] + '"'
                    ).fetchone()[0]
                    != table["rows"]
                ):
                    raise ValueError(
                        "Packaged DuckDB row count differs: " + table["table"]
                    )
            if db.execute("SELECT count(*) FROM visits").fetchone()[0]:
                raise ValueError("Unexpected visits")
        checks.append(
            "Extracted packaged DuckDB opens and every table agrees with its packaged catalog; visits remain empty"
        )
checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
(DATA / "snu-campus-data.zip.sha256").write_text(checksum + "  snu-campus-data.zip\n")
result = dict(
    status="passed",
    archive=str(archive.relative_to(ROOT)),
    bytes=archive.stat().st_size,
    sha256=checksum,
    files=len(files),
    checks=checks,
    member_sha256_checks=len(records),
)
(DATA / "package_validation.json").write_text(
    json.dumps(result, ensure_ascii=False, indent=2) + "\n"
)
print(json.dumps(result, ensure_ascii=False, indent=2))
