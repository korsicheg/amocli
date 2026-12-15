import json
import os
import re
from collections import Counter
from datetime import date
from pathlib import Path

inventory_directory = Path(__file__).resolve().parent
repository_root = Path(os.environ.get("T01_VALIDATION_ROOT", str(inventory_directory.parents[1]))).resolve()
upstream_directory = repository_root / "specs" / "upstream"
inventory_root = repository_root / "specs" / "inventory"


def read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f"could not read JSON document {path}: {error}") from error


def expect(condition: bool, message: str):
    if not condition:
        raise RuntimeError(message)


def json_type(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    if isinstance(value, dict):
        return "object"
    return "unknown"


def json_equal(left, right):
    return json.dumps(left, sort_keys=True, ensure_ascii=False) == json.dumps(
        right, sort_keys=True, ensure_ascii=False
    )


def resolve_json_pointer(root, reference):
    expect(reference.startswith("#"), f"only local schema references are supported: {reference}")
    value = root
    pointer = reference[1:]
    if pointer:
        expect(pointer.startswith("/"), f"invalid JSON schema reference: {reference}")
        for part in pointer[1:].split("/"):
            part = part.replace("~1", "/").replace("~0", "~")
            expect(isinstance(value, dict) and part in value, f"unresolved JSON schema reference: {reference}")
            value = value[part]
    return value


def validate_schema(instance, schema, root_schema, location="$", seen=None):
    if seen is None:
        seen = set()
    if "$ref" in schema:
        reference = schema["$ref"]
        marker = (id(instance), reference, location)
        expect(marker not in seen, f"recursive JSON schema reference at {location}: {reference}")
        validate_schema(instance, resolve_json_pointer(root_schema, reference), root_schema, location, seen | {marker})
        return

    if "allOf" in schema:
        for index, subschema in enumerate(schema["allOf"]):
            validate_schema(instance, subschema, root_schema, f"{location}.allOf[{index}]", seen)
    if "anyOf" in schema:
        matches = 0
        failures = []
        for index, subschema in enumerate(schema["anyOf"]):
            try:
                validate_schema(instance, subschema, root_schema, f"{location}.anyOf[{index}]", seen)
            except RuntimeError as error:
                failures.append(str(error))
            else:
                matches += 1
        expect(matches > 0, f"{location} failed anyOf: {'; '.join(failures)}")
    if "oneOf" in schema:
        matches = 0
        for index, subschema in enumerate(schema["oneOf"]):
            try:
                validate_schema(instance, subschema, root_schema, f"{location}.oneOf[{index}]", seen)
            except RuntimeError:
                continue
            matches += 1
        expect(matches == 1, f"{location} matched {matches} oneOf branches")
    if "not" in schema:
        try:
            validate_schema(instance, schema["not"], root_schema, f"{location}.not", seen)
        except RuntimeError:
            pass
        else:
            raise RuntimeError(f"{location} must not match the schema")

    if "const" in schema:
        expect(json_equal(instance, schema["const"]), f"{location} must equal {schema['const']!r}")
    if "enum" in schema:
        expect(any(json_equal(instance, candidate) for candidate in schema["enum"]), f"{location} is not in enum")

    expected_types = schema.get("type")
    if expected_types is not None:
        if isinstance(expected_types, str):
            expected_types = [expected_types]
        actual_type = json_type(instance)
        expect(actual_type in expected_types, f"{location} must have type {expected_types}, got {actual_type}")

    if isinstance(instance, dict):
        required = schema.get("required", [])
        for field in required:
            expect(field in instance, f"{location} is missing required property {field!r}")
        properties = schema.get("properties", {})
        additional = schema.get("additionalProperties", True)
        for field, value in instance.items():
            if field in properties:
                validate_schema(value, properties[field], root_schema, f"{location}.{field}", seen)
            elif additional is False:
                raise RuntimeError(f"{location} has unexpected property {field!r}")
            elif isinstance(additional, dict):
                validate_schema(value, additional, root_schema, f"{location}.{field}", seen)
        if "minProperties" in schema:
            expect(len(instance) >= schema["minProperties"], f"{location} has too few properties")
        if "maxProperties" in schema:
            expect(len(instance) <= schema["maxProperties"], f"{location} has too many properties")

    if isinstance(instance, list):
        if "minItems" in schema:
            expect(len(instance) >= schema["minItems"], f"{location} has too few items")
        if "maxItems" in schema:
            expect(len(instance) <= schema["maxItems"], f"{location} has too many items")
        if schema.get("uniqueItems"):
            normalized = [json.dumps(item, sort_keys=True, ensure_ascii=False) for item in instance]
            expect(len(normalized) == len(set(normalized)), f"{location} must contain unique items")
        if "items" in schema:
            for index, value in enumerate(instance):
                validate_schema(value, schema["items"], root_schema, f"{location}[{index}]", seen)

    if isinstance(instance, str):
        if "minLength" in schema:
            expect(len(instance) >= schema["minLength"], f"{location} is shorter than allowed")
        if "maxLength" in schema:
            expect(len(instance) <= schema["maxLength"], f"{location} is longer than allowed")
        if "pattern" in schema:
            expect(re.search(schema["pattern"], instance) is not None, f"{location} does not match pattern")
        if schema.get("format") == "date":
            validate_date(instance, location)

    if isinstance(instance, (int, float)) and not isinstance(instance, bool):
        if "minimum" in schema:
            expect(instance >= schema["minimum"], f"{location} is below minimum")
        if "maximum" in schema:
            expect(instance <= schema["maximum"], f"{location} is above maximum")
        if "multipleOf" in schema:
            quotient = instance / schema["multipleOf"]
            expect(quotient.is_integer(), f"{location} is not a multiple of {schema['multipleOf']}")


def stable_id(product, service, method, path):
    return json.dumps([product, service, method, path], ensure_ascii=False, separators=(",", ":"))


def validate_locator(value, location):
    expect(isinstance(value, str) and value, f"{location} locator is missing")
    if value.startswith("https://"):
        return
    expect(not value.startswith(("/", "\\")), f"{location} locator must be relative")
    expect(not re.match(r"^[A-Za-z]:[\\/]", value), f"{location} locator must not contain a drive prefix")
    expect(value.startswith(("workspace/", "repository/")), f"{location} locator must name workspace or repository context")
    expect("\\" not in value, f"{location} locator must use forward slashes")
    parts = value.split("/")
    expect(all(part not in ("", ".", "..") for part in parts), f"{location} locator contains an unsafe path segment")


def validate_source_catalog(sources):
    expect(set(sources) == {"schema_version", "generated_at", "sources"}, "sources document shape is invalid")
    expect(sources["schema_version"] == 1, "sources schema_version must be 1")
    expect(isinstance(sources["generated_at"], str), "sources generated_at is missing")
    validate_date(sources["generated_at"], "sources.generated_at")
    expect(isinstance(sources["sources"], dict) and sources["sources"], "source catalog is empty")
    required = {
        "kind",
        "authority",
        "local_path",
        "source_url",
        "revision",
        "acquired_on",
        "license",
        "materialized_locally",
        "role",
        "notes",
    }
    for source_id, source in sources["sources"].items():
        expect(isinstance(source_id, str) and source_id, "source id is empty")
        expect(isinstance(source, dict) and set(source) == required, f"source shape is invalid: {source_id}")
        for field in ("kind", "authority", "license", "role", "notes"):
            expect(isinstance(source[field], str), f"source {field} is invalid: {source_id}")
        validate_locator(source["local_path"], f"source {source_id}")
        expect(source["source_url"].startswith("https://"), f"source URL must use HTTPS: {source_id}")
        expect(re.fullmatch(r"[0-9a-f]{40}", source["revision"]) is not None, f"source revision is not a full hash: {source_id}")
        validate_date(source["acquired_on"], f"source {source_id}.acquired_on")
        expect(isinstance(source["materialized_locally"], bool), f"source materialization flag is invalid: {source_id}")


def validate_date(value, location):
    expect(isinstance(value, str), f"{location} must be a date string")
    expect(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) is not None, f"{location} must be RFC3339 full-date YYYY-MM-DD")
    try:
        date.fromisoformat(value)
    except ValueError as error:
        raise RuntimeError(f"{location} is not a valid RFC3339 full-date") from error


