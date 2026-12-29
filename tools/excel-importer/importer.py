"""Isolated, default-off lossless Excel (.xlsx) inventory importer for mi-toolbox.

Reads raw OOXML cell types and values directly via openpyxl(read_only=True, data_only=True).
Never routes through pandas or MarkItDown so 13-digit EAN barcodes keep exact precision,
while float/scientific-notation barcodes are intercepted and flagged rather than written dirty.
"""

from __future__ import annotations

import argparse
import base64
import json
import math
import os
import re
import sys
import tempfile
import zipfile
from datetime import date, datetime, timedelta
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Mapping

from openpyxl import load_workbook

ALLOWED_EXTENSIONS = frozenset({".xlsx"})
DEFAULT_MAX_FILE_BYTES = 5 * 1024 * 1024
DEFAULT_MAX_UNZIPPED_BYTES = 25 * 1024 * 1024
DEFAULT_MAX_ZIP_ENTRIES = 500
DEFAULT_MAX_ROWS_PER_SHEET = 5000
DEFAULT_MAX_HTTP_BODY_BYTES = 8 * 1024 * 1024
MAX_BATCHES_PER_RPC = 20

HEADER_ALIASES: dict[str, str] = {
    "物品名称": "name",
    "物品名": "name",
    "品名": "name",
    "名称": "name",
    "商品名称": "name",
    "商品名": "name",
    "name": "name",
    "分类": "category",
    "品类": "category",
    "类别": "category",
    "category": "category",
    "品牌": "brand",
    "brand": "brand",
    "规格": "spec",
    "型号": "spec",
    "spec": "spec",
    "数量": "quantity",
    "库存数量": "quantity",
    "库存": "quantity",
    "qty": "quantity",
    "quantity": "quantity",
    "单位": "unit",
    "计量单位": "unit",
    "unit": "unit",
    "生产日期": "production_date",
    "production_date": "production_date",
    "到期日": "expiry_date",
    "到期日期": "expiry_date",
    "有效期": "expiry_date",
    "有效期至": "expiry_date",
    "保质期至": "expiry_date",
    "expiry_date": "expiry_date",
    "保质期": "shelf_life_days",
    "保质期天数": "shelf_life_days",
    "shelf_life_days": "shelf_life_days",
    "开封后有效期": "pao_days",
    "开封保质期": "pao_days",
    "开封天数": "pao_days",
    "pao_days": "pao_days",
    "补货阈值": "low_stock_threshold",
    "低库存提醒": "low_stock_threshold",
    "low_stock_threshold": "low_stock_threshold",
    "存放位置": "location",
    "位置": "location",
    "收纳位置": "location",
    "location": "location",
    "条码": "barcode",
    "条形码": "barcode",
    "商品条码": "barcode",
    "ean": "barcode",
    "barcode": "barcode",
    "备注": "remark",
    "说明": "remark",
    "remark": "remark",
}

CATEGORY_NORMALIZE: dict[str, str] = {
    "食品": "food",
    "食品饮料": "food",
    "食物": "food",
    "饮料": "food",
    "零食": "food",
    "生鲜": "food",
    "food": "food",
    "药品": "medicine",
    "医药": "medicine",
    "常备药": "medicine",
    "家庭药": "medicine",
    "保健品": "medicine",
    "medicine": "medicine",
    "日用": "daily",
    "日用品": "daily",
    "洗护": "daily",
    "清洁": "daily",
    "纸品": "daily",
    "daily": "daily",
    "其他": "other",
    "其它": "other",
    "宠物": "other",
    "other": "other",
}

EMPTY_MARKERS = frozenset({"", "-", "—", "无", "none", "null", "n/a", "nan"})


