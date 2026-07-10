"""
Engineer the 12 binary features that replace dropped raw columns.

Input : raw DataFrame with original 94 columns
Output: same DataFrame with 12 new columns appended (originals kept for
        downstream selection step in pipeline.py)
"""

import pandas as pd


# ── Port binary features (feat_port_*) ────────────────────────────────────────

_PORT_MAP = {
    "feat_port_mqtt_1883":  1883,
    "feat_port_http_80":    80,
    "feat_port_https_443":  443,
    "feat_port_ssh_22":     22,
    "feat_port_telnet_23":  23,
}


def _ports_from_cell(cell) -> set:
    """Parse a ports cell that may be a string repr of a list."""
    if pd.isna(cell):
        return set()
    if isinstance(cell, (int, float)):
        return {int(cell)}
    s = str(cell).strip("[]").replace("'", "").replace('"', "")
    return {int(x.strip()) for x in s.split(",") if x.strip().isdigit()}


def add_port_features(df: pd.DataFrame) -> pd.DataFrame:
    src_col = "network_ports_src" if "network_ports_src" in df.columns else None
    dst_col = "network_ports_dst" if "network_ports_dst" in df.columns else None
    all_col = "network_ports_all" if "network_ports_all" in df.columns else None

    for feat, port in _PORT_MAP.items():
        mask = pd.Series(False, index=df.index)
        for col in (src_col, dst_col, all_col):
            if col is not None:
                mask |= df[col].apply(lambda c: port in _ports_from_cell(c))
        df[feat] = mask.astype("int8")
    return df


# ── Protocol binary features (feat_proto_*) ───────────────────────────────────

_PROTO_MAP = {
    "feat_proto_arp":  "arp",
    "feat_proto_icmp": "icmp",
    "feat_proto_mqtt": "mqtt",
    "feat_proto_tcp":  "tcp",
}


def _protos_from_cell(cell) -> set:
    if pd.isna(cell):
        return set()
    s = str(cell).lower().strip("[]").replace("'", "").replace('"', "")
    return {p.strip() for p in s.split(",") if p.strip()}


def add_proto_features(df: pd.DataFrame) -> pd.DataFrame:
    src_col = "network_protocols_src" if "network_protocols_src" in df.columns else None
    dst_col = "network_protocols_dst" if "network_protocols_dst" in df.columns else None
    all_col = "network_protocols_all" if "network_protocols_all" in df.columns else None

    for feat, proto in _PROTO_MAP.items():
        mask = pd.Series(False, index=df.index)
        for col in (src_col, dst_col, all_col):
            if col is not None:
                mask |= df[col].apply(lambda c: proto in _protos_from_cell(c))
        df[feat] = mask.astype("int8")
    return df


# ── Sensor-type binary features (feat_sensor_*) ───────────────────────────────

def add_sensor_type_features(df: pd.DataFrame) -> pd.DataFrame:
    """
    Encode log_data-types (e.g. "['numeric', 'array']") into three binary columns.
    The original column is multi-label and cannot be used directly by XGBoost.
    """
    type_col = "log_data-types"
    if type_col not in df.columns:
        for feat in ("feat_sensor_array", "feat_sensor_numeric", "feat_sensor_string"):
            df[feat] = 0
        return df

    def _parse(cell):
        if pd.isna(cell):
            return set()
        s = str(cell).lower().strip("[]").replace("'", "").replace('"', "")
        return {t.strip() for t in s.split(",") if t.strip()}

    types = df[type_col].apply(_parse)
    df["feat_sensor_array"]   = types.apply(lambda t: int("array"   in t)).astype("int8")
    df["feat_sensor_numeric"] = types.apply(lambda t: int("numeric" in t)).astype("int8")
    df["feat_sensor_string"]  = types.apply(lambda t: int("string"  in t)).astype("int8")
    return df


# ── Top-level ──────────────────────────────────────────────────────────────────

def engineer_all(df: pd.DataFrame) -> pd.DataFrame:
    df = add_port_features(df)
    df = add_proto_features(df)
    df = add_sensor_type_features(df)
    return df


ENGINEERED_FEATURE_NAMES = (
    list(_PORT_MAP.keys()) +
    list(_PROTO_MAP.keys()) +
    ["feat_sensor_array", "feat_sensor_numeric", "feat_sensor_string"]
)