def validate_snapshot(snapshot, sources, records):
    required = {"schema_version", "source_id", "source_path", "source_revision", "source_acquired_on", "operation_count", "operations"}
    expect(set(snapshot) == required, "snapshot document shape is invalid")
    expect(snapshot["schema_version"] == 1, "snapshot schema_version must be 1")
    source_id = snapshot["source_id"]
    expect(source_id in sources["sources"], f"snapshot source is unknown: {source_id}")
    validate_locator(snapshot["source_path"], "snapshot.source_path")
    source = sources["sources"][source_id]
    expect(snapshot["source_path"] == source["local_path"], "snapshot locator disagrees with source catalog")
    expect(snapshot["source_revision"] == source["revision"], "snapshot revision disagrees with source catalog")
    validate_date(snapshot["source_acquired_on"], "snapshot.source_acquired_on")
    expect(snapshot["source_acquired_on"] == source["acquired_on"], "snapshot source acquisition date disagrees with source catalog")
    expect(isinstance(snapshot["operation_count"], int) and not isinstance(snapshot["operation_count"], bool), "snapshot operation_count is invalid")
    expect(isinstance(snapshot["operations"], list), "snapshot operations must be an array")
    expect(snapshot["operation_count"] == len(snapshot["operations"]), "snapshot operation count does not match rows")
    row_keys = []
    for index, row in enumerate(snapshot["operations"]):
        location = f"snapshot.operations[{index}]"
        expect(isinstance(row, dict) and set(row) == {"path", "method", "source_operation_id", "title"}, f"{location} shape is invalid")
        expect(isinstance(row["path"], str) and row["path"].startswith("/"), f"{location}.path is invalid")
        expect(row["method"] in {"GET", "POST", "PATCH", "PUT", "DELETE"}, f"{location}.method is invalid")
        expect(isinstance(row["source_operation_id"], str) and row["source_operation_id"], f"{location}.source_operation_id is invalid")
        expect(row["title"] is None or isinstance(row["title"], str), f"{location}.title is invalid")
        row_key = (row["path"], row["method"], row["source_operation_id"], row["title"])
        expect(row_key not in row_keys, f"duplicate snapshot row: {row_key}")
        row_keys.append(row_key)
    row_set = set(row_keys)
    exact_records = []
    source_records = []
    for key, record in records.items():
        if record["record_kind"] != "operation":
            continue
        row_key = (record["path"], record["method"], record["source_operation_id"], record["title"])
        if source_id in record["source"]["source_ids"]:
            source_records.append((key, row_key))
        if row_key in row_set:
            expect(source_id in record["source"]["source_ids"], f"snapshot row lacks source provenance: {key}")
            exact_records.append(row_key)
    expect(len(source_records) == snapshot["operation_count"], "snapshot source record count does not match rows")
    expect(len(exact_records) == snapshot["operation_count"], "snapshot rows do not map one-to-one to inventory operations")
    expect({row_key for _, row_key in source_records} == row_set, "snapshot row contents do not match inventory operations")
    expect(set(exact_records) == row_set, "snapshot row contents do not match inventory operations")
    return row_set


