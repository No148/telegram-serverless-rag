"""Compare section evidence without reading or mutating any question files."""


def requires_review(original, current, evidence, *, refusal):
    """Maps contain section_id -> content_hash. Evidence includes all alternatives."""
    if refusal:
        if evidence:
            raise ValueError("refusal with evidence")
        return original != current
    if not evidence:
        raise ValueError("missing evidence")
    for key, digest in evidence:
        if not digest or original.get(key) != digest:
            raise ValueError("invalid original evidence")
    return any(current.get(key) != digest for key, digest in evidence)
