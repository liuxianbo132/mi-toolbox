"""Self-contained verification tests for the isolated MarkItDown prototype.

Generates synthetic (desensitized) Excel (.xlsx) and Word (.docx) fixtures in a
temporary directory, verifies default-off gating, offline conversion, table preview
extraction, security guardrails, and loopback HTTP sidecar behavior.
"""

from __future__ import annotations

import base64
import json
import sys
import tempfile
import threading
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from openpyxl import Workbook

sys.path.insert(0, str(Path(__file__).resolve().parent))
import converter  # noqa: E402


def build_sample_xlsx(dest: Path) -> None:
    wb = Workbook()
    ws_food = wb.active
    ws_food.title = "食品与日用"
    ws_food.append(["物品名称", "分类", "品牌", "规格", "数量", "单位", "生产日期", "到期日", "存放位置", "条码", "备注"])
    ws_food.append(["纯牛奶", "食品", "示例牧场", "250ml", 6, "盒", "2026-12-20", "2027-06-18", "冰箱冷藏", "6901234567890", "早餐饮用"])
    ws_food.append(["抽纸", "日用品", "示例洁柔", "120抽", 4, "包", "", "", "客厅储物柜", "", "无到期日"])

    ws_med = wb.create_sheet("家庭常备药")
    ws_med.append(["物品名称", "分类", "品牌", "规格", "数量", "单位", "到期日", "存放位置", "备注"])
    ws_med.append(["布洛芬缓释胶囊", "药品", "示例药业", "0.3g*20粒", 1, "盒", "2028-03-31", "客厅药箱", "退热止痛，按说明书服用"])

    wb.save(dest)


def _docx_cell(text: str) -> str:
    return f"<w:tc><w:p><w:r><w:t>{escape(text)}</w:t></w:r></w:p></w:tc>"


def build_sample_docx(dest: Path) -> None:
    """Create a minimal valid OOXML .docx using stdlib zipfile (zero extra deps)."""
    headers = ["物品名称", "分类", "数量", "单位", "到期日", "存放位置"]
    rows = [
        ["全麦吐司", "食品", "1", "袋", "2027-01-03", "餐桌面包箱"],
        ["儿童体温贴", "药品", "2", "盒", "2027-11-30", "卧室药箱"],
        ["宠物猫罐头", "其他", "3", "罐", "2028-02-15", "阳台零食架"],
    ]
    tr_xml = "".join(
        f"<w:tr>{''.join(_docx_cell(c) for c in row)}</w:tr>"
        for row in [headers, *rows]
    )
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>"
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>'
        "<w:r><w:t>家庭旧库存整理清单（合成样例）</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>说明：用于验证离线 Word 转 Markdown 与库存字段预解析，不含任何真实用户数据。</w:t></w:r></w:p>"
        f"<w:tbl>{tr_xml}</w:tbl>"
        "</w:body></w:document>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )
    with zipfile.ZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", doc_xml)


def http_json(url: str, data: dict | None = None) -> tuple[int, dict]:
    body = None if data is None else json.dumps(data).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json"} if body is not None else {},
        method="POST" if body is not None else "GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