def validate_reconciliation(reconciliation, sources, records, inventory):
    required = {"schema_version", "inventory_id", "generated_at", "target_product", "research_source_revision", "official_kommo_openapi", "family_reconciliation", "conflicts"}
    expect(set(reconciliation) == required, "reconciliation document shape is invalid")
    expect(reconciliation["schema_version"] == 1, "reconciliation schema_version must be 1")
    expect(reconciliation["inventory_id"] == inventory["inventory_id"], "reconciliation inventory id is inconsistent")
    validate_date(reconciliation["generated_at"], "reconciliation.generated_at")
    expect(reconciliation["target_product"] == inventory["product"], "reconciliation target product is inconsistent")
    official = reconciliation["official_kommo_openapi"]
    official_required = {"materialized_locally", "catalog_url", "research_source", "reported_documents", "reported_total", "limitation"}
    expect(set(official) == official_required, "official Kommo reconciliation shape is invalid")
    expect(official["materialized_locally"] is False, "official Kommo snapshot must not be claimed as local")
    expect(official["catalog_url"].startswith("https://"), "official Kommo catalog URL must use HTTPS")
    research_source = official["research_source"]
    expect(research_source in sources["sources"], "official Kommo research source is unknown")
    expect(reconciliation["research_source_revision"] == sources["sources"][research_source]["revision"], "reconciliation research revision is not pinned")
    expect(isinstance(official["limitation"], str) and official["limitation"], "official Kommo limitation is missing")
    documents = official["reported_documents"]
    expect(isinstance(documents, list) and documents, "reported Kommo documents are missing")
    document_ids = set()
    declared_paths = 0
    operations = 0
    for index, document in enumerate(documents):
        location = f"reconciliation.official_kommo_openapi.reported_documents[{index}]"
        expect(isinstance(document, dict), f"{location} is invalid")
        expect(set(document) <= {"id", "url", "paths", "paths_declared", "paths_active", "operations"}, f"{location} has unexpected fields")
        expect(document.get("id") not in document_ids, f"duplicate reported document: {document.get('id')}")
        document_ids.add(document.get("id"))
        expect(isinstance(document.get("id"), str) and document["id"], f"{location}.id is invalid")
        expect(isinstance(document.get("url"), str) and document["url"].startswith("https://"), f"{location}.url is invalid")
        expect(isinstance(document.get("operations"), int) and document["operations"] >= 0, f"{location}.operations is invalid")
        if "paths" in document:
            expect(set(document) == {"id", "url", "paths", "operations"}, f"{location} shape is invalid")
            expect(isinstance(document["paths"], int) and document["paths"] >= 0, f"{location}.paths is invalid")
            declared_paths += document["paths"]
        else:
            expect(set(document) == {"id", "url", "paths_declared", "paths_active", "operations"}, f"{location} shape is invalid")
            expect(isinstance(document["paths_declared"], int) and document["paths_declared"] >= 0, f"{location}.paths_declared is invalid")
            expect(isinstance(document["paths_active"], int) and 0 <= document["paths_active"] <= document["paths_declared"], f"{location}.paths_active is invalid")
            declared_paths += document["paths_declared"]
        operations += document["operations"]
    expect(official["reported_total"] == {"paths_declared": declared_paths, "operations": operations}, "reported Kommo aggregate counts are inconsistent")

    family_rows = reconciliation["family_reconciliation"]
    expect(isinstance(family_rows, list), "family reconciliation must be an array")
    expected_families = set(inventory["family_operation_counts"])
    family_by_name = {}
    evidence_keys = []
    for index, row in enumerate(family_rows):
        location = f"reconciliation.family_reconciliation[{index}]"
        expected_fields = {"family", "service", "kommo_openapi_status", "local_amocrm_evidence", "local_amocrm_evidence_kind", "comparison", "disposition", "availability", "unresolved"}
        expect(isinstance(row, dict) and set(row) == expected_fields, f"{location} shape is invalid")
        family = row["family"]
        expect(family in expected_families, f"unknown reconciled family: {family}")
        expect(family not in family_by_name, f"duplicate reconciled family: {family}")
        family_by_name[family] = row
        expect(isinstance(row["service"], str) and row["service"], f"{location}.service is invalid")
        expect(isinstance(row["kommo_openapi_status"], str) and row["kommo_openapi_status"], f"{location}.kommo_openapi_status is invalid")
        expect(isinstance(row["local_amocrm_evidence"], list), f"{location}.local_amocrm_evidence is invalid")
        expect(len(row["local_amocrm_evidence"]) == len(set(row["local_amocrm_evidence"])), f"{location}.local_amocrm_evidence has duplicates")
        for evidence_key in row["local_amocrm_evidence"]:
            expect(evidence_key in records, f"unknown reconciliation evidence key: {evidence_key}")
            expect(records[evidence_key]["record_kind"] == "operation", f"reconciliation points to a non-operation record: {evidence_key}")
            expect(records[evidence_key]["family"] == family and records[evidence_key]["service"] == row["service"], f"reconciliation evidence family mismatch: {evidence_key}")
            evidence_keys.append(evidence_key)
        expect(isinstance(row["local_amocrm_evidence_kind"], str) and row["local_amocrm_evidence_kind"], f"{location}.local_amocrm_evidence_kind is invalid")
        expect(isinstance(row["comparison"], str) and row["comparison"], f"{location}.comparison is invalid")
        expect(row["disposition"] in {"included", "deferred", "excluded-with-reason"}, f"{location}.disposition is invalid")
        expect(row["availability"] in {"documented", "feature-gated", "unknown"}, f"{location}.availability is invalid")
        expect(isinstance(row["unresolved"], bool), f"{location}.unresolved is invalid")
    expect(set(family_by_name) == expected_families, "family reconciliation does not include every family, including zero-count families")
    operation_keys = {key for key, record in records.items() if record["record_kind"] == "operation"}
    expect(set(evidence_keys) == operation_keys and len(evidence_keys) == len(operation_keys), "reconciliation evidence does not cover operations exactly once")
    for family, row in family_by_name.items():
        summary = next(record for record in records.values() if record["record_kind"] == "family-summary" and record["family"] == family)
        expect(summary["service"] == row["service"], f"family summary service mismatch: {family}")
        expect(summary["scope"] == row["disposition"], f"family summary disposition mismatch: {family}")
        expect(summary["availability"] == row["availability"], f"family summary availability mismatch: {family}")
        expect(summary["reconciliation"]["kommo_openapi"] == row["kommo_openapi_status"], f"family summary Kommo status mismatch: {family}")
    for record in records.values():
        row = family_by_name[record["family"]]
        expect(record["reconciliation"]["kommo_openapi"] == row["kommo_openapi_status"], f"record Kommo status mismatch: {record['id']}")
        for field in ("kommo_openapi_evidence", "russian_reference"):
            expect(isinstance(record["reconciliation"][field], str) and record["reconciliation"][field], f"record reconciliation reference missing: {record['id']}.{field}")

    conflicts = reconciliation["conflicts"]
    expect(isinstance(conflicts, list), "reconciliation conflicts must be an array")
    conflict_ids = set()
    for index, conflict in enumerate(conflicts):
        location = f"reconciliation.conflicts[{index}]"
        expect(isinstance(conflict, dict) and set(conflict) == {"id", "status", "statement"}, f"{location} shape is invalid")
        expect(isinstance(conflict["id"], str) and conflict["id"] not in conflict_ids, f"duplicate or invalid conflict id: {conflict.get('id')}")
        conflict_ids.add(conflict["id"])
        expect(conflict["status"] in {"open", "resolved"}, f"{location}.status is invalid")
        expect(isinstance(conflict["statement"], str) and conflict["statement"], f"{location}.statement is invalid")
    for conflict_id in {"official-snapshot-not-local", "runtime-verification"}:
        expect(conflict_id in conflict_ids, f"missing required conflict: {conflict_id}")