class ImportErrorBase(Exception):
    def __init__(self, code: str, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def is_enabled(env: Mapping[str, str] | None = None) -> bool:
    source = os.environ if env is None else env
    return source.get("MI_XLSX_IMPORT_ENABLED", "0").strip() == "1"


def validate_xlsx_file(
    file_path: Path,
    *,
    max_file_bytes: int = DEFAULT_MAX_FILE_BYTES,
    max_unzipped_bytes: int = DEFAULT_MAX_UNZIPPED_BYTES,
    max_zip_entries: int = DEFAULT_MAX_ZIP_ENTRIES,
) -> None:
    if not file_path.exists() or not file_path.is_file():
        raise ImportErrorBase("FILE_NOT_FOUND", f"输入文件不存在: {file_path.name}", 404)

    ext = file_path.suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ImportErrorBase(
            "UNSUPPORTED_EXTENSION",
            f"仅支持无损解析 .xlsx 文件，收到: {ext or '(无后缀)'}",
            415,
        )

    size = file_path.stat().st_size
    if size <= 0:
        raise ImportErrorBase("EMPTY_FILE", "输入文件为空", 400)
    if size > max_file_bytes:
        raise ImportErrorBase(
            "FILE_TOO_LARGE",
            f"文件超过限制（{size} > {max_file_bytes} 字节）",
            413,
        )

    if not zipfile.is_zipfile(file_path):
        raise ImportErrorBase("INVALID_ARCHIVE", ".xlsx 文件不是合法的 OOXML 压缩容器", 422)

    try:
        with zipfile.ZipFile(file_path, "r") as zf:
            infos = zf.infolist()
            if len(infos) > max_zip_entries:
                raise ImportErrorBase(
                    "ARCHIVE_TOO_MANY_ENTRIES",
                    f"压缩包条目过多（{len(infos)} > {max_zip_entries}）",
                    422,
                )
            total_uncompressed = 0
            for info in infos:
                if info.filename.startswith("/") or ".." in Path(info.filename).parts:
                    raise ImportErrorBase("ARCHIVE_UNSAFE_PATH", "压缩包内包含非法路径", 422)
                total_uncompressed += info.file_size
                if total_uncompressed > max_unzipped_bytes:
                    raise ImportErrorBase(
                        "ARCHIVE_TOO_LARGE",
                        f"解压体积超过安全阈值（>{max_unzipped_bytes} 字节）",
                        422,
                    )
    except zipfile.BadZipFile as exc:
        raise ImportErrorBase("INVALID_ARCHIVE", f"无法解析 .xlsx 压缩结构: {exc}", 422) from exc


def _is_blank(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return value.strip() == ""
    return False


def _clean_optional_text(value: Any, max_len: int) -> str | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (datetime, date)):
        text = value.strftime("%Y-%m-%d")
    elif isinstance(value, float) and value.is_integer():
        text = str(int(value))
    else:
        text = str(value).strip()
    if text.lower() in EMPTY_MARKERS:
        return None
    return text[:max_len]


def _parse_barcode_cell(cell: Any, sheet: str, row_num: int, warnings: list[dict[str, Any]]) -> str | None:
    value = cell.value
    if _is_blank(value):
        return None

    number_format = str(getattr(cell, "number_format", "") or "")

    if isinstance(value, bool):
        warnings.append({
            "sheet": sheet, "row": row_num, "field": "barcode",
            "code": "BARCODE_INVALID_FORMAT", "raw": str(value),
            "message": "条码单元格为布尔值，已忽略",
        })
        return None

    if isinstance(value, float):
        warnings.append({
            "sheet": sheet, "row": row_num, "field": "barcode",
            "code": "BARCODE_FLOAT_PRECISION_RISK", "raw": repr(value),
            "message": "条码在表格中以浮点/科学计数法存储，可能丢失精度或前导零，已置空防写脏码",
        })
        return None

    if isinstance(value, int):
        if re.search(r"e[+-]", number_format, re.IGNORECASE):
            warnings.append({
                "sheet": sheet, "row": row_num, "field": "barcode",
                "code": "BARCODE_SCIENTIFIC_FORMAT", "raw": str(value),
                "message": f"条码单元格使用了科学计数法格式（{number_format}），已置空请改为文本格式核对",
            })
            return None
        digits = str(value)
        if len(digits) >= 12 and digits.endswith("00000"):
            warnings.append({
                "sheet": sheet, "row": row_num, "field": "barcode",
                "code": "BARCODE_SUSPECT_ROUNDED_SCIENTIFIC", "raw": digits,
                "message": "数值型长条码末尾连续 5 个以上 0，疑似曾被 Excel 科学计数法截断丢精度，已置空请核对原包装",
            })
            return None
        if 8 <= len(digits) <= 14:
            return digits
        warnings.append({
            "sheet": sheet, "row": row_num, "field": "barcode",
            "code": "BARCODE_INVALID_LENGTH", "raw": digits,
            "message": f"条码位数应为 8–14 位，收到 {len(digits)} 位，已置空",
        })
        return None

    text = str(value).strip()
    if text.startswith("'"):
        text = text[1:].strip()
    if text.lower() in EMPTY_MARKERS:
        return None

    if re.search(r"[eE][+-]?\d+", text):
        warnings.append({
            "sheet": sheet, "row": row_num, "field": "barcode",
            "code": "BARCODE_SCIENTIFIC_NOTATION", "raw": text,
            "message": "检测到科学计数法条码文本，已拦截置空防止写入错误条码",
        })
        return None

    if re.fullmatch(r"\d+\.\d+", text):
        warnings.append({
            "sheet": sheet, "row": row_num, "field": "barcode",
            "code": "BARCODE_FLOAT_TEXT_RISK", "raw": text,
            "message": "检测到带小数点的浮点条码文本，已拦截置空请核对原表",
        })
        return None

    if re.fullmatch(r"\d{8,14}", text):
        return text

    warnings.append({
        "sheet": sheet, "row": row_num, "field": "barcode",
        "code": "BARCODE_INVALID_FORMAT", "raw": text[:40],
        "message": "条码格式不合法（需为 8–14 位纯数字），已置空",
    })
    return None


def _parse_date_cell(value: Any) -> tuple[str | None, str | None]:
    if _is_blank(value):
        return None, None
    if isinstance(value, bool):
        return None, "日期单元格为布尔值"
    if isinstance(value, datetime):
        d = value.date()
        if 1900 <= d.year <= 2100:
            return d.isoformat(), None
        return None, f"日期年份超出范围: {d.year}"
    if isinstance(value, date):
        if 1900 <= value.year <= 2100:
            return value.isoformat(), None
        return None, f"日期年份超出范围: {value.year}"

    if isinstance(value, int):
        text = str(value)
    elif isinstance(value, float):
        if not math.isfinite(value) or not value.is_integer():
            return None, f"无法识别的数值日期: {value}"
        text = str(int(value))
    else:
        text = str(value).strip()

    if text.lower() in EMPTY_MARKERS:
        return None, None

    patterns = [
        r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$",
        r"^(\d{4})年(\d{1,2})月(\d{1,2})日?$",
        r"^(\d{4})(\d{2})(\d{2})$",
    ]
    for pat in patterns:
        m = re.match(pat, text)
        if m:
            y, mo, da = int(m.group(1)), int(m.group(2)), int(m.group(3))
            if not (1900 <= y <= 2100):
                return None, f"日期年份超出范围: {text}"
            try:
                return date(y, mo, da).isoformat(), None
            except ValueError:
                return None, f"非法日历日期: {text}"

    return None, f"无法解析日期格式: {text}"


def _parse_shelf_life_days(value: Any) -> tuple[int | None, str | None]:
    if _is_blank(value):
        return None, None
    if isinstance(value, bool):
        return None, "保质期不能为布尔值"
    if isinstance(value, (int, float)):
        if not math.isfinite(value) or value <= 0 or not float(value).is_integer():
            return None, f"保质期天数须为正整数: {value}"
        days = int(value)
    else:
        text = str(value).strip()
        if text.lower() in EMPTY_MARKERS:
            return None, None
        m = re.fullmatch(r"(\d+)\s*(天|日|d|days?|个月|月|months?|年|years?)?", text, re.IGNORECASE)
        if not m:
            return None, f"无法解析保质期: {text}"
        num = int(m.group(1))
        unit = (m.group(2) or "天").lower()
        if unit in {"个月", "月", "month", "months"}:
            days = num * 30
        elif unit in {"年", "year", "years"}:
            days = num * 365
        else:
            days = num
    if not (1 <= days <= 3650):
        return None, f"保质期天数超出范围（1–3650）: {days}"
    return days, None


def _parse_quantity(value: Any, sheet: str, row_num: int, warnings: list[dict[str, Any]]) -> tuple[int | float | None, str | None]:
    if _is_blank(value):
        warnings.append({
            "sheet": sheet, "row": row_num, "field": "quantity",
            "code": "QUANTITY_DEFAULTED_TO_ONE", "raw": "",
            "message": "数量为空，预览默认按 1 处理，请入库前确认",
        })
        return 1, None
    if isinstance(value, bool):
        return None, "数量不能为布尔值"
    if isinstance(value, (int, float)):
        num = float(value)
    else:
        text = str(value).strip()
        if not re.fullmatch(r"[+-]?\d+(?:\.\d+)?", text):
            return None, f"数量格式无效: {text}"
        num = float(text)

    if not math.isfinite(num) or num <= 0 or num > 99999:
        return None, f"数量必须大于 0 且不超过 99999: {value}"
    return int(num) if num.is_integer() else round(num, 3), None


def _parse_bounded_int(value: Any, low: int, high: int, label: str) -> tuple[int, str | None]:
    if _is_blank(value):
        return 0, None
    if isinstance(value, bool):
        return 0, f"{label}不能为布尔值"
    if isinstance(value, (int, float)):
        if not math.isfinite(value) or not float(value).is_integer():
            return 0, f"{label}须为整数: {value}"
        num = int(value)
    else:
        text = str(value).strip()
        if text.lower() in EMPTY_MARKERS:
            return 0, None
        m = re.fullmatch(r"(\d+)\s*天?", text)
        if not m:
            return 0, f"{label}须为整数: {text}"
        num = int(m.group(1))
    if not (low <= num <= high):
        return 0, f"{label}超出允许范围（{low}–{high}）: {num}"
    return num, None


def _calc_expiry_from_production(production_iso: str, shelf_life_days: int) -> str:
    # Align with docs/data-contract.md v1.2 & utils/date.js: production day counts as day 1 (+N-1).
    prod = date.fromisoformat(production_iso)
    return (prod + timedelta(days=shelf_life_days - 1)).isoformat()


def _detect_header_map(row_cells: tuple[Any, ...]) -> dict[int, str]:
    col_map: dict[int, str] = {}
    for idx, cell in enumerate(row_cells):
        val = cell.value
        if val is None:
            continue
        key_raw = str(val).strip()
        if not key_raw:
            continue
        mapped = HEADER_ALIASES.get(key_raw) or HEADER_ALIASES.get(key_raw.lower())
        if mapped and mapped not in col_map.values():
            col_map[idx] = mapped
    return col_map


def _build_rpc_payloads(preview_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Group preview rows into create_stock_batches_atomic (SQL 20) payload templates."""
    groups: dict[tuple[Any, ...], dict[str, Any]] = {}
    order: list[tuple[Any, ...]] = []

    for row in preview_rows:
        key = (
            row["name"],
            row["category"],
            row["unit"],
            row.get("brand") or "",
            row.get("spec") or "",
            row.get("barcode") or "",
            row.get("low_stock_threshold", 0),
            row.get("pao_days", 0),
        )
        if key not in groups:
            groups[key] = {
                "p_item": {
                    "household_id": None,
                    "name": row["name"],
                    "category": row["category"],
                    "unit": row["unit"],
                    "brand": row.get("brand"),
                    "spec": row.get("spec"),
                    "barcode": row.get("barcode"),
                    "low_stock_threshold": row.get("low_stock_threshold", 0),
                    "pao_days": row.get("pao_days", 0),
                },
                "batches": [],
            }
            order.append(key)
        groups[key]["batches"].append({
            "expiry_date": row.get("expiry_date"),
            "production_date": row.get("production_date"),
            "quantity": row["quantity"],
            "unit": row["unit"],
            "location_id": None,
            "_locationName": row.get("location"),
            "_source": f"{row['_sheet']}!R{row['_row']}",
        })

    payloads: list[dict[str, Any]] = []
    for key in order:
        entry = groups[key]
        batches = entry["batches"]
        for offset in range(0, len(batches), MAX_BATCHES_PER_RPC):
            payloads.append({
                "rpc": "create_stock_batches_atomic",
                "p_request_id": None,
                "p_item": entry["p_item"],
                "p_batches": batches[offset : offset + MAX_BATCHES_PER_RPC],
            })
    return payloads


def parse_xlsx_inventory(
    file_path: str | Path,
    *,
    env: Mapping[str, str] | None = None,
    max_file_bytes: int = DEFAULT_MAX_FILE_BYTES,
    max_unzipped_bytes: int = DEFAULT_MAX_UNZIPPED_BYTES,
    max_rows_per_sheet: int = DEFAULT_MAX_ROWS_PER_SHEET,
) -> dict[str, Any]:
    if not is_enabled(env):
        raise ImportErrorBase(
            "XLSX_IMPORT_DISABLED",
            "Excel 无损导入工具默认关闭；如需测试请显式设置 MI_XLSX_IMPORT_ENABLED=1",
            503,
        )

    path = Path(file_path).resolve()
    validate_xlsx_file(
        path,
        max_file_bytes=max_file_bytes,
        max_unzipped_bytes=max_unzipped_bytes,
    )

    preview_rows: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    sheets_summary: list[dict[str, Any]] = []

    try:
        wb = load_workbook(filename=path, read_only=True, data_only=True)
    except Exception as exc:
        raise ImportErrorBase("INVALID_WORKBOOK", f"无法打开工作簿: {exc}", 422) from exc

    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            header_map: dict[int, str] | None = None
            header_row_num = 0
            valid_count = 0
            error_count = 0
            scanned_rows = 0

            for row_idx, row_cells in enumerate(ws.iter_rows(values_only=False), start=1):
                if row_idx > max_rows_per_sheet:
                    warnings.append({
                        "sheet": sheet_name, "row": row_idx, "field": None,
                        "code": "SHEET_ROW_LIMIT_REACHED", "raw": "",
                        "message": f"工作表超过单表上限（{max_rows_per_sheet} 行），后续行已截断",
                    })
                    break

                if all(_is_blank(c.value) for c in row_cells):
                    continue

                if header_map is None:
                    candidate = _detect_header_map(row_cells)
                    if "name" in candidate.values():
                        header_map = candidate
                        header_row_num = row_idx
                    continue

                scanned_rows += 1
                row_errors: list[dict[str, Any]] = []

                def get_cell(field_name: str) -> Any:
                    for c_idx, f_name in header_map.items():
                        if f_name == field_name:
                            return row_cells[c_idx] if c_idx < len(row_cells) else None
                    return None

                name_cell = get_cell("name")
                name = _clean_optional_text(name_cell.value if name_cell else None, 100)
                if not name:
                    row_errors.append({
                        "sheet": sheet_name, "row": row_idx, "field": "name",
                        "code": "MISSING_NAME",
                        "raw": "" if not name_cell or name_cell.value is None else str(name_cell.value),
                        "message": "缺少物品名称",
                    })

                cat_cell = get_cell("category")
                cat_raw = _clean_optional_text(cat_cell.value if cat_cell else None, 30)
                if not cat_raw:
                    category = "other"
                else:
                    normalized_cat = CATEGORY_NORMALIZE.get(cat_raw.lower()) or CATEGORY_NORMALIZE.get(cat_raw)
                    if normalized_cat:
                        category = normalized_cat
                    else:
                        category = "other"
                        warnings.append({
                            "sheet": sheet_name, "row": row_idx, "field": "category",
                            "code": "UNKNOWN_CATEGORY_DEFAULTED", "raw": cat_raw,
                            "message": f"未识别分类「{cat_raw}」，已归为 other（其他）",
                        })

                qty_cell = get_cell("quantity")
                quantity, qty_err = _parse_quantity(qty_cell.value if qty_cell else None, sheet_name, row_idx, warnings)
                if qty_err:
                    row_errors.append({
                        "sheet": sheet_name, "row": row_idx, "field": "quantity",
                        "code": "INVALID_QUANTITY",
                        "raw": "" if not qty_cell or qty_cell.value is None else str(qty_cell.value),
                        "message": qty_err,
                    })

                unit_cell = get_cell("unit")
                unit = _clean_optional_text(unit_cell.value if unit_cell else None, 16) or "件"

                prod_cell = get_cell("production_date")
                prod_date, prod_err = _parse_date_cell(prod_cell.value if prod_cell else None)
                if prod_err:
                    row_errors.append({
                        "sheet": sheet_name, "row": row_idx, "field": "production_date",
                        "code": "INVALID_PRODUCTION_DATE",
                        "raw": "" if not prod_cell or prod_cell.value is None else str(prod_cell.value),
                        "message": prod_err,
                    })

                exp_cell = get_cell("expiry_date")
                exp_date, exp_err = _parse_date_cell(exp_cell.value if exp_cell else None)
                if exp_err:
                    row_errors.append({
                        "sheet": sheet_name, "row": row_idx, "field": "expiry_date",
                        "code": "INVALID_EXPIRY_DATE",
                        "raw": "" if not exp_cell or exp_cell.value is None else str(exp_cell.value),
                        "message": exp_err,
                    })

                shelf_cell = get_cell("shelf_life_days")
                shelf_days, shelf_err = _parse_shelf_life_days(shelf_cell.value if shelf_cell else None)
                if shelf_err:
                    row_errors.append({
                        "sheet": sheet_name, "row": row_idx, "field": "shelf_life_days",
                        "code": "INVALID_SHELF_LIFE",
                        "raw": "" if not shelf_cell or shelf_cell.value is None else str(shelf_cell.value),
                        "message": shelf_err,
                    })

                if not exp_date and prod_date and shelf_days:
                    exp_date = _calc_expiry_from_production(prod_date, shelf_days)

                if prod_date and exp_date and prod_date > exp_date:
                    row_errors.append({
                        "sheet": sheet_name, "row": row_idx, "field": "production_date",
                        "code": "PRODUCTION_AFTER_EXPIRY",
                        "raw": f"{prod_date} > {exp_date}",
                        "message": "生产日期晚于到期日",
                    })

                pao_cell = get_cell("pao_days")
                pao_days, pao_err = _parse_bounded_int(pao_cell.value if pao_cell else None, 0, 3650, "开封后有效期")
                if pao_err:
                    row_errors.append({
                        "sheet": sheet_name, "row": row_idx, "field": "pao_days",
                        "code": "INVALID_PAO_DAYS",
                        "raw": "" if not pao_cell or pao_cell.value is None else str(pao_cell.value),
                        "message": pao_err,
                    })

                thr_cell = get_cell("low_stock_threshold")
                threshold, thr_err = _parse_bounded_int(thr_cell.value if thr_cell else None, 0, 999, "补货阈值")
                if thr_err:
                    row_errors.append({
                        "sheet": sheet_name, "row": row_idx, "field": "low_stock_threshold",
                        "code": "INVALID_THRESHOLD",
                        "raw": "" if not thr_cell or thr_cell.value is None else str(thr_cell.value),
                        "message": thr_err,
                    })

                if row_errors:
                    errors.extend(row_errors)
                    error_count += 1
                    continue

                bc_cell = get_cell("barcode")
                barcode = _parse_barcode_cell(bc_cell, sheet_name, row_idx, warnings) if bc_cell else None
                brand_cell = get_cell("brand")
                spec_cell = get_cell("spec")
                loc_cell = get_cell("location")
                remark_cell = get_cell("remark")

                preview_rows.append({
                    "_sheet": sheet_name,
                    "_row": row_idx,
                    "name": name,
                    "category": category,
                    "brand": _clean_optional_text(brand_cell.value if brand_cell else None, 60),
                    "spec": _clean_optional_text(spec_cell.value if spec_cell else None, 60),
                    "quantity": quantity,
                    "unit": unit,
                    "production_date": prod_date,
                    "expiry_date": exp_date,
                    "shelf_life_days": shelf_days,
                    "pao_days": pao_days,
                    "low_stock_threshold": threshold,
                    "location": _clean_optional_text(loc_cell.value if loc_cell else None, 60),
                    "barcode": barcode,
                    "remark": _clean_optional_text(remark_cell.value if remark_cell else None, 200),
                })
                valid_count += 1

            if header_map is None:
                warnings.append({
                    "sheet": sheet_name, "row": 0, "field": None,
                    "code": "HEADER_NOT_FOUND", "raw": "",
                    "message": f"工作表「{sheet_name}」未找到包含物品名称列的表头，已跳过",
                })
            sheets_summary.append({
                "sheet": sheet_name,
                "headerRow": header_row_num,
                "columnsMapped": list(header_map.values()) if header_map else [],
                "scannedRows": scanned_rows,
                "validRows": valid_count,
                "errorRows": error_count,
            })
    finally:
        wb.close()

    rpc_payloads = _build_rpc_payloads(preview_rows)
    return {
        "ok": True,
        "engine": "openpyxl-read-only",
        "offlineOnly": True,
        "sourceName": path.name,
        "summary": {
            "sheets": len(sheets_summary),
            "validRows": len(preview_rows),
            "errorRows": len({(e["sheet"], e["row"]) for e in errors}),
            "errorCount": len(errors),
            "warningCount": len(warnings),
            "rpcItemGroups": len(rpc_payloads),
        },
        "sheets": sheets_summary,
        "previewRows": preview_rows,
        "rpcPayloads": rpc_payloads,
        "warnings": warnings,
        "errors": errors,
    }


def make_http_server(
    host: str = "127.0.0.1",
    port: int = 4191,
    *,
    env: Mapping[str, str] | None = None,
) -> ThreadingHTTPServer:
    if host not in {"127.0.0.1", "::1", "localhost"}:
        raise ImportErrorBase("LOOPBACK_ONLY", "隔离导入 HTTP 服务仅允许监听本机回环地址", 400)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:
            if self.path != "/health":
                self._send_json(HTTPStatus.NOT_FOUND, {"code": "NOT_FOUND"})
                return
            self._send_json(HTTPStatus.OK, {
                "ok": True,
                "enabled": is_enabled(env),
                "engine": "openpyxl-read-only",
                "offlineOnly": True,
            })

        def do_POST(self) -> None:
            if self.path != "/preview":
                self._send_json(HTTPStatus.NOT_FOUND, {"code": "NOT_FOUND"})
                return
            if not is_enabled(env):
                self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {
                    "code": "XLSX_IMPORT_DISABLED",
                    "message": "Excel 无损导入默认关闭；请设置 MI_XLSX_IMPORT_ENABLED=1",
                })
                return

            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(HTTPStatus.BAD_REQUEST, {"code": "INVALID_LENGTH"})
                return
            if length <= 0 or length > DEFAULT_MAX_HTTP_BODY_BYTES:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"code": "BODY_TOO_LARGE"})
                return

            try:
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                filename = Path(str(body.get("filename", ""))).name
                b64 = body.get("contentBase64", "")
                if not filename or not isinstance(b64, str) or not b64:
                    raise ImportErrorBase("INVALID_PAYLOAD", "需要 filename 与 contentBase64 字段", 400)
                raw_bytes = base64.b64decode(b64, validate=True)
            except ImportErrorBase as exc:
                self._send_json(exc.status, {"code": exc.code, "message": exc.message})
                return
            except Exception:
                self._send_json(HTTPStatus.BAD_REQUEST, {"code": "INVALID_JSON_OR_BASE64"})
                return

            try:
                with tempfile.TemporaryDirectory(prefix="mi-xlsx-") as tmp_dir:
                    tmp_file = Path(tmp_dir) / filename
                    tmp_file.write_bytes(raw_bytes)
                    result = parse_xlsx_inventory(tmp_file, env=env)
                self._send_json(HTTPStatus.OK, result)
            except ImportErrorBase as exc:
                self._send_json(exc.status, {"code": exc.code, "message": exc.message})
            except Exception:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"code": "IMPORT_PARSE_FAILED"})

    return ThreadingHTTPServer((host, port), Handler)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="mi-toolbox Excel 无损导入预览工具（默认关闭）")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_preview = sub.add_parser("preview", help="无损解析 .xlsx 生成库存预览清单、错误行报告与 RPC 载荷模板")
    p_preview.add_argument("input_file", help="待解析的 .xlsx 文件路径")

    p_serve = sub.add_parser("serve", help="启动仅限本机回环的默认关闭 HTTP 预览服务")
    p_serve.add_argument("--host", default="127.0.0.1")
    p_serve.add_argument("--port", type=int, default=4191)

    args = parser.parse_args(argv)
    if args.cmd == "preview":
        try:
            res = parse_xlsx_inventory(args.input_file)
        except ImportErrorBase as exc:
            print(json.dumps({"ok": False, "code": exc.code, "message": exc.message}, ensure_ascii=False), file=sys.stderr)
            return 2 if exc.code == "XLSX_IMPORT_DISABLED" else 1
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    if args.cmd == "serve":
        try:
            server = make_http_server(args.host, args.port)
        except ImportErrorBase as exc:
            print(json.dumps({"ok": False, "code": exc.code, "message": exc.message}, ensure_ascii=False), file=sys.stderr)
            return 1
        print(json.dumps({"listening": f"http://{args.host}:{args.port}", "enabled": is_enabled(), "engine": "openpyxl-read-only"}, ensure_ascii=False))
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
