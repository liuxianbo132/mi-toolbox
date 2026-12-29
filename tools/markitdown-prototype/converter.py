"""Isolated, default-off MarkItDown prototype for mi-toolbox.

Strict boundaries:
- Disabled by default unless MI_MARKITDOWN_ENABLED=1.
- 100% offline: enable_plugins=False, no llm_client, no Azure Document Intelligence.
- Extension allowlist (.xlsx, .docx, .csv), file size cap, and OOXML ZIP-bomb guardrails.
- Read-only conversion + preview mapping; never mutates database or data contract.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
import tempfile
import zipfile
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Mapping

ALLOWED_EXTENSIONS = frozenset({".xlsx", ".docx", ".csv"})
DEFAULT_MAX_FILE_BYTES = 5 * 1024 * 1024
DEFAULT_MAX_UNZIPPED_BYTES = 25 * 1024 * 1024
DEFAULT_MAX_ZIP_ENTRIES = 500
DEFAULT_MAX_HTTP_BODY_BYTES = 8 * 1024 * 1024

HEADER_ALIASES: dict[str, str] = {
    "物品名称": "name",
    "物品名": "name",
    "品名": "name",
    "名称": "name",
    "商品名称": "name",
    "name": "name",
    "分类": "category",
    "品类": "category",
    "类别": "category",
    "category": "category",
    "品牌": "brand",
    "brand": "brand",
    "规格": "spec",
    "spec": "spec",
    "数量": "quantity",
    "qty": "quantity",
    "quantity": "quantity",
    "单位": "unit",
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
    "存放位置": "location",
    "位置": "location",
    "location": "location",
    "条码": "barcode",
    "条形码": "barcode",
    "barcode": "barcode",
    "备注": "remark",
    "remark": "remark",
}

CATEGORY_NORMALIZE: dict[str, str] = {
    "食品": "food",
    "食品饮料": "food",
    "食物": "food",
    "饮料": "food",
    "零食": "food",
    "food": "food",
    "药品": "medicine",
    "医药": "medicine",
    "常备药": "medicine",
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
    "other": "other",
}


class PrototypeError(Exception):
    def __init__(self, code: str, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def is_enabled(env: Mapping[str, str] | None = None) -> bool:
    source = os.environ if env is None else env
    return source.get("MI_MARKITDOWN_ENABLED", "0").strip() == "1"


def validate_input_file(
    file_path: Path,
    *,
    max_file_bytes: int = DEFAULT_MAX_FILE_BYTES,
    max_unzipped_bytes: int = DEFAULT_MAX_UNZIPPED_BYTES,
    max_zip_entries: int = DEFAULT_MAX_ZIP_ENTRIES,
) -> str:
    if not file_path.exists() or not file_path.is_file():
        raise PrototypeError("FILE_NOT_FOUND", f"输入文件不存在: {file_path.name}", 404)

    ext = file_path.suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise PrototypeError(
            "UNSUPPORTED_EXTENSION",
            f"仅允许 {', '.join(sorted(ALLOWED_EXTENSIONS))} 文件，收到: {ext or '(无后缀)'}",
            415,
        )

    size = file_path.stat().st_size
    if size <= 0:
        raise PrototypeError("EMPTY_FILE", "输入文件为空", 400)
    if size > max_file_bytes:
        raise PrototypeError(
            "FILE_TOO_LARGE",
            f"文件超过限制（{size} > {max_file_bytes} 字节）",
            413,
        )

    if ext in {".xlsx", ".docx"}:
        if not zipfile.is_zipfile(file_path):
            raise PrototypeError("INVALID_ARCHIVE", f"{ext} 文件不是合法的 OOXML 压缩容器", 422)
        try:
            with zipfile.ZipFile(file_path, "r") as zf:
                infos = zf.infolist()
                if len(infos) > max_zip_entries:
                    raise PrototypeError(
                        "ARCHIVE_TOO_MANY_ENTRIES",
                        f"压缩包条目过多（{len(infos)} > {max_zip_entries}）",
                        422,
                    )
                total_uncompressed = 0
                for info in infos:
                    if info.filename.startswith("/") or ".." in Path(info.filename).parts:
                        raise PrototypeError("ARCHIVE_UNSAFE_PATH", "压缩包内包含非法路径", 422)
                    total_uncompressed += info.file_size
                    if total_uncompressed > max_unzipped_bytes:
                        raise PrototypeError(
                            "ARCHIVE_TOO_LARGE",
                            f"解压体积超过安全阈值（>{max_unzipped_bytes} 字节）",
                            422,
                        )
        except zipfile.BadZipFile as exc:
            raise PrototypeError("INVALID_ARCHIVE", f"无法解析压缩结构: {exc}", 422) from exc

    return ext


def _split_md_row(line: str) -> list[str]:
    stripped = line.strip()
    if stripped.startswith("|"):
        stripped = stripped[1:]
    if stripped.endswith("|"):
        stripped = stripped[:-1]
    return [cell.strip() for cell in stripped.split("|")]


def _is_separator_row(cells: list[str]) -> bool:
    return bool(cells) and all(re.fullmatch(r":?-{3,}:?", c.replace(" ", "")) for c in cells)


def _unescape_md(text: str) -> str:
    return re.sub(r"\\([\\`*_{}\[\]()#+\-.!|])", r"\1", text)


def _normalize_cell(field: str, raw: str, warnings: list[str] | None = None) -> Any:
    val = _unescape_md(raw.strip())
    if not val or val.lower() in {"nan", "none", "null", "-", "—"}:
        return None
    if field == "category":
        return CATEGORY_NORMALIZE.get(val.lower(), CATEGORY_NORMALIZE.get(val, "other"))
    if field == "quantity":
        cleaned = re.sub(r"[^\d.]", "", val)
        if not cleaned:
            return None
        try:
            num = float(cleaned)
            return int(num) if num.is_integer() else num
        except ValueError:
            return None
    if field == "shelf_life_days":
        m = re.search(r"(\d+)", val)
        return int(m.group(1)) if m else None
    if field == "barcode":
        if re.search(r"[eE][+-]?\d+", val):
            if warnings is not None:
                warnings.append(f"检测到科学计数法条码 '{val}'（MarkItDown/pandas 浮点转换丢失精度），已置空避免写入错码")
            return None
        digits = re.sub(r"\D", "", val)
        return digits if 8 <= len(digits) <= 14 else None
    if field in {"production_date", "expiry_date"}:
        m = re.match(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", val)
        if m:
            return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    return val


def extract_inventory_preview(markdown_text: str) -> tuple[list[dict[str, Any]], list[str]]:
    """Extract read-only inventory preview rows from GFM tables in converted Markdown."""
    lines = markdown_text.splitlines()
    rows: list[dict[str, Any]] = []
    warnings: list[str] = []
    current_section: str | None = None
    i = 0

    while i < len(lines):
        line = lines[i].strip()
        heading_match = re.match(r"^#{1,6}\s+(.+)$", line)
        if heading_match:
            current_section = heading_match.group(1).strip()
            i += 1
            continue

        if "|" in line and i + 1 < len(lines) and "|" in lines[i + 1]:
            header_cells = _split_md_row(line)
            sep_cells = _split_md_row(lines[i + 1])
            if len(header_cells) == len(sep_cells) and _is_separator_row(sep_cells):
                i += 2
                # mammoth/markdownify emits an empty header row for Word tables without <w:tblHeader/>
                if all(not h.strip() for h in header_cells):
                    while i < len(lines) and "|" in lines[i]:
                        candidate = _split_md_row(lines[i])
                        i += 1
                        if any(c.strip() for c in candidate):
                            header_cells = candidate
                            break

                col_map: dict[int, str] = {}
                for idx, h in enumerate(header_cells):
                    key = HEADER_ALIASES.get(h.strip()) or HEADER_ALIASES.get(h.strip().lower())
                    if key:
                        col_map[idx] = key
                if "name" not in col_map.values():
                    warnings.append(
                        f"跳过无法识别物品名列的表格（区段：{current_section or '未命名'}，表头：{header_cells}）"
                    )
                    while i < len(lines) and "|" in lines[i]:
                        i += 1
                    continue

                while i < len(lines) and "|" in lines[i]:
                    data_cells = _split_md_row(lines[i])
                    i += 1
                    if not any(c.strip() for c in data_cells):
                        continue
                    record: dict[str, Any] = {}
                    if current_section:
                        record["_sheetOrSection"] = current_section
                    for idx, field in col_map.items():
                        raw_val = data_cells[idx] if idx < len(data_cells) else ""
                        norm = _normalize_cell(field, raw_val, warnings)
                        if norm is not None:
                            record[field] = norm
                    if record.get("name"):
                        rows.append(record)
                continue
        i += 1

    return rows, warnings


def convert_file(
    file_path: str | Path,
    *,
    env: Mapping[str, str] | None = None,
    max_file_bytes: int = DEFAULT_MAX_FILE_BYTES,
    max_unzipped_bytes: int = DEFAULT_MAX_UNZIPPED_BYTES,
) -> dict[str, Any]:
    if not is_enabled(env):
        raise PrototypeError(
            "MARKITDOWN_DISABLED",
            "MarkItDown 原型默认关闭；如需测试请显式设置 MI_MARKITDOWN_ENABLED=1",
            503,
        )

    path = Path(file_path).resolve()
    ext = validate_input_file(
        path,
        max_file_bytes=max_file_bytes,
        max_unzipped_bytes=max_unzipped_bytes,
    )

    from markitdown import MarkItDown

    # Strictly local conversion: disable third-party plugins and omit any LLM/Azure client.
    converter = MarkItDown(enable_plugins=False)
    result = converter.convert(str(path))
    markdown_text = (result.text_content or "").strip()
    preview_rows, warnings = extract_inventory_preview(markdown_text)

    return {
        "ok": True,
        "offlineOnly": True,
        "sourceName": path.name,
        "sourceExt": ext,
        "markdownLength": len(markdown_text),
        "markdown": markdown_text,
        "previewCount": len(preview_rows),
        "previewRows": preview_rows,
        "warnings": warnings,
    }


def make_http_server(
    host: str = "127.0.0.1",
    port: int = 4190,
    *,
    env: Mapping[str, str] | None = None,
) -> ThreadingHTTPServer:
    if host not in {"127.0.0.1", "::1", "localhost"}:
        raise PrototypeError("LOOPBACK_ONLY", "隔离原型 HTTP 服务仅允许监听本机回环地址", 400)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            # Avoid printing payload or filename details to stderr.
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
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "enabled": is_enabled(env),
                    "offlineOnly": True,
                    "allowedExtensions": sorted(ALLOWED_EXTENSIONS),
                },
            )

        def do_POST(self) -> None:
            if self.path != "/convert":
                self._send_json(HTTPStatus.NOT_FOUND, {"code": "NOT_FOUND"})
                return
            if not is_enabled(env):
                self._send_json(
                    HTTPStatus.SERVICE_UNAVAILABLE,
                    {
                        "code": "MARKITDOWN_DISABLED",
                        "message": "MarkItDown 原型默认关闭；请设置 MI_MARKITDOWN_ENABLED=1",
                    },
                )
                return

            try:
                content_length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(HTTPStatus.BAD_REQUEST, {"code": "INVALID_LENGTH"})
                return
            if content_length <= 0 or content_length > DEFAULT_MAX_HTTP_BODY_BYTES:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"code": "BODY_TOO_LARGE"})
                return

            try:
                body = json.loads(self.rfile.read(content_length).decode("utf-8"))
                filename = Path(str(body.get("filename", ""))).name
                b64 = body.get("contentBase64", "")
                if not filename or not isinstance(b64, str) or not b64:
                    raise PrototypeError("INVALID_PAYLOAD", "需要 filename 与 contentBase64 字段", 400)
                raw_bytes = base64.b64decode(b64, validate=True)
            except PrototypeError as exc:
                self._send_json(exc.status, {"code": exc.code, "message": exc.message})
                return
            except Exception:
                self._send_json(HTTPStatus.BAD_REQUEST, {"code": "INVALID_JSON_OR_BASE64"})
                return

            try:
                with tempfile.TemporaryDirectory(prefix="mi-mkd-") as tmp_dir:
                    tmp_file = Path(tmp_dir) / filename
                    tmp_file.write_bytes(raw_bytes)
                    result = convert_file(tmp_file, env=env)
                self._send_json(HTTPStatus.OK, result)
            except PrototypeError as exc:
                self._send_json(exc.status, {"code": exc.code, "message": exc.message})
            except Exception:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"code": "CONVERSION_FAILED"})

    return ThreadingHTTPServer((host, port), Handler)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="mi-toolbox MarkItDown 隔离原型（默认关闭）")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_convert = sub.add_parser("convert", help="离线将单个 Excel/Word/CSV 文件转为 Markdown 预览")
    p_convert.add_argument("input_file", help="待转换文件路径（仅支持 .xlsx/.docx/.csv）")
    p_convert.add_argument("--json", action="store_true", help="输出完整 JSON（含 previewRows）")

    p_serve = sub.add_parser("serve", help="启动仅限本机回环的默认关闭 HTTP Sidecar 原型")
    p_serve.add_argument("--host", default="127.0.0.1")
    p_serve.add_argument("--port", type=int, default=4190)

    args = parser.parse_args(argv)
    if args.cmd == "convert":
        try:
            res = convert_file(args.input_file)
        except PrototypeError as exc:
            print(json.dumps({"ok": False, "code": exc.code, "message": exc.message}, ensure_ascii=False), file=sys.stderr)
            return 2 if exc.code == "MARKITDOWN_DISABLED" else 1
        if args.json:
            print(json.dumps(res, ensure_ascii=False, indent=2))
        else:
            print(res["markdown"])
        return 0

    if args.cmd == "serve":
        try:
            server = make_http_server(args.host, args.port)
        except PrototypeError as exc:
            print(json.dumps({"ok": False, "code": exc.code, "message": exc.message}, ensure_ascii=False), file=sys.stderr)
            return 1
        print(
            json.dumps(
                {"listening": f"http://{args.host}:{args.port}", "enabled": is_enabled(), "offlineOnly": True},
                ensure_ascii=False,
            )
        )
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