def validate_date_model(inventory, sources, snapshot, reconciliation, records):
    expected = {
        "id",
        "date_format",
        "inventory_acquired_on",
        "source_acquired_on",
        "operation_acquired_on",
        "snapshot_acquired_on",
        "reconciliation_acquired_on",
        "authoritative_relation",
    }
    model = inventory["date_model"]
    expect(set(model) == expected, "date model shape is invalid")
    expect(model["id"] == "inventory-generated-source-acquisition-v1", "date model id is invalid")
    expect(model["date_format"] == "RFC3339 full-date YYYY-MM-DD", "date model format is invalid")
    expect(model["inventory_acquired_on"] == "operations.json.generated_at", "date model inventory field is invalid")
    expect(model["source_acquired_on"] == "upstream/sources.json.sources[*].acquired_on", "date model source field is invalid")
    expect(model["operation_acquired_on"] == "operations.json.records[*].provenance.acquired_on", "date model operation field is invalid")
    expect(model["snapshot_acquired_on"] == "upstream/hexlet-operation-snapshot.json.source_acquired_on", "date model snapshot field is invalid")
    expect(model["reconciliation_acquired_on"] == "upstream/reconciliation.json.generated_at", "date model reconciliation field is invalid")
    expect(isinstance(model["authoritative_relation"], str) and model["authoritative_relation"], "date model relation is missing")
    validate_date(inventory["generated_at"], "inventory.generated_at")
    validate_date(sources["generated_at"], "sources.generated_at")
    validate_date(reconciliation["generated_at"], "reconciliation.generated_at")
    expect(sources["generated_at"] == inventory["generated_at"], "source catalog generation date disagrees with inventory date")
    expect(reconciliation["generated_at"] == inventory["generated_at"], "reconciliation generation date disagrees with inventory date")
    expect(snapshot["source_acquired_on"] <= inventory["generated_at"], "snapshot acquisition date is after inventory date")
    for source_id, source in sources["sources"].items():
        source_date = date.fromisoformat(source["acquired_on"])
        inventory_date = date.fromisoformat(inventory["generated_at"])
        expect(source_date <= inventory_date, f"source acquisition date is after inventory date: {source_id}")
    for record in records.values():
        operation_date = record["provenance"]["acquired_on"]
        expect(operation_date == inventory["generated_at"], f"operation acquisition date disagrees with inventory date: {record['id']}")
        for source_id in record["source"]["source_ids"]:
            expect(sources["sources"][source_id]["acquired_on"] <= operation_date, f"source acquisition date is after operation date: {record['id']}")


