import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

repository_root = Path(__file__).resolve().parents[2]
validator_path = repository_root / "specs" / "inventory" / "validate.py"


def load_json(root, relative_path):
    path = root / relative_path
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(root, relative_path, value):
    path = root / relative_path
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def first_operation(inventory):
    return next(record for record in inventory["records"].values() if record["record_kind"] == "operation")


def run_case(name, mutate, expected):
    with tempfile.TemporaryDirectory(prefix="amocrm-t01-negative-") as directory:
        temp_root = Path(directory)
        shutil.copytree(repository_root / "specs", temp_root / "specs")
        mutate(temp_root)
        environment = os.environ.copy()
        environment["T01_VALIDATION_ROOT"] = str(temp_root)
        result = subprocess.run(
            [sys.executable, str(validator_path)],
            capture_output=True,
            encoding="utf-8",
            env=environment,
            check=False,
        )
        output = result.stdout + result.stderr
        if result.returncode == 0:
            raise RuntimeError(f"negative mutation unexpectedly passed: {name}")
        if expected not in output:
            raise RuntimeError(f"negative mutation had unexpected failure for {name}: {output}")


def mutate_source_date(root):
    sources = load_json(root, "specs/upstream/sources.json")
    sources["sources"]["hexlet-amocrm-openapi"]["acquired_on"] = "20260911"
    save_json(root, "specs/upstream/sources.json", sources)


def mutate_snapshot_date(root):
    snapshot = load_json(root, "specs/upstream/hexlet-operation-snapshot.json")
    snapshot["source_acquired_on"] = "20260911"
    save_json(root, "specs/upstream/hexlet-operation-snapshot.json", snapshot)


def mutate_operation_date_format(root):
    inventory = load_json(root, "specs/inventory/operations.json")
    first_operation(inventory)["provenance"]["acquired_on"] = "20260911"
    save_json(root, "specs/inventory/operations.json", inventory)


def mutate_inventory_date_format(root):
    inventory = load_json(root, "specs/inventory/operations.json")
    inventory["generated_at"] = "20260911"
    save_json(root, "specs/inventory/operations.json", inventory)


def mutate_extra_revision(root):
    inventory = load_json(root, "specs/inventory/operations.json")
    first_operation(inventory)["provenance"]["source_revisions"]["unbound-source"] = "0" * 40
    save_json(root, "specs/inventory/operations.json", inventory)


def mutate_exact_flag(root):
    inventory = load_json(root, "specs/inventory/operations.json")
    operation = first_operation(inventory)
    operation["source"]["exact_local_extract"] = not operation["source"]["exact_local_extract"]
    save_json(root, "specs/inventory/operations.json", inventory)


def mutate_operation_date_relation(root):
    inventory = load_json(root, "specs/inventory/operations.json")
    first_operation(inventory)["provenance"]["acquired_on"] = "2026-09-10"
    save_json(root, "specs/inventory/operations.json", inventory)


def mutate_source_date_relation(root):
    sources = load_json(root, "specs/upstream/sources.json")
    sources["sources"]["amocrm-official-php-sdk"]["acquired_on"] = "2026-09-16"
    save_json(root, "specs/upstream/sources.json", sources)


cases = [
    ("source-acquired-on-format", mutate_source_date, "RFC3339 full-date"),
    ("snapshot-source-acquired-on-format", mutate_snapshot_date, "RFC3339 full-date"),
    ("operation-acquired-on-format", mutate_operation_date_format, "does not match pattern"),
    ("inventory-generated-at-format", mutate_inventory_date_format, "does not match pattern"),
    ("operation-source-revisions-extras", mutate_extra_revision, "do not exactly match source ids"),
    ("exact-local-extract-membership", mutate_exact_flag, "exact_local_extract disagrees with snapshot membership"),
    ("operation-acquisition-relation", mutate_operation_date_relation, "operation acquisition date disagrees with inventory date"),
    ("source-acquisition-relation", mutate_source_date_relation, "source acquisition date is after inventory date"),
]

for case in cases:
    run_case(*case)

print(f"passed {len(cases)} negative mutation cases")