def run_all() -> None:
    passed = 0

    def expect(cond: bool, label: str) -> None:
        nonlocal passed
        if not cond:
            raise AssertionError(f"FAIL: {label}")
        passed += 1
        print(f"PASS {label}")

    with tempfile.TemporaryDirectory(prefix="mi-mkd-test-") as td:
        root = Path(td)
        xlsx_path = root / "sample_inventory.xlsx"
        docx_path = root / "sample_inventory.docx"
        bad_ext = root / "notes.txt"
        bad_zip = root / "corrupt.xlsx"
        build_sample_xlsx(xlsx_path)
        build_sample_docx(docx_path)
        bad_ext.write_text("plain text", encoding="utf-8")
        bad_zip.write_bytes(b"not-a-valid-zip-file")

        # 1. Default-off gating
        for env_case in [{}, {"MI_MARKITDOWN_ENABLED": "0"}]:
            try:
                converter.convert_file(xlsx_path, env=env_case)
                raise AssertionError("Should have blocked when disabled")
            except converter.PrototypeError as exc:
                expect(exc.code == "MARKITDOWN_DISABLED" and exc.status == 503, f"default_off_gate({env_case})")

        # 2. Excel (.xlsx) offline conversion + preview extraction
        xlsx_res = converter.convert_file(xlsx_path, env={"MI_MARKITDOWN_ENABLED": "1"})
        expect(xlsx_res["ok"] and xlsx_res["offlineOnly"], "xlsx_convert_ok")
        expect("纯牛奶" in xlsx_res["markdown"] and "布洛芬缓释胶囊" in xlsx_res["markdown"], "xlsx_markdown_chinese_preserved")
        expect(xlsx_res["previewCount"] == 3, f"xlsx_preview_count==3 (got {xlsx_res['previewCount']})")
        expect(
            xlsx_res["previewRows"][0]["name"] == "纯牛奶"
            and xlsx_res["previewRows"][0]["category"] == "food"
            and xlsx_res["previewRows"][0]["expiry_date"] == "2027-06-18"
            and "barcode" not in xlsx_res["previewRows"][0]
            and any("科学计数法条码" in w for w in xlsx_res["warnings"])
            and xlsx_res["previewRows"][2]["category"] == "medicine"
            and xlsx_res["previewRows"][2]["spec"] == "0.3g*20粒",
            "xlsx_preview_fields_normalized_and_sci_barcode_guarded",
        )

        # 3. Word (.docx) offline conversion + preview extraction
        docx_res = converter.convert_file(docx_path, env={"MI_MARKITDOWN_ENABLED": "1"})
        expect(docx_res["ok"] and docx_res["offlineOnly"], "docx_convert_ok")
        expect("家庭旧库存整理清单" in docx_res["markdown"] and "儿童体温贴" in docx_res["markdown"], "docx_markdown_chinese_preserved")
        expect(docx_res["previewCount"] == 3, f"docx_preview_count==3 (got {docx_res['previewCount']})")
        expect(
            docx_res["previewRows"][1]["name"] == "儿童体温贴"
            and docx_res["previewRows"][1]["category"] == "medicine"
            and docx_res["previewRows"][2]["category"] == "other",
            "docx_preview_fields_normalized",
        )

        # 4. Security guardrails
        try:
            converter.convert_file(bad_ext, env={"MI_MARKITDOWN_ENABLED": "1"})
            raise AssertionError("Should reject .txt")
        except converter.PrototypeError as exc:
            expect(exc.code == "UNSUPPORTED_EXTENSION", "guardrail_unsupported_ext")

        try:
            converter.convert_file(bad_zip, env={"MI_MARKITDOWN_ENABLED": "1"})
            raise AssertionError("Should reject corrupt zip")
        except converter.PrototypeError as exc:
            expect(exc.code == "INVALID_ARCHIVE", "guardrail_invalid_archive")

        try:
            converter.convert_file(xlsx_path, env={"MI_MARKITDOWN_ENABLED": "1"}, max_file_bytes=64)
            raise AssertionError("Should reject oversized file")
        except converter.PrototypeError as exc:
            expect(exc.code == "FILE_TOO_LARGE", "guardrail_file_too_large")

        try:
            converter.convert_file(xlsx_path, env={"MI_MARKITDOWN_ENABLED": "1"}, max_unzipped_bytes=128)
            raise AssertionError("Should reject zip bomb")
        except converter.PrototypeError as exc:
            expect(exc.code == "ARCHIVE_TOO_LARGE", "guardrail_zip_bomb")

        # 5. Loopback HTTP sidecar: default-off vs enabled
        srv_off = converter.make_http_server("127.0.0.1", 0, env={"MI_MARKITDOWN_ENABLED": "0"})
        port_off = srv_off.server_address[1]
        t_off = threading.Thread(target=srv_off.serve_forever, daemon=True)
        t_off.start()
        try:
            st, body = http_json(f"http://127.0.0.1:{port_off}/health")
            expect(st == 200 and body["enabled"] is False, "http_sidecar_health_default_off")
            st2, body2 = http_json(
                f"http://127.0.0.1:{port_off}/convert",
                {"filename": "sample_inventory.xlsx", "contentBase64": base64.b64encode(xlsx_path.read_bytes()).decode("ascii")},
            )
            expect(st2 == 503 and body2["code"] == "MARKITDOWN_DISABLED", "http_sidecar_convert_blocked_default_off")
        finally:
            srv_off.shutdown()
            srv_off.server_close()

        srv_on = converter.make_http_server("127.0.0.1", 0, env={"MI_MARKITDOWN_ENABLED": "1"})
        port_on = srv_on.server_address[1]
        t_on = threading.Thread(target=srv_on.serve_forever, daemon=True)
        t_on.start()
        try:
            st, body = http_json(f"http://127.0.0.1:{port_on}/health")
            expect(st == 200 and body["enabled"] is True, "http_sidecar_health_enabled")
            st2, body2 = http_json(
                f"http://127.0.0.1:{port_on}/convert",
                {"filename": "sample_inventory.docx", "contentBase64": base64.b64encode(docx_path.read_bytes()).decode("ascii")},
            )
            expect(st2 == 200 and body2["ok"] is True and body2["previewCount"] == 3, "http_sidecar_convert_docx_ok")
        finally:
            srv_on.shutdown()
            srv_on.server_close()

        print(f"\nALL_TESTS_PASSED ({passed}/{passed})")
        print("\n--- SAMPLE XLSX MARKDOWN OUTPUT ---")
        print(xlsx_res["markdown"])
        print("\n--- SAMPLE XLSX PREVIEW ROWS ---")
        print(json.dumps(xlsx_res["previewRows"], ensure_ascii=False, indent=2))
        print("\n--- SAMPLE DOCX MARKDOWN OUTPUT ---")
        print(docx_res["markdown"])
        print("\n--- SAMPLE DOCX PREVIEW ROWS ---")
        print(json.dumps(docx_res["previewRows"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    run_all()