inventory = read_json(inventory_root / "operations.json")
schema = read_json(inventory_root / "schema.json")
sources = read_json(upstream_directory / "sources.json")
reconciliation = read_json(upstream_directory / "reconciliation.json")
snapshot = read_json(upstream_directory / "hexlet-operation-snapshot.json")
validate_schema(inventory, schema, schema)
validate_source_catalog(sources)
records = inventory["records"]
source_catalog = sources["sources"]
snapshot_rows = validate_snapshot(snapshot, sources, records)
validate_date_model(inventory, sources, snapshot, reconciliation, records)

expect(inventory["key_encoding"] == "Canonical compact JSON array encoding of [product, service, method, path]", "inventory key encoding is invalid")
expect("@family/" in inventory["placeholder_policy"], "family placeholder policy is missing")
expect(inventory["counts"]["records"] == len(records), "inventory record count does not match records")
expect(inventory["counts"]["operation_records"] == sum(record["record_kind"] == "operation" for record in records.values()), "operation record count is inconsistent")
expect(inventory["counts"]["family_summary_records"] == sum(record["record_kind"] == "family-summary" for record in records.values()), "family summary count is inconsistent")
exact_snapshot_records = [
    record
    for record in records.values()
    if record["record_kind"] == "operation"
    and (record["path"], record["method"], record["source_operation_id"], record["title"]) in snapshot_rows
]
expect(len(exact_snapshot_records) == snapshot["operation_count"], "Hexlet inventory record count is inconsistent")
expect(all(snapshot["source_id"] in record["source"]["source_ids"] for record in exact_snapshot_records), "snapshot records lack source provenance")
expect(inventory["counts"]["exact_hexlet_operations"] == len(exact_snapshot_records), "Hexlet operation count is inconsistent")
expect(inventory["counts"]["supplemental_records"] == inventory["counts"]["operation_records"] - len(exact_snapshot_records), "supplemental record count is inconsistent")
expect(inventory["counts"]["all_unverified"] == all(record["verification"] == "untested" for record in records.values()), "inventory all_unverified flag is inconsistent")

expected_status_vocabulary = {
    "scope": ["included", "deferred", "excluded-with-reason"],
    "implementation": ["missing", "descriptor", "custom-workflow", "implemented"],
    "verification": ["untested", "schema-tested", "wire-tested", "live-verified"],
    "availability": ["documented", "feature-gated", "unknown"],
}
expect(inventory["status_vocabulary"] == expected_status_vocabulary, "inventory status vocabulary is invalid")
allowed_methods = {"GET", "POST", "PATCH", "PUT", "DELETE", "ANY"}
allowed_scopes = set(expected_status_vocabulary["scope"])
allowed_implementations = set(expected_status_vocabulary["implementation"])
allowed_verifications = set(expected_status_vocabulary["verification"])
allowed_availability = set(expected_status_vocabulary["availability"])
allowed_risk_effects = {"read", "create-or-action", "update", "link-or-replace", "delete-or-unlink", "unknown"}
allowed_risk_levels = {"low", "medium", "high"}
allowed_confirmations = {"never", "conditional", "required", "always"}
stable_ids = set()

for key, record in records.items():
    identity = [record["product"], record["service"], record["method"], record["path"]]
    expected_id = stable_id(*identity)
    expect(key == expected_id, f"record key is not the canonical identity: {key}")
    expect(record["id"] == expected_id, f"stable id is not constructed from product/service/method/path: {key}")
    expect(record["id"] not in stable_ids, f"duplicate stable operation id: {record['id']}")
    stable_ids.add(record["id"])
    expect(record["method"] in allowed_methods, f"unsupported method: {record['id']}")
    expect(record["scope"] in allowed_scopes, f"unsupported scope: {record['id']}")
    expect(record["implementation"] in allowed_implementations, f"unsupported implementation: {record['id']}")
    expect(record["verification"] in allowed_verifications, f"unsupported verification: {record['id']}")
    expect(record["availability"] in allowed_availability, f"unsupported availability: {record['id']}")
    source = record["source"]
    source_ids = source["source_ids"]
    expect(len(source_ids) == len(set(source_ids)) and source_ids, f"source provenance missing: {record['id']}")
    expect(set(source["source_roles"]) == set(source_ids), f"source roles do not match source ids: {record['id']}")
    source_revisions = record["provenance"]["source_revisions"]
    expect(set(source_revisions) == set(source_ids), f"source revisions do not exactly match source ids: {record['id']}")
    for source_id in source_ids:
        expect(source_id in source_catalog, f"unknown source {source_id} in {record['id']}")
        expect(isinstance(source["source_roles"][source_id], str) and source["source_roles"][source_id], f"source role missing for {source_id} in {record['id']}")
        expect(source_id in record["provenance"]["source_revisions"], f"source revision missing for {source_id} in {record['id']}")
        expect(record["provenance"]["source_revisions"][source_id] == source_catalog[source_id]["revision"], f"source revision is not pinned for {record['id']}")
    expect(source["official_kommo_snapshot_materialized"] is False, f"official snapshot claimed locally: {record['id']}")
    row_key = (record["path"], record["method"], record["source_operation_id"], record["title"])
    exact_membership = record["record_kind"] == "operation" and row_key in snapshot_rows
    expect(source["exact_local_extract"] is exact_membership, f"exact_local_extract disagrees with snapshot membership: {record['id']}")
    expect((snapshot["source_id"] in source_ids) is exact_membership, f"snapshot source membership disagrees with exact_local_extract: {record['id']}")
    validate_date(record["provenance"]["acquired_on"], f"record {record['id']}.provenance.acquired_on")
    expect(isinstance(record["auth"]["mechanism"], str) and record["auth"]["mechanism"], f"auth mechanism missing: {record['id']}")
    expect(isinstance(record["auth"]["service_origin"], str) and record["auth"]["service_origin"], f"service origin missing: {record['id']}")
    risk = record["risk"]
    expect(risk["effect"] in allowed_risk_effects, f"risk effect missing: {record['id']}")
    expect(risk["level"] in allowed_risk_levels, f"risk level missing: {record['id']}")
    expect(risk["confirmation"] in allowed_confirmations, f"risk confirmation missing: {record['id']}")
    expect(isinstance(risk["reversible"], bool), f"risk reversibility missing: {record['id']}")
    expect(isinstance(risk["blast_radius"], str) and risk["blast_radius"], f"risk blast radius missing: {record['id']}")
    expect(isinstance(risk["external_effect"], str) and risk["external_effect"], f"risk external effect missing: {record['id']}")
    if record["record_kind"] == "family-summary":
        expect(record["method"] == "ANY", f"family summary method must be ANY: {record['id']}")
        expect(record["path"] == f"@family/{record['family']}", f"family summary path is invalid: {record['id']}")
        expect(record["operation_kind"] == "family-summary", f"family summary operation kind is invalid: {record['id']}")
        expect("amocrm-openapi-research" in source_ids, f"family summary lacks Kommo provenance: {record['id']}")
    else:
        expect(record["method"] != "ANY" or record["operation_kind"] == "unresolved-operation", f"operation uses ANY: {record['id']}")
        expect(record["path"].startswith("/"), f"operation path must be absolute: {record['id']}")
        expect(record["source_operation_id"] or record["operation_kind"] == "unresolved-operation", f"operation source id missing: {record['id']}")

family_operation_counts = Counter(record["family"] for record in records.values() if record["record_kind"] == "operation")
summary_families = {record["family"] for record in records.values() if record["record_kind"] == "family-summary"}
expect(set(inventory["family_operation_counts"]) == summary_families, "family operation counts omit or add a family")
expect(sum(inventory["family_operation_counts"].values()) == inventory["counts"]["operation_records"], "family operation counts do not aggregate to operation records")
for family, count in inventory["family_operation_counts"].items():
    expect(count == family_operation_counts[family], f"family operation count is inconsistent: {family}")

validate_reconciliation(reconciliation, sources, records, inventory)
expect(len(snapshot_rows) == inventory["counts"]["exact_hexlet_operations"], "snapshot unique row count is inconsistent")

print(
    f"validated {inventory['counts']['operation_records']} operation records, "
    f"{inventory['counts']['family_summary_records']} family summaries, "
    f"{snapshot['operation_count']} local schema operations"
)
